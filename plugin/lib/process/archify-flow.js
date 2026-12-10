/**
 * Archify-backed flow generation.
 *
 * The model authors a diagram in Archify's own `workflow` schema; the official
 * CLI validates and renders it; the candidate is then mapped back into the
 * editable process graph. Lanes carry the six fixed stages, so the mapping is
 * lossless and the canvas keeps full structural editing.
 */
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { compactDiagnostics, parseReceipt, runArchifyCli } from '../archify-cli.js';
import { COMPONENT_KINDS, NODE_TYPES, PROCESS_STAGES, STAGE_IDS, normalizeGraph, safeRelativePath } from './flow.js';
import { buildArchifyFlowPrompt } from './prompts.js';

const DIAGRAM_TYPE = 'workflow';
const ARCHIFY_NODE_TYPES = new Set(['frontend', 'backend', 'database', 'cloud', 'security', 'messagebus', 'external']);
const VARIANTS = new Set(['default', 'emphasis', 'security', 'dashed']);
const STAGE_SET = new Set(STAGE_IDS);
const TYPE_SET = new Set(NODE_TYPES);
const KIND_SET = new Set(COMPONENT_KINDS);
const MAX_COL = 5;

export function processArchifyPaths(projectRoot, businessId) {
  const dir = path.join(projectRoot, '.arcvista', 'process', 'archify', businessId);
  return {
    dir,
    candidateFile: path.join(dir, 'candidate.json'),
    outputFile: path.join(dir, 'flow.html'),
    artifactRelative: safeRelativePath(`.arcvista/process/archify/${businessId}/flow.html`),
  };
}

function text(value, max) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

// Archify lays labels out inside a fixed node width (200px for the label,
// 192px for the sublabel at its legibility floor). A 16-character Chinese
// label already measures ~218px, which fails the layout gate and aborts the
// whole generation — clip both lines instead.
export function clipChars(value, max) {
  const source = String(value ?? '').replace(/\s+/g, ' ').trim();
  const chars = [...source];
  if (chars.length <= max) return source;
  return `${chars.slice(0, Math.max(1, max - 1)).join('').trimEnd()}…`;
}

function idOf(value, fallback) {
  const raw = String(value ?? '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return raw || fallback;
}

/**
 * Force the candidate envelope we depend on: fixed diagram type, fixed lanes
 * (the six stages) and a valid output path. Everything else is sanitized so a
 * sloppy model reply still has a fair chance of passing the CLI gates.
 */
export function normalizeCandidate(parsed, { business, output = 'flow.html' } = {}) {
  const source = parsed && typeof parsed === 'object' ? parsed : {};
  const warnings = [];
  const usedIds = new Set();
  const occupied = new Set();
  const nodes = [];
  const rawNodes = Array.isArray(source.nodes) ? source.nodes.slice(0, 40) : [];

  rawNodes.forEach((node, index) => {
    if (!node || typeof node !== 'object') return;
    const id = idOf(node.id, `n${index + 1}`);
    if (usedIds.has(id)) return;
    const lane = STAGE_SET.has(node.lane) ? node.lane : 'process';
    let col = Number.isInteger(node.col) ? Math.max(0, Math.min(MAX_COL, node.col)) : 0;
    while (occupied.has(`${lane}:${col}`) && col <= MAX_COL) col += 1;
    if (occupied.has(`${lane}:${col}`)) {
      warnings.push(`节点「${text(node.label, 20) || id}」在 ${lane} 阶段没有可用列，已丢弃。`);
      return;
    }
    occupied.add(`${lane}:${col}`);
    usedIds.add(id);
    nodes.push({
      id,
      lane,
      col,
      type: ARCHIFY_NODE_TYPES.has(node.type) ? node.type : 'backend',
      label: clipChars(node.label, 12) || id,
      sublabel: clipChars(node.sublabel, 24),
      ...(TYPE_SET.has(node.tag) ? { tag: node.tag } : {}),
    });
  });

  const edges = [];
  const edgeIds = new Set();
  const edgeKeys = new Set();
  for (const [index, edge] of (Array.isArray(source.edges) ? source.edges : []).entries()) {
    if (!edge || typeof edge !== 'object') continue;
    const from = idOf(edge.from, '');
    const to = idOf(edge.to, '');
    if (!usedIds.has(from) || !usedIds.has(to) || from === to) continue;
    const label = text(edge.label, 40);
    const key = `${from}->${to}->${label}`;
    if (edgeKeys.has(key)) continue;
    edgeKeys.add(key);
    let id = idOf(edge.id, `e${index + 1}`);
    if (edgeIds.has(id)) id = `e${index + 1}-${edgeIds.size}`;
    edgeIds.add(id);
    edges.push({
      id,
      from,
      to,
      ...(label ? { label } : {}),
      variant: VARIANTS.has(edge.variant) ? edge.variant : 'default',
    });
  }

  if (!nodes.length) warnings.push('模型没有给出任何节点。');
  const candidate = {
    schema_version: 2,
    diagram_type: DIAGRAM_TYPE,
    meta: {
      title: text(business?.name, 80) || '业务流程',
      output,
      locale: 'zh-CN',
      quality_profile: 'standard',
    },
    lanes: PROCESS_STAGES.map((stage) => ({ id: stage.id, label: stage.label })),
    nodes,
    edges,
    cards: [],
  };
  return { candidate, warnings };
}

function degree(candidate) {
  const incoming = new Map(candidate.nodes.map((node) => [node.id, 0]));
  const outgoing = new Map(candidate.nodes.map((node) => [node.id, 0]));
  for (const edge of candidate.edges) {
    incoming.set(edge.to, (incoming.get(edge.to) || 0) + 1);
    outgoing.set(edge.from, (outgoing.get(edge.from) || 0) + 1);
  }
  return { incoming, outgoing };
}

/**
 * Map the validated Archify candidate back into the process DSL.
 * `tag` wins when present; otherwise the shape of the graph decides.
 */
export function graphFromCandidate(candidate) {
  const { incoming, outgoing } = degree(candidate);
  const nodes = candidate.nodes.map((node) => {
    let type = node.tag;
    const out = outgoing.get(node.id) || 0;
    const into = incoming.get(node.id) || 0;
    if (!TYPE_SET.has(type)) {
      if (into === 0) type = 'start';
      else if (out === 0) type = 'end';
      else if (out >= 2) type = 'decision';
      else type = 'step';
    }
    // A second entry point is still a start: otherwise its whole branch would
    // read as "unreachable from the start".
    if (into === 0 && type !== 'end') type = 'start';
    return {
      id: node.id,
      type,
      stage: STAGE_SET.has(node.lane) ? node.lane : 'process',
      title: text(node.label, 80) || node.id,
      detail: text(node.sublabel, 600),
      owner: '',
      evidence: [],
      requirements: [],
      // Keep Archify's semantic type and column so the canvas reproduces it.
      ...(node.type ? { kind: node.type } : {}),
      ...(Number.isInteger(node.col) ? { col: node.col } : {}),
    };
  });
  const edges = candidate.edges.map((edge) => ({
    id: edge.id,
    from: edge.from,
    to: edge.to,
    label: text(edge.label, 40),
    kind: edge.variant === 'security' ? 'failure' : edge.variant === 'dashed' ? 'async' : 'normal',
  }));
  return normalizeGraph({ nodes, edges });
}

function repairPrompt({ facts, candidate, diagnostics }) {
  return [
    `Archify 校验没有通过，请修正下面的 workflow candidate，并重新输出完整 JSON（不要解释、不要 markdown）。`,
    '只改导致问题的节点/连线/阶段，其余保持一致。',
    '诊断：',
    ...(diagnostics.length ? diagnostics.map((line) => `- ${line}`) : ['- 未提供具体诊断，请对照 schema 检查枚举、lane、col 与连线端点。']),
    '',
    '候选：',
    JSON.stringify(candidate),
    '',
    'facts（仅供核对业务内容，不要改写事实）：',
    JSON.stringify(facts),
  ].join('\n');
}

export async function writeCandidate(file, candidate) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(candidate, null, 2)}\n`, 'utf8');
}

export async function finalizeCandidate({ dir, run = runArchifyCli, timeoutMs = 240_000, quality = 'standard' }) {
  // Archify refuses to overwrite evidence it does not own, so a leftover
  // review/ directory from an earlier attempt aborts the whole generation
  // ("browser-check will not replace the existing unowned evidence path").
  await rm(path.join(dir, 'review'), { recursive: true, force: true });
  const result = await run({
    cwd: dir,
    args: ['finalize', DIAGRAM_TYPE, 'candidate.json', 'flow.html', '--json', '--quality', quality, '--out-dir', 'review'],
    timeoutMs,
  });
  const receipt = parseReceipt(result.stdout);
  const rendered = existsSync(path.join(dir, 'flow.html'));
  const ok = !result.error && receipt?.ok !== false && rendered;
  return {
    ok,
    receipt,
    diagnostics: compactDiagnostics(receipt, { limit: 6, width: 300 }),
    error: result.error ? String(result.error?.message || result.error) : null,
  };
}

/**
 * Author → validate/render → repair loop. Returns the validated candidate, the
 * mapped graph and the HTML artifact path (relative to the project).
 */
export async function generateWithArchify({
  project,
  business,
  facts,
  llm,
  options = {},
  runModel,
  run = runArchifyCli,
  onStage = () => {},
  maxRepairs = 8,
}) {
  const paths = processArchifyPaths(project.path, business.id);
  await mkdir(paths.dir, { recursive: true });
  let candidate = null;
  let diagnostics = [];
  let warnings = [];
  let attempts = 0;

  for (let round = 0; round <= maxRepairs; round += 1) {
    attempts += 1;
    await onStage({
      key: 'candidate',
      label: round === 0 ? '模型编写 Archify 图' : `按诊断修正 Archify 图（第 ${round} 次）`,
      progress: Math.min(52, 40 + round * 2),
    });
    const result = await runModel(llm, {
      prompt: round === 0 ? buildArchifyFlowPrompt(facts) : repairPrompt({ facts, candidate, diagnostics }),
      system: '你是严谨的业务流程建模助手，只输出请求的 JSON 对象。',
      maxTokens: options.maxTokens || 16000,
      options,
    });
    if (!result?.ok) {
      const reason = result?.meta?.error || '模型调用失败或不可用。';
      throw new Error(reason);
    }
    const normalized = normalizeCandidate(result.parsed, { business });
    candidate = normalized.candidate;
    warnings = normalized.warnings;
    if (!candidate.nodes.length) throw new Error('模型没有给出可用的业务流程节点，请重试或改用模型直出。');
    await writeCandidate(paths.candidateFile, candidate);

    await onStage({ key: 'archify', label: `Archify 校验与渲染（第 ${round + 1} 次）`, progress: Math.min(92, 58 + round * 4) });
    const finalized = await finalizeCandidate({
      dir: paths.dir,
      run,
      timeoutMs: Math.max(30_000, Number(options.modelTimeoutMs) || 240_000),
    });
    if (finalized.ok) {
      return {
        candidate,
        graph: graphFromCandidate(candidate),
        artifact: paths.artifactRelative,
        candidateFile: safeRelativePath(`.arcvista/process/archify/${business.id}/candidate.json`),
        diagnostics: [],
        attempts,
        warnings,
        model: result.meta?.model ? { provider: result.meta.provider, model: result.meta.model } : null,
      };
    }
    diagnostics = finalized.diagnostics.length
      ? finalized.diagnostics
      : [finalized.error || 'Archify finalize 未通过。'];
    if (round === maxRepairs) {
      throw new Error(`Archify 校验未通过：${diagnostics.join('；')}`);
    }
  }
  throw new Error('Archify 生成未完成。');
}

export { DIAGRAM_TYPE as ARCHIFY_DIAGRAM_TYPE };

const STAGE_TO_TYPE = {
  trigger: 'frontend',
  validate: 'backend',
  process: 'backend',
  persist: 'database',
  notify: 'messagebus',
  respond: 'backend',
};
const KIND_TO_VARIANT = { failure: 'security', async: 'dashed' };

/**
 * Rebuild an Archify workflow candidate from the editable graph so the native
 * artifact can be re-rendered after every save.
 */
export function candidateFromGraph(business) {
  const graph = business?.graph || { nodes: [], edges: [] };
  const used = new Set();
  const nodes = (graph.nodes || []).map((node, index) => {
    let col = Number.isInteger(node.col) ? Math.max(0, Math.min(40, node.col)) : Math.min(5, index);
    // Bound the search: clamping at 40 without a guard would spin forever once
    // a stage holds more than 41 nodes on the same column.
    let guard = 0;
    while (used.has(`${node.stage}:${col}`) && guard < 400) {
      col += 1;
      guard += 1;
    }
    used.add(`${node.stage}:${col}`);
    return {
      id: node.id,
      lane: STAGE_SET.has(node.stage) ? node.stage : 'process',
      col,
      type: KIND_SET.has(node.kind) ? node.kind : (STAGE_TO_TYPE[node.stage] || 'backend'),
      label: clipChars(node.title, 12) || node.id,
      ...(node.detail ? { sublabel: clipChars(node.detail, 24) } : {}),
      tag: TYPE_SET.has(node.type) ? node.type : 'step',
    };
  });
  const ids = new Set(nodes.map((node) => node.id));
  const edges = (graph.edges || [])
    .filter((edge) => ids.has(edge.from) && ids.has(edge.to))
    .map((edge, index) => ({
      id: edge.id || `e${index + 1}`,
      from: edge.from,
      to: edge.to,
      ...(edge.label ? { label: edge.label } : {}),
      variant: KIND_TO_VARIANT[edge.kind] || 'default',
    }));
  return {
    schema_version: 2,
    diagram_type: 'workflow',
    meta: {
      title: business?.name || '业务流程',
      output: 'flow.html',
      locale: 'zh-CN',
      quality_profile: 'standard',
    },
    lanes: PROCESS_STAGES.map((stage) => ({ id: stage.id, label: stage.label })),
    nodes,
    edges,
  };
}

/** Re-render flow.html from the current graph (fast; no delivery gates). */
export async function renderArtifactFromGraph({ project, business, run = runArchifyCli, timeoutMs = 120_000 }) {
  const paths = processArchifyPaths(project.path, business.id);
  await mkdir(paths.dir, { recursive: true });
  const candidate = candidateFromGraph(business);
  await writeCandidate(paths.candidateFile, candidate);
  const started = Date.now();
  const result = await run({
    cwd: paths.dir,
    args: ['render', 'workflow', 'candidate.json', 'flow.html', '--quality', 'standard'],
    timeoutMs,
  });
  const ok = !result?.error && existsSync(paths.outputFile);
  return {
    ok,
    artifact: paths.artifactRelative,
    durationMs: Date.now() - started,
    error: result?.error ? String(result.error?.message || result.error) : null,
  };
}
