/**
 * Read the Archify architecture artifact bound to a snapshot version.
 *
 * Each analysis generates `.arcvista/archify/<vNNN>/` (candidate, status and
 * the delivered HTML). This module exposes that artifact to the client without
 * framing the HTML: it extracts the authored SVG and semantics so ArcVista can
 * render them with its own template.
 */
import { existsSync } from 'node:fs';
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { normalizeVersion, versionFolder } from './artifacts.js';
import { isJobActive, jobKey } from './job-state.js';

const cache = new Map();

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
};

export function decodeEntities(value) {
  return String(value || '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, code) => {
    if (code[0] === '#') {
      const hex = code[1] === 'x' || code[1] === 'X';
      const point = Number.parseInt(hex ? code.slice(2) : code.slice(1), hex ? 16 : 10);
      return Number.isFinite(point) && point >= 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match;
    }
    return ENTITIES[code] ?? match;
  });
}

export function plainText(html) {
  return decodeEntities(String(html || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

export function readAttribute(tag, name) {
  const match = tag.match(new RegExp(`\\b${name}="([^"]*)"`));
  return match ? decodeEntities(match[1]) : '';
}

export function drilldownArtifactPaths(project, version, nodeId, nodePath = []) {
  const base = architectureArtifactPaths(project, version);
  const safeId = (value) => String(value || 'node').replace(/[^a-zA-Z0-9_-]/g, '-').replace(/^-+/, '') || 'node';
  const ancestors = (Array.isArray(nodePath) ? nodePath : []).map(safeId).filter(Boolean).slice(0, 12);
  const safe = safeId(nodeId);
  const nodeKey = [...ancestors, safe].join('--');
  const dir = path.join(base.dir, 'nodes', nodeKey);
  return {
    ...base,
    nodeId: safe,
    nodeKey,
    nodePath: ancestors,
    nodeDir: dir,
    nodeRelativeDir: path.join(base.relativeDir, 'nodes', nodeKey),
    detail: path.join(dir, 'detail.json'),
    nodeStatus: path.join(dir, 'status.json'),
    prompt: path.join(dir, 'prompt.json'),
    nodeCandidate: path.join(dir, 'candidate.json'),
    nodeHtml: path.join(dir, 'architecture.html'),
  };
}

export function architectureArtifactPaths(project, version) {
  const normalized = normalizeVersion(version);
  const folder = versionFolder(normalized);
  const dir = path.join(project.path, '.arcvista', 'archify', folder);
  return {
    version: normalized,
    folder,
    dir,
    relativeDir: path.join('.arcvista', 'archify', folder),
    candidate: path.join(dir, 'candidate.json'),
    status: path.join(dir, 'status.json'),
    html: path.join(dir, 'architecture.html'),
  };
}

export function stripLegend(svg, { shrink = true } = {}) {
  const start = svg.search(/<g\b[^>]*\bdata-legend(?:\s*=\s*"[^"]*")?(?=\s|>)/);
  if (start < 0) return svg;
  const tagRe = /<\/?g\b[^>]*>/g;
  tagRe.lastIndex = start;
  let depth = 0;
  let end = -1;
  let match;
  while ((match = tagRe.exec(svg))) {
    if (match[0].startsWith('</')) {
      depth -= 1;
      if (depth === 0) {
        end = tagRe.lastIndex;
        break;
      }
    } else if (!match[0].endsWith('/>')) {
      depth += 1;
    }
  }
  if (end < 0) return svg;
  const group = svg.slice(start, end);
  let top = Infinity;
  for (const point of group.matchAll(/\by="([\d.]+)"/g)) {
    const value = Number(point[1]);
    if (Number.isFinite(value) && value < top) top = value;
  }
  const box = svg.match(/viewBox="([^"]+)"/);
  let out = svg.slice(0, start) + svg.slice(end);
  if (box && shrink) {
    const [x, y, width, height] = box[1].trim().split(/[\s,]+/).map(Number);
    if (Number.isFinite(top) && top > height * 0.6 && top > 20) {
      const nextHeight = Math.round((top - 12) * 10) / 10;
      out = out.replace(box[0], `viewBox="${x} ${y} ${width} ${nextHeight}"`);
    }
  }
  return out;
}

export function sanitizeSvg(svg) {
  return String(svg)
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-zA-Z]+\s*=\s*("[^"]*"|'[^']*')/g, '')
    .replace(/\s(href|xlink:href)\s*=\s*("\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi, '');
}

export function extractSvg(html) {
  const start = html.indexOf('<svg');
  const end = html.indexOf('</svg>', start);
  if (start < 0 || end < 0) return null;
  return sanitizeSvg(html.slice(start, end + 6));
}

function extractEvidence(html) {
  const match = html.match(/<script[^>]*id="archify-source-evidence-data"[^>]*>([\s\S]*?)<\/script>/i);
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

function sourceList(item, evidence) {
  const fromCandidate = Array.isArray(item?.sources) ? item.sources : [];
  const fromEvidence = evidence?.nodes?.[item?.id] || [];
  const merged = new Map();
  for (const source of fromCandidate) {
    if (!source?.path) continue;
    merged.set(`${source.path}:${source.line || 0}`, {
      path: String(source.path),
      line: Number(source.line) || null,
      endLine: Number(source.end_line ?? source.endLine) || null,
      label: String(source.label || ''),
      href: source.href || null,
    });
  }
  for (const source of fromEvidence) {
    if (!source?.path) continue;
    const key = `${source.path}:${source.line || 0}`;
    const current = merged.get(key) || {
      path: String(source.path),
      line: Number(source.line) || null,
      endLine: Number(source.endLine ?? source.end_line) || null,
      label: '',
      href: null,
    };
    current.href = source.href || current.href;
    current.label = current.label || String(source.label || '');
    merged.set(key, current);
  }
  return [...merged.values()].slice(0, 24);
}

function normalizeNode(raw, evidence) {
  const id = String(raw.id || '').trim();
  if (!id) return null;
  return {
    id,
    kind: String(raw.type || raw.kind || 'external'),
    label: String(raw.label || raw.name || id),
    sublabel: raw.sublabel ? String(raw.sublabel) : '',
    tag: raw.tag ? String(raw.tag) : '',
    context: raw.context ? String(raw.context) : '',
    sources: sourceList(raw, evidence),
  };
}

function connectionsFromSvg(svg) {
  const found = new Map();
  for (const match of svg.matchAll(/<path\b([^>]*\bdata-edge-from="[^"]*"[^>]*)>/g)) {
    const tag = match[0];
    const id = readAttribute(tag, 'data-edge-id');
    const from = readAttribute(tag, 'data-edge-from');
    const to = readAttribute(tag, 'data-edge-to');
    if (!from || !to) continue;
    const key = id || `${from}->${to}`;
    if (!found.has(key)) found.set(key, { id: key, from, to, label: '' });
  }
  for (const match of svg.matchAll(/<g\b([^>]*\bdata-edge-label="[^"]*"[^>]*)>/g)) {
    const tag = match[0];
    const id = readAttribute(tag, 'data-edge-id');
    const from = readAttribute(tag, 'data-edge-from');
    const to = readAttribute(tag, 'data-edge-to');
    if (!from || !to) continue;
    const key = id || `${from}->${to}`;
    const current = found.get(key) || { id: key, from, to, label: '' };
    current.label = readAttribute(tag, 'data-edge-label');
    found.set(key, current);
  }
  return [...found.values()];
}

function svgNodeMeta(svg) {
  const meta = new Map();
  for (const match of svg.matchAll(/<g\b([^>]*\bdata-node-id="[^"]*"[^>]*)>/g)) {
    const tag = match[0];
    const id = readAttribute(tag, 'data-node-id');
    if (!id || meta.has(id)) continue;
    meta.set(id, {
      kind: readAttribute(tag, 'data-node-kind'),
      label: readAttribute(tag, 'data-node-label'),
      sublabel: readAttribute(tag, 'data-node-sublabel'),
      tag: readAttribute(tag, 'data-node-tag'),
      context: readAttribute(tag, 'data-node-context'),
    });
  }
  return meta;
}

function nodesFromSvg(svg, evidence) {
  return [...svgNodeMeta(svg)].map(([id, raw]) => normalizeNode({ id, ...raw }, evidence));
}

function legendFromSvg(svg, counts) {
  const legend = [];
  for (const match of svg.matchAll(/<g\b([^>]*\bdata-legend-kind="[^"]*"[^>]*)>/g)) {
    const tag = match[0];
    const kind = readAttribute(tag, 'data-legend-kind');
    if (!kind) continue;
    legend.push({
      kind,
      label: readAttribute(tag, 'data-legend-label') || kind,
      count: counts[kind] ?? 0,
    });
  }
  return legend;
}

function countKinds(nodes) {
  const counts = {};
  for (const node of nodes) {
    const kind = node.kind || 'external';
    counts[kind] = (counts[kind] || 0) + 1;
  }
  return counts;
}

function normalizeCandidate(candidate, evidence, svgMeta = new Map()) {
  const components = Array.isArray(candidate?.components) ? candidate.components : [];
  const nodes = components.map((component) => {
    const node = normalizeNode(component, evidence);
    const authored = svgMeta.get(node?.id);
    if (!node || !authored) return node;
    return {
      ...node,
      kind: node.kind || authored.kind || 'external',
      sublabel: node.sublabel || authored.sublabel,
      tag: node.tag || authored.tag,
      context: node.context || authored.context,
    };
  }).filter(Boolean);
  const connections = (Array.isArray(candidate?.connections) ? candidate.connections : []).map((connection, index) => ({
    id: String(connection.id || `edge-${index + 1}`),
    from: String(connection.from || ''),
    to: String(connection.to || ''),
    label: connection.label ? String(connection.label) : '',
  })).filter((connection) => connection.from && connection.to);
  const cards = (Array.isArray(candidate?.cards) ? candidate.cards : []).map((card) => ({
    title: String(card.title || ''),
    dot: String(card.dot || ''),
    items: (Array.isArray(card.items) ? card.items : []).map((item) => String(item)).filter(Boolean),
  })).filter((card) => card.title && card.items.length);
  return { components, nodes, connections, cards };
}

function buildResult({ artifact, html, candidate, evidence }) {
  const rawSvg = extractSvg(html);
  if (!rawSvg) return null;
  const svg = stripLegend(rawSvg);
  const svgMeta = svgNodeMeta(rawSvg);
  const fromCandidate = normalizeCandidate(candidate, evidence, svgMeta);
  const nodes = fromCandidate.nodes.length ? fromCandidate.nodes : nodesFromSvg(rawSvg, evidence);
  const nodeIds = new Set(nodes.map((node) => node.id));
  const connections = (fromCandidate.connections.length ? fromCandidate.connections : connectionsFromSvg(rawSvg))
    .filter((connection) => nodeIds.has(connection.from) && nodeIds.has(connection.to));
  const counts = countKinds(nodes);
  const legend = legendFromSvg(rawSvg, counts);
  for (const [kind, count] of Object.entries(counts)) {
    if (!legend.some((item) => item.kind === kind)) legend.push({ kind, label: '', count });
  }
  const title = String(
    candidate?.meta?.title ||
    plainText((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1]) ||
    plainText((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]) ||
    artifact.directory,
  );
  return {
    available: true,
    directory: artifact.directory,
    html: artifact.html,
    path: artifact.htmlPath,
    generatedAt: new Date(artifact.stamp || Date.now()).toISOString(),
    quality: candidate?.meta?.quality_profile || '',
    title,
    subtitle: `${nodes.length} 个组件 · ${connections.length} 条关系`,
    repository: candidate?.meta?.repository || evidence?.repository || null,
    svg,
    nodes,
    connections,
    cards: fromCandidate.cards,
    counts,
    legend,
    evidence: evidence ? {
      verified: Boolean(evidence.verified),
      referenceCount: Number(evidence.referenceCount) || 0,
      repository: evidence.repository || null,
    } : null,
  };
}

function unavailable(version, paths, status, error = null, meta = null) {
  const startedAt = meta?.startedAt || null;
  return {
    available: false,
    version,
    status,
    stage: meta?.stage || null,
    stageLabel: meta?.stageLabel || null,
    progress: Number.isFinite(Number(meta?.progress)) ? Number(meta.progress) : null,
    path: paths.html,
    directory: paths.relativeDir,
    generatedAt: meta?.generatedAt || null,
    startedAt,
    updatedAt: meta?.updatedAt || null,
    finishedAt: meta?.finishedAt || null,
    elapsedMs: startedAt ? Math.max(0, Date.now() - new Date(startedAt).getTime()) : null,
    durationMs: meta?.durationMs ?? null,
    model: meta?.model || null,
    attempts: meta?.attempts ?? null,
    source: meta?.source || null,
    warning: meta?.warning || null,
    stages: Array.isArray(meta?.stages) ? meta.stages : [],
    error: error || meta?.error || null,
    statusInfo: meta,
  };
}

export async function readArchifyArtifact(project, options = {}) {
  if (!project?.path) return { available: false, status: 'missing', error: 'project_missing' };
  const paths = architectureArtifactPaths(project, options.version);
  const { version } = paths;
  let meta = null;
  try {
    meta = JSON.parse(await readFile(paths.status, 'utf8'));
  } catch {
    meta = null;
  }
  if (!meta) return unavailable(version, paths, 'missing');
  if (meta.status !== 'ready') {
    if ((meta.status === 'running' || meta.status === 'queued') && !isJobActive(jobKey('architecture', project.id, version))) {
      meta = {
        ...meta,
        status: 'interrupted',
        stage: 'interrupted',
        stageLabel: '任务中断',
        error: meta.error || '任务因插件宿主重启中断，请重新生成。',
        finishedAt: new Date().toISOString(),
      };
      try { await writeFile(paths.status, `${JSON.stringify(meta, null, 2)}\n`, 'utf8'); } catch { /* best effort */ }
    }
    return unavailable(version, paths, meta.status || 'failed', meta.error || null, meta);
  }
  if (!existsSync(paths.html)) {
    return unavailable(version, paths, 'failed', 'architecture.html 不存在', meta);
  }
  let stamp = 0;
  try {
    stamp = (await stat(paths.html)).mtimeMs;
  } catch {
    stamp = 0;
  }
  const key = `${paths.html}:${stamp}`;
  const cached = cache.get(key);
  if (cached) return { ...cached, statusInfo: meta };
  const html = await readFile(paths.html, 'utf8');
  let candidate = null;
  try {
    candidate = JSON.parse(await readFile(paths.candidate, 'utf8'));
  } catch {
    candidate = null;
  }
  const evidence = extractEvidence(html);
  const parsed = buildResult({
    artifact: { directory: paths.relativeDir, html: 'architecture.html', htmlPath: paths.html, stamp },
    html,
    candidate,
    evidence,
  });
  if (!parsed) return unavailable(version, paths, 'failed', 'SVG 未生成', meta);
  const result = {
    ...parsed,
    version,
    status: 'ready',
    stage: 'ready',
    stageLabel: meta.stageLabel || '完成',
    progress: 100,
    source: meta.source || meta.generator || 'archify',
    generatedAt: meta.generatedAt || parsed.generatedAt,
    startedAt: meta.startedAt || null,
    finishedAt: meta.finishedAt || null,
    durationMs: meta.durationMs ?? null,
    model: meta.model || null,
    attempts: meta.attempts ?? null,
    warning: meta.warning || null,
    stages: Array.isArray(meta.stages) ? meta.stages : [],
    statusInfo: meta,
  };
  cache.set(key, result);
  if (cache.size > 12) cache.delete(cache.keys().next().value);
  return result;
}


export async function listDrilldownStatuses(project, version) {
  if (!project?.path) return [];
  const base = architectureArtifactPaths(project, version);
  const nodesDir = path.join(base.dir, 'nodes');
  let entries = [];
  try { entries = await readdir(nodesDir, { withFileTypes: true }); } catch { return []; }
  const items = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    let meta = null;
    try { meta = JSON.parse(await readFile(path.join(nodesDir, entry.name, 'status.json'), 'utf8')); } catch { meta = null; }
    if (!meta) continue;
    const nodeId = String(meta.nodeId || entry.name);
    const nodeKey = String(meta.nodeKey || entry.name);
    let status = meta.status || 'unknown';
    if ((status === 'running' || status === 'queued') && !isJobActive(jobKey('drilldown', project.id, base.version, nodeKey))) {
      status = 'interrupted';
    }
    items.push({
      key: nodeKey,
      nodeId,
      nodePath: Array.isArray(meta.nodePath) ? meta.nodePath : [],
      status,
      stage: meta.stage || null,
      stageLabel: meta.stageLabel || null,
      progress: Number.isFinite(Number(meta.progress)) ? Math.max(0, Math.min(100, Number(meta.progress))) : 0,
      updatedAt: meta.updatedAt || meta.finishedAt || meta.startedAt || null,
      componentCount: meta.componentCount ?? null,
      error: meta.error || null,
    });
  }
  return items;
}

export async function readDrilldownArtifact(project, version, nodeId, nodePath = []) {
  if (!project?.path) return { available: false, status: 'missing', error: 'project_missing' };
  const paths = drilldownArtifactPaths(project, version, nodeId, nodePath);
  let meta = null;
  try {
    meta = JSON.parse(await readFile(paths.nodeStatus, 'utf8'));
  } catch {
    meta = null;
  }
  if (!meta) {
    return {
      available: false,
      version: paths.version,
      nodeId: paths.nodeId,
      status: 'missing',
      path: paths.nodeHtml,
      directory: paths.nodeRelativeDir,
    };
  }
  if (meta.status !== 'ready') {
    if ((meta.status === 'running' || meta.status === 'queued') && !isJobActive(jobKey('drilldown', project.id, paths.version, paths.nodeKey))) {
      meta = {
        ...meta,
        status: 'interrupted',
        stage: 'interrupted',
        stageLabel: '任务中断',
        error: meta.error || '任务因插件宿主重启中断，请重新生成。',
        finishedAt: new Date().toISOString(),
      };
      try { await writeFile(paths.nodeStatus, `${JSON.stringify(meta, null, 2)}\n`, 'utf8'); } catch { /* best effort */ }
    }
    return {
      ...unavailable(paths.version, { html: paths.nodeHtml, relativeDir: paths.nodeRelativeDir }, meta.status || 'failed', meta.error || null, meta),
      nodeId: paths.nodeId,
    };
  }
  if (!existsSync(paths.nodeHtml)) {
    return {
      available: false,
      version: paths.version,
      nodeId: paths.nodeId,
      status: 'failed',
      path: paths.nodeHtml,
      directory: paths.nodeRelativeDir,
      error: 'architecture.html 不存在',
      statusInfo: meta,
    };
  }
  let stamp = 0;
  try { stamp = (await stat(paths.nodeHtml)).mtimeMs; } catch { stamp = 0; }
  const key = `${paths.nodeHtml}:${stamp}`;
  const cached = cache.get(key);
  if (cached) return { ...cached, statusInfo: meta };
  const html = await readFile(paths.nodeHtml, 'utf8');
  let candidate = null;
  try { candidate = JSON.parse(await readFile(paths.nodeCandidate, 'utf8')); } catch { candidate = null; }
  let detail = null;
  try { detail = JSON.parse(await readFile(paths.detail, 'utf8')); } catch { detail = null; }
  const parsed = buildResult({
    artifact: { directory: paths.nodeRelativeDir, html: 'architecture.html', htmlPath: paths.nodeHtml, stamp },
    html,
    candidate,
    evidence: extractEvidence(html),
  });
  if (!parsed) {
    return {
      available: false,
      version: paths.version,
      nodeId: paths.nodeId,
      status: 'failed',
      path: paths.nodeHtml,
      directory: paths.nodeRelativeDir,
      error: 'SVG 未生成',
      statusInfo: meta,
    };
  }
  const result = {
    ...parsed,
    nodeId: paths.nodeId,
    version: paths.version,
    status: 'ready',
    stage: 'ready',
    stageLabel: meta.stageLabel || '完成',
    progress: 100,
    source: meta.source || 'archify+agent',
    generatedAt: meta.generatedAt || parsed.generatedAt,
    startedAt: meta.startedAt || null,
    finishedAt: meta.finishedAt || null,
    durationMs: meta.durationMs ?? null,
    model: meta.model || null,
    attempts: meta.attempts ?? null,
    warning: meta.warning || null,
    stages: Array.isArray(meta.stages) ? meta.stages : [],
    detail,
    statusInfo: meta,
  };
  cache.set(key, result);
  if (cache.size > 12) cache.delete(cache.keys().next().value);
  return result;
}
