import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { normalizeVersion, updateSnapshotArchitecture, versionFolder } from './artifacts.js';
import { execSafe } from './util.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DATA_DIR = process.env.ARCVISTA_DATA || path.join(os.homedir(), '.dsh', 'arcvista');

function resolveArchifyCli() {
  if (process.env.ARCVISTA_ARCHIFY_BIN) return process.env.ARCVISTA_ARCHIFY_BIN;
  const versionRoot = path.join(DATA_DIR, 'packages', 'archify');
  try {
    const versions = readdirSync(versionRoot, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort().reverse();
    for (const version of versions) {
      const candidate = path.join(versionRoot, version, 'bin', 'archify.mjs');
      if (existsSync(candidate)) return candidate;
    }
  } catch { /* not installed */ }
  const buildSource = path.join(ROOT, '..', 'platform', 'subplugins', 'archify', 'bin', 'archify.mjs');
  if (existsSync(buildSource)) return buildSource;
  const legacy = path.join(ROOT, 'skills', 'archify', 'bin', 'archify.mjs');
  return existsSync(legacy) ? legacy : buildSource;
}

function safeId(value, fallback) {
  const text = String(value || fallback || 'node').replace(/[^a-zA-Z0-9_-]/g, '-');
  return /^[a-zA-Z]/.test(text) ? text : `n-${text}`;
}

function component(type, item, index, row, prefix) {
  const positions = { frontend: [60 + (index % 4) * 220, 40], cloud: [60 + (index % 4) * 220, 180], backend: [300 + (index % 4) * 220, 180], external: [300 + (index % 4) * 220, 320], database: [60 + (index % 4) * 220, 460] };
  const [x, y] = positions[type] || [60 + (index % 4) * 220, row];
  return {
    id: safeId(item.id, `${prefix}-${index + 1}`),
    type,
    label: String(item.name || item.id || `${prefix} ${index + 1}`).slice(0, 48),
    sublabel: String(item.tech || item.type || '').slice(0, 48) || undefined,
    pos: [x, y + Math.floor(index / 4) * 90],
    size: [160, 60],
  };
}

export function applyLayeredLayout(components) {
  if (!Array.isArray(components) || !components.length) return components;
  const layered = {
    clients: components.filter((item) => item.type === 'frontend' || item.type === 'mini'),
    gateway: components.find((item) => item.type === 'cloud'),
    services: components.filter((item) => item.type === 'backend'),
    libraries: components.filter((item) => item.type === 'external'),
    data: components.filter((item) => item.type === 'database'),
  };
  let rowY = 60;
  const clientRows = Math.max(1, Math.ceil(layered.clients.length / 5));
  layered.clients.forEach((item, index) => {
    item.pos = [60 + (index % 5) * 300, rowY + Math.floor(index / 5) * 120];
    item.size = [180, 60];
  });
  rowY += clientRows * 120 + 60;
  if (layered.gateway) {
    layered.gateway.pos = [60, rowY];
    layered.gateway.size = [Math.max(600, Math.min(5, layered.clients.length) * 300), 70];
    rowY += 130;
  }
  layered.services.forEach((item, index) => {
    item.pos = [60 + (index % 4) * 300, rowY + Math.floor(index / 4) * 140];
    item.size = [180, 60];
  });
  if (layered.services.length) rowY += Math.ceil(layered.services.length / 4) * 140 + 20;
  layered.libraries.forEach((item, index) => {
    item.pos = [60 + (index % 4) * 300, rowY];
    item.size = [180, 60];
  });
  if (layered.libraries.length) rowY += 120;
  layered.data.forEach((item, index) => {
    item.pos = [60 + (index % 4) * 300, rowY];
    item.size = [180, 60];
  });
  const assigned = new Set([
    ...layered.clients, ...layered.services, ...layered.libraries, ...layered.data,
    ...(layered.gateway ? [layered.gateway] : []),
  ]);
  const rest = components.filter((item) => !assigned.has(item));
  if (rest.length) {
    rowY += 120;
    rest.forEach((item, index) => {
      item.pos = [60 + (index % 4) * 300, rowY + Math.floor(index / 4) * 120];
      item.size = [180, 60];
    });
  }
  return components;
}

export function ensureCandidateLayout(candidate, { force = false } = {}) {
  if (!candidate?.components?.length) return candidate;
  const needs = force || candidate.components.some((component) => !Array.isArray(component.pos) || component.pos.length < 2 || !Array.isArray(component.size) || component.size.length < 2);
  if (needs) applyLayeredLayout(candidate.components);
  return candidate;
}

export function buildCandidate(project, snapshot) {
  const payload = snapshot?.payload || {};
  const map = payload.map || {};
  const modules = payload.modules || [];
  const moduleByName = new Map(modules.map((module) => [module.name, module]));
  const components = [];
  const seen = new Set();
  const add = (componentItem) => {
    if (!componentItem || seen.has(componentItem.id)) return;
    seen.add(componentItem.id);
    const module = moduleByName.get(componentItem.label);
    if (module) componentItem.tag = `${module.files ?? 0} 文件`;
    components.push(componentItem);
  };

  (map.clients || []).forEach((item, index) => add(component('frontend', item, index, 40, 'client')));
  if (map.gateway) add(component('cloud', map.gateway, 0, 160, 'gateway'));
  (map.services || []).forEach((item, index) => add(component('backend', item, index, 280, 'service')));
  (map.libraries || []).forEach((item, index) => add(component('external', item, index, 400, 'library')));
  (map.data || []).forEach((item, index) => add(component('database', item, index, 520, 'data')));

  if (components.length < 3) {
    (payload.modules || []).slice(0, 12).forEach((item, index) => add(component('backend', { id: `module-${index + 1}`, name: item.name, tech: item.type }, index, 2, 'module')));
  }
  if (!components.length) {
    components.push({ id: 'application', type: 'backend', label: project.name, sublabel: project.kind || 'application', pos: [460, 280], size: [160, 60] });
  }

  // Keep the fallback legible without silently dropping services. Layered
  // rows (clients -> gateway -> services -> libraries/data) keep most edges
  // vertical/horizontal and pass Archify's edge-through-node validation even
  // when the scan has a dozen or more components.
  if (components.length > 18) components.length = 18;
  applyLayeredLayout(components);

  const connections = [];
  const componentIds = new Set(components.map((item) => item.id));
  (map.edges || []).forEach((edge, index) => {
    const from = safeId(edge.from, 'from');
    const to = safeId(edge.to, 'to');
    if (!componentIds.has(from) || !componentIds.has(to) || from === to) return;
    connections.push({
      id: `edge-${index + 1}`,
      from,
      to,
      variant: edge.kind === 'calls' || edge.kind === 'imports' ? 'emphasis' : 'dashed',
    });
  });

  const internal = components.filter((item) => item.type !== 'frontend').map((item) => item.id);
  const services = components.filter((item) => item.type === 'backend').map((item) => item.id);
  const risks = (payload.risks || []).slice(0, 5);
  return {
    schema_version: 1,
    diagram_type: 'architecture',
    meta: {
      title: `${project.name} · 系统总体架构`,
      subtitle: `${payload.kind || project.kind || 'application'} · ${components.length} components`,
      output: 'architecture.html',
      locale: 'zh-CN',
      quality_profile: 'standard',
    },
    components,
    boundaries: [],
    connections,
    cards: [
      { dot: 'cyan', title: '项目', items: [`类型：${payload.kind || project.kind || '待识别'}`, `技术栈：${(payload.frameworks || project.stack || []).slice(0, 4).join(' · ') || '未识别'}`, `模块：${modules.length}`] },
      { dot: 'emerald', title: '规模', items: [`接口：${(payload.endpoints || []).length}`, `文件：${modules.reduce((total, module) => total + (module.files || 0), 0)}`, `覆盖率：${snapshot?.coverage ?? 0}%`] },
      { dot: 'amber', title: '依赖', items: [`结构关系：${(map.edges || []).length} 条`, map.codeGraph?.crossUnitEdges ? `代码图谱：${map.codeGraph.crossUnitEdges} 条跨单元边` : '代码图谱：未接入', (map.data || []).length ? `数据组件：${(map.data || []).map((item) => item.name).slice(0, 4).join(' · ')}` : '数据组件：未识别'] },
      ...(risks.length ? [{ dot: 'rose', title: '风险', items: risks.map((risk) => String(risk.title || risk.detail || risk).slice(0, 80)) }] : []),
    ],
  };
}

function runDeliver(cwd, options = {}) {
  const args = [resolveArchifyCli(), 'deliver', 'architecture', 'candidate.json', 'architecture.html', '--quality', options.quality || 'standard', '--json'];
  if (options.repoRoot) args.push('--repo-root', options.repoRoot);
  return new Promise((resolve) => {
    execFile(process.execPath, args, {
      cwd,
      timeout: options.timeoutMs || 240_000,
      maxBuffer: 8 * 1024 * 1024,
    }, (error, stdout, stderr) => resolve({ error, stdout: String(stdout || ''), stderr: String(stderr || '') }));
  });
}

export async function repositoryMeta(project, snapshot) {
  const remote = await execSafe('git', ['-C', project.path, 'remote', 'get-url', 'origin'], { timeout: 5_000 });
  let url = remote.ok ? remote.stdout.trim() : '';
  if (url.startsWith('git@')) url = url.replace(/^git@([^:]+):/, 'https://$1/');
  if (!/^https?:\/\//i.test(url)) return null;
  const provider = /github/i.test(url) ? 'github' : /gitee/i.test(url) ? 'gitee' : /gitlab/i.test(url) ? 'gitlab' : null;
  if (!provider) return null;
  const full = await execSafe('git', ['-C', project.path, 'rev-parse', 'HEAD'], { timeout: 5_000 });
  const revision = (full.ok ? full.stdout : null) || snapshot?.payload?.git?.commit || null;
  if (!/^[a-fA-F0-9]{40}$/.test(revision || '')) return null;
  return { url, provider, revision };
}

function sourceLineCount(file) {
  try {
    const text = readFileSync(file, 'utf8');
    if (text.length > 2 * 1024 * 1024) return 0;
    const lines = text.split('\n').length;
    return text.endsWith('\n') ? Math.max(0, lines - 1) : lines;
  } catch {
    return 0;
  }
}

function cleanSources(list, project, repository) {
  if (!repository || !Array.isArray(list)) return [];
  const result = [];
  const counts = new Map();
  for (const source of list.slice(0, 3)) {
    const rel = String(source?.path || '').replace(/\\/g, '/').replace(/^\.\//, '');
    if (!rel || path.isAbsolute(rel) || rel.split('/').includes('..') || /(^|\/)\.git(\/|$)/.test(rel)) continue;
    const projectRoot = path.resolve(project.path);
    const absolute = path.resolve(projectRoot, rel);
    if (absolute !== projectRoot && !absolute.startsWith(`${projectRoot}${path.sep}`)) continue;
    if (!existsSync(absolute)) continue;
    if (!counts.has(absolute)) counts.set(absolute, sourceLineCount(absolute));
    const lineCount = counts.get(absolute);
    let line = Number.isFinite(Number(source.line)) ? Math.floor(Number(source.line)) : null;
    let endLine = Number.isFinite(Number(source.end_line ?? source.endLine)) ? Math.floor(Number(source.end_line ?? source.endLine)) : null;
    if (line !== null && (line < 1 || (lineCount > 0 && line > lineCount))) {
      line = null;
      endLine = null;
    }
    if (endLine !== null) {
      if (lineCount > 0 && endLine > lineCount) endLine = lineCount;
      if (line !== null && endLine < line) endLine = null;
    }
    result.push({
      path: rel,
      ...(line !== null ? { line } : {}),
      ...(endLine !== null ? { end_line: endLine } : {}),
      ...(source.label ? { label: String(source.label).slice(0, 48) } : {}),
    });
  }
  return result;
}

const COMPONENT_TYPES = new Set(['frontend', 'backend', 'database', 'cloud', 'security', 'messagebus', 'external']);
const COMPONENT_TYPE_ALIASES = {
  service: 'backend', api: 'backend', gateway: 'backend', server: 'backend', worker: 'backend',
  web: 'frontend', ui: 'frontend', client: 'frontend', mobile: 'frontend', app: 'frontend',
  db: 'database', datastore: 'database', storage: 'database',
  infra: 'cloud', infrastructure: 'cloud', platform: 'cloud', queue: 'messagebus', mq: 'messagebus',
  library: 'external', thirdparty: 'external', 'third-party': 'external',
};
const CARD_DOTS = new Set(['cyan', 'emerald', 'violet', 'amber', 'rose', 'orange', 'slate']);
const CARD_DOT_ALIASES = {
  green: 'emerald', teal: 'cyan', blue: 'cyan', purple: 'violet', pink: 'rose', red: 'rose',
  yellow: 'amber', gold: 'amber', gray: 'slate', grey: 'slate', black: 'slate', white: 'slate',
};
const CONNECTION_VARIANTS = new Set(['default', 'emphasis', 'security', 'dashed']);
const CONNECTION_VARIANT_ALIASES = { solid: 'default', normal: 'default', strong: 'emphasis', warning: 'security', risk: 'security', dotted: 'dashed' };

function normalizeComponentType(value) {
  const text = String(value || '').toLowerCase().trim();
  if (COMPONENT_TYPES.has(text)) return text;
  return COMPONENT_TYPE_ALIASES[text] || 'external';
}

function normalizeCardDot(value) {
  const text = String(value || '').toLowerCase().trim();
  if (CARD_DOTS.has(text)) return text;
  return CARD_DOT_ALIASES[text] || 'slate';
}

function textCells(value) {
  let cells = 0;
  for (const char of String(value || '')) {
    const code = char.codePointAt(0);
    cells += code > 0x2e7f ? 2 : 1;
  }
  return cells;
}

function shortenConnectionLabel(value, maxCells = 15) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (!text || textCells(text) <= maxCells) return text;
  const http = text.match(/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|TRACE)\s+(.+)$/i);
  if (http) {
    const segments = http[2].split('/').filter(Boolean);
    const tail = segments.slice(-1)[0] || '';
    const compact = `${http[1].toUpperCase()} /…/${tail}`;
    if (textCells(compact) <= maxCells) return compact;
  }
  let out = '';
  for (const char of text) {
    if (textCells(`${out}${char}…`) > maxCells) break;
    out += char;
  }
  return `${out.trimEnd()}…`;
}

function normalizeConnectionVariant(value) {
  const text = String(value || '').toLowerCase().trim();
  if (CONNECTION_VARIANTS.has(text)) return text;
  return CONNECTION_VARIANT_ALIASES[text] || 'default';
}

export function sanitizeCandidate(candidate, project, repository) {
  if (!candidate || !Array.isArray(candidate.components)) return null;
  const validRepository = repository
    && ['github', 'gitee', 'gitlab'].includes(repository.provider)
    && /^[a-fA-F0-9]{40}$/.test(repository.revision || '')
    ? repository
    : null;
  const seen = new Set();
  const idMap = new Map();
  candidate.components = candidate.components.filter((component) => {
    const original = String(component?.id || '').trim();
    if (!original || seen.has(original)) return false;
    seen.add(original);
    let id = original.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/^-+/, '') || 'component';
    let suffix = 2;
    while ([...idMap.values()].includes(id)) id = `${id}-${suffix++}`;
    idMap.set(original, id);
    component.id = id;
    component.type = normalizeComponentType(component.type);
    component.label = String(component.label || original).slice(0, 80);
    if (component.sources) component.sources = cleanSources(component.sources, project, validRepository);
    if (!component.sources?.length) delete component.sources;
    return true;
  });
  const ids = new Set(candidate.components.map((component) => component.id));
  if (Array.isArray(candidate.connections)) {
    candidate.connections = candidate.connections.map((connection) => {
      const next = {
        ...connection,
        from: idMap.get(String(connection?.from || '')) || String(connection?.from || ''),
        to: idMap.get(String(connection?.to || '')) || String(connection?.to || ''),
        variant: normalizeConnectionVariant(connection?.variant),
      };
      if (typeof next.label === 'string') {
        const label = shortenConnectionLabel(next.label);
        if (label) next.label = label;
        else delete next.label;
      }
      return next;
    }).filter((connection) => ids.has(connection.from) && ids.has(connection.to) && connection.from !== connection.to);
  }
  if (Array.isArray(candidate.cards)) {
    candidate.cards = candidate.cards.filter((card) => card && typeof card === 'object').map((card) => ({
      dot: normalizeCardDot(card.dot),
      title: String(card.title || '关键要点').slice(0, 160),
      items: (Array.isArray(card.items) ? card.items : []).filter((item) => typeof item === 'string').slice(0, 8).map((item) => item.slice(0, 240)),
    }));
  } else {
    delete candidate.cards;
  }
  if (!candidate.meta || typeof candidate.meta !== 'object') candidate.meta = {};
  const metaKeys = ['title', 'locale', 'translations', 'subtitle', 'output', 'animation', 'visual_preset', 'quality_profile', 'engineering_profile', 'repository', 'views', 'legend', 'viewBox'];
  candidate.meta = Object.fromEntries(metaKeys.filter((key) => candidate.meta[key] !== undefined).map((key) => [key, candidate.meta[key]]));
  if (candidate.components.some((component) => component.sources?.length) && validRepository) {
    candidate.meta.repository = validRepository;
  } else if (candidate.meta.repository) {
    delete candidate.meta.repository;
  }
  return candidate;
}

export async function renderCandidateAt({ dir, project, candidate, quality = 'showcase', repoRoot = true, mode = null }) {
  await mkdir(dir, { recursive: true });
  const candidatePath = path.join(dir, 'candidate.json');
  const htmlPath = path.join(dir, 'architecture.html');
  await writeFile(candidatePath, `${JSON.stringify(candidate, null, 2)}\n`, 'utf8');
  const hasSources = Array.isArray(candidate.components) && candidate.components.some((component) => component.sources?.length);
  const selectedMode = mode || (hasSources ? 'finalize' : 'deliver');
  const outDir = path.join(dir, 'review');
  let result = selectedMode === 'finalize'
    ? await runFinalize(dir, { quality, repoRoot: repoRoot ? project.path : null, outDir })
    : await runDeliver(dir, { quality, repoRoot: repoRoot ? project.path : null });
  let parsed = null;
  try { parsed = JSON.parse(String(result.stdout || '')); } catch { parsed = null; }
  const ready = !result.error && (!parsed || parsed.ok !== false) && existsSync(htmlPath);
  if (selectedMode === 'finalize') {
    await rm(outDir, { recursive: true, force: true }).catch(() => {});
  }
  return {
    ok: ready,
    error: ready ? null : deliveryFailure(result),
    warning: null,
    dir,
    candidatePath,
    htmlPath: ready ? htmlPath : null,
    componentCount: candidate.components?.length || 0,
    connectionCount: candidate.connections?.length || 0,
    quality,
    mode,
    delivery: result,
  };
}

export async function renderCandidateArtifact({ project, candidate, version, quality = 'showcase', repoRoot = true }) {
  const normalized = normalizeVersion(version);
  const folder = versionFolder(normalized);
  const dir = path.join(project.path, '.arcvista', 'archify', folder);
  return renderCandidateAt({ dir, project, candidate, quality, repoRoot });
}

function runFinalize(cwd, options = {}) {
  const args = [
    resolveArchifyCli(), 'finalize', 'architecture', 'candidate.json', 'architecture.html',
    '--quality', options.quality || 'showcase', '--json',
    '--out-dir', options.outDir || path.join(cwd, 'review'),
  ];
  if (options.repoRoot) args.push('--repo-root', options.repoRoot);
  return new Promise((resolve) => {
    execFile(process.execPath, args, {
      cwd,
      timeout: options.timeoutMs || 900_000,
      maxBuffer: 16 * 1024 * 1024,
    }, (error, stdout, stderr) => resolve({ error, stdout: String(stdout || ''), stderr: String(stderr || '') }));
  });
}

function deliveryFailure(result) {
  const stdout = String(result?.stdout || '').trim();
  if (stdout.startsWith('{')) {
    try {
      const parsed = JSON.parse(stdout);
      const message = parsed.error || parsed.diagnostics?.[0]?.message || (parsed.ok === false ? 'Archify 校验未通过' : null);
      if (message) return String(message).slice(0, 500);
    } catch {
      // Fall through to stderr.
    }
  }
  return String(result?.stderr || result?.error?.message || 'archify_failed').trim().slice(0, 500);
}

export async function generateArchitectureArtifact(project, snapshot, options = {}) {
  const version = normalizeVersion(options.version || snapshot?.version);
  const folder = versionFolder(version);
  const dir = path.join(project.path, '.arcvista', 'archify', folder);
  const candidatePath = path.join(dir, 'candidate.json');
  const htmlPath = path.join(dir, 'architecture.html');
  const statusPath = path.join(dir, 'status.json');
  await mkdir(dir, { recursive: true });
  const candidate = sanitizeCandidate(buildCandidate(project, snapshot), project, await repositoryMeta(project, snapshot));
  await writeFile(candidatePath, `${JSON.stringify(candidate, null, 2)}\n`, 'utf8');
  const startedAt = new Date().toISOString();
  const base = {
    version,
    folder,
    status: 'pending',
    startedAt,
    generatedAt: null,
    finishedAt: null,
    artifact: 'architecture.html',
    candidate: 'candidate.json',
    componentCount: candidate.components.length,
    connectionCount: candidate.connections.length,
    generator: 'archify',
    error: null,
  };
  await writeFile(statusPath, `${JSON.stringify(base, null, 2)}\n`, 'utf8');

  let result = null;
  let error = null;
  try {
    result = await (options.deliver || ((target) => runDeliver(target, { quality: 'standard', repoRoot: project.path })))(dir);
  } catch (failure) {
    error = String(failure?.message || failure);
  }
  if (!error && result?.error) error = deliveryFailure(result);
  const ready = !error && existsSync(htmlPath);
  if (!ready && !error) error = 'architecture.html 未生成';
  const status = {
    ...base,
    status: ready ? 'ready' : 'failed',
    generatedAt: ready ? new Date().toISOString() : null,
    finishedAt: new Date().toISOString(),
    error: ready ? null : error,
  };
  await writeFile(statusPath, `${JSON.stringify(status, null, 2)}\n`, 'utf8');
  const result_ = { ...status, dir, candidatePath, htmlPath: ready ? htmlPath : null };
  await updateSnapshotArchitecture(project.path, version, result_).catch(() => {});
  return result_;
}
