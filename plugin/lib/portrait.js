/**
 * Candidate sanitizing and repository provenance for ArcVista's Archify jobs.
 *
 * ArcVista no longer lays out diagrams itself: the scoped agent authors a
 * candidate and the bundled Archify CLI validates it. This module only makes
 * the persisted candidate schema-safe (stable ids, allowed fields, no fixed
 * geometry) and attaches repository evidence.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { execSafe } from './util.js';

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
const NODE_ICONS = new Set([
  'calendar', 'clock', 'person', 'briefcase', 'flag', 'moon',
  'frontend', 'backend', 'database', 'cloud', 'security', 'messagebus', 'external',
  'start', 'active', 'waiting', 'decision', 'success', 'failure', 'stop', 'neutral', 'none',
]);
const CARD_DOTS = new Set(['cyan', 'emerald', 'violet', 'amber', 'rose', 'orange', 'slate']);
const CARD_DOT_ALIASES = {
  green: 'emerald', teal: 'cyan', blue: 'cyan', purple: 'violet', pink: 'rose', red: 'rose',
  yellow: 'amber', gold: 'amber', gray: 'slate', grey: 'slate', black: 'slate', white: 'slate',
};
const CONNECTION_VARIANTS = new Set(['default', 'emphasis', 'security', 'dashed']);
const CONNECTION_VARIANT_ALIASES = { solid: 'default', normal: 'default', strong: 'emphasis', warning: 'security', risk: 'security', dotted: 'dashed' };
const SIDES = new Set(['left', 'right', 'top', 'bottom']);
const ROUTES = new Set(['auto', 'straight', 'orthogonal-h', 'orthogonal-v']);

const COMPONENT_KEYS = ['id', 'type', 'label', 'sublabel', 'tag', 'icon', 'brand', 'sources', 'row', 'col', 'pos', 'size'];
const CONNECTION_KEYS = ['id', 'from', 'to', 'label', 'variant', 'fromSide', 'toSide', 'route', 'via', 'labelAt', 'labelDx', 'labelDy', 'labelSegment', 'width'];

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

function normalizeConnectionVariant(value) {
  const text = String(value || '').toLowerCase().trim();
  if (CONNECTION_VARIANTS.has(text)) return text;
  return CONNECTION_VARIANT_ALIASES[text] || 'default';
}

function isPoint(value) {
  return Array.isArray(value)
    && value.length === 2
    && Number.isFinite(Number(value[0]))
    && Number.isFinite(Number(value[1]));
}

function isSize(value) {
  return isPoint(value) && Number(value[0]) > 0 && Number(value[1]) > 0;
}

function validBrand(brand) {
  if (typeof brand === 'string') {
    const text = brand.trim();
    if (!text || text.length > 2048) return null;
    if (/^https?:\/\//i.test(text)) return text;
    return text.length <= 80 && !/[\r\n]/.test(text) ? text : null;
  }
  if (brand && typeof brand === 'object' && typeof brand.url === 'string' && /^https?:\/\//i.test(brand.url) && /^[a-f0-9]{64}$/i.test(String(brand.sha256 || ''))) {
    return { url: brand.url, sha256: String(brand.sha256).toLowerCase() };
  }
  return null;
}

function projectKeys(object, keys) {
  const out = {};
  for (const key of keys) {
    if (object && object[key] !== undefined) out[key] = object[key];
  }
  return out;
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

/**
 * Make a model-authored candidate safe for Archify: stable ids, only schema
 * fields, normalized enums, bounded text. Geometry (pos/size/route/via) is
 * preserved exactly as authored — Archify owns the layout contract.
 */
export function sanitizeCandidate(candidate, project, repository) {
  if (!candidate || !Array.isArray(candidate.components)) return null;
  const validRepository = repository
    && ['github', 'gitee', 'gitlab'].includes(repository.provider)
    && /^[a-fA-F0-9]{40}$/.test(repository.revision || '')
    ? repository
    : null;

  const seen = new Set();
  const idMap = new Map();
  const used = new Set();
  candidate.components = candidate.components.filter((component) => {
    const original = String(component?.id || '').trim();
    if (!original || seen.has(original)) return false;
    seen.add(original);
    let id = original.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/^-+/, '') || 'component';
    let suffix = 2;
    while (used.has(id)) id = `${original.replace(/[^a-zA-Z0-9_-]/g, '-') || 'component'}-${suffix++}`;
    used.add(id);
    idMap.set(original, id);
    component.id = id;
    return true;
  });
  candidate.components = candidate.components.map((component) => {
    const clean = projectKeys(component, COMPONENT_KEYS);
    clean.type = normalizeComponentType(clean.type);
    clean.label = String(clean.label || clean.id).slice(0, 80);
    if (clean.sublabel !== undefined) clean.sublabel = String(clean.sublabel).slice(0, 80);
    if (clean.tag !== undefined) clean.tag = String(clean.tag).slice(0, 80);
    if (clean.icon !== undefined && !NODE_ICONS.has(String(clean.icon))) delete clean.icon;
    if (clean.brand !== undefined) {
      const brand = validBrand(clean.brand);
      if (brand) clean.brand = brand;
      else delete clean.brand;
    }
    for (const key of ['row', 'col']) {
      if (clean[key] !== undefined) {
        const value = Number(clean[key]);
        if (Number.isInteger(value) && value >= 0) clean[key] = value;
        else delete clean[key];
      }
    }
    if (clean.pos !== undefined) {
      if (isPoint(clean.pos)) clean.pos = [Number(clean.pos[0]), Number(clean.pos[1])];
      else delete clean.pos;
    }
    if (clean.size !== undefined) {
      if (isSize(clean.size)) clean.size = [Number(clean.size[0]), Number(clean.size[1])];
      else delete clean.size;
    }
    if (clean.sources) clean.sources = cleanSources(clean.sources, project, validRepository);
    if (!clean.sources?.length) delete clean.sources;
    return clean;
  });
  const ids = new Set(candidate.components.map((component) => component.id));

  if (Array.isArray(candidate.connections)) {
    candidate.connections = candidate.connections.map((connection) => {
      const clean = projectKeys(connection, CONNECTION_KEYS);
      clean.from = idMap.get(String(connection?.from || '')) || String(connection?.from || '');
      clean.to = idMap.get(String(connection?.to || '')) || String(connection?.to || '');
      clean.variant = normalizeConnectionVariant(clean.variant);
      if (clean.fromSide !== undefined && !SIDES.has(String(clean.fromSide))) delete clean.fromSide;
      if (clean.toSide !== undefined && !SIDES.has(String(clean.toSide))) delete clean.toSide;
      if (clean.route !== undefined && !ROUTES.has(String(clean.route))) delete clean.route;
      if (clean.via !== undefined) {
        clean.via = Array.isArray(clean.via)
          ? clean.via.filter(isPoint).slice(0, 24).map((point) => [Number(point[0]), Number(point[1])])
          : undefined;
        if (!clean.via?.length) delete clean.via;
      }
      if (clean.labelAt !== undefined) {
        if (isPoint(clean.labelAt)) clean.labelAt = [Number(clean.labelAt[0]), Number(clean.labelAt[1])];
        else delete clean.labelAt;
      }
      for (const key of ['labelDx', 'labelDy']) {
        if (clean[key] !== undefined) {
          if (Number.isFinite(Number(clean[key]))) clean[key] = Number(clean[key]);
          else delete clean[key];
        }
      }
      if (clean.labelSegment !== undefined) {
        if (Number.isInteger(clean.labelSegment) && clean.labelSegment >= 0) clean.labelSegment = Number(clean.labelSegment);
        else delete clean.labelSegment;
      }
      if (clean.width !== undefined) {
        if (Number.isFinite(Number(clean.width)) && Number(clean.width) >= 0.5) clean.width = Number(clean.width);
        else delete clean.width;
      }
      if (typeof clean.label === 'string') {
        const label = shortenConnectionLabel(clean.label);
        if (label) clean.label = label;
        else delete clean.label;
      } else {
        delete clean.label;
      }
      return clean;
    }).filter((connection) => ids.has(connection.from) && ids.has(connection.to) && connection.from !== connection.to);
  } else {
    delete candidate.connections;
  }

  if (Array.isArray(candidate.boundaries)) {
    candidate.boundaries = candidate.boundaries.filter((boundary) => {
      if (!boundary || typeof boundary !== 'object') return false;
      const kind = String(boundary.kind || '');
      if (kind !== 'region' && kind !== 'security-group') return false;
      const label = String(boundary.label || '').trim().slice(0, 80);
      if (!label) return false;
      const wraps = (Array.isArray(boundary.wraps) ? boundary.wraps : [])
        .map((item) => idMap.get(String(item)) || String(item))
        .filter((item, index, list) => ids.has(item) && list.indexOf(item) === index);
      if (!wraps.length) return false;
      return { kind, label, wraps, ...(Number.isFinite(Number(boundary.pad)) && Number(boundary.pad) >= 0 ? { pad: Number(boundary.pad) } : {}) };
    });
  } else {
    delete candidate.boundaries;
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
  const metaKeys = ['title', 'locale', 'translations', 'subtitle', 'output', 'animation', 'visual_preset', 'quality_profile', 'engineering_profile', 'repository', 'views', 'legend'];
  candidate.meta = Object.fromEntries(metaKeys.filter((key) => candidate.meta[key] !== undefined).map((key) => [key, candidate.meta[key]]));
  if (candidate.components.some((component) => component.sources?.length) && validRepository) {
    candidate.meta.repository = validRepository;
  } else if (candidate.meta.repository) {
    delete candidate.meta.repository;
  }
  candidate.schema_version = 1;
  candidate.diagram_type = 'architecture';
  return candidate;
}

/** Apply ArcVista-owned presentation fields after sanitizing. */
export function prepareCandidate(candidate, { project, repository, quality = 'showcase', title = null, subtitle = null } = {}) {
  const clean = sanitizeCandidate(candidate, project, repository);
  if (!clean) return null;
  const chosenQuality = quality === 'standard' || quality === 'showcase' ? quality : 'showcase';
  clean.meta = clean.meta || {};
  clean.meta.title = title || `${project?.name || 'project'} · 系统总体架构`;
  clean.meta.subtitle = subtitle !== null && subtitle !== undefined
    ? String(subtitle)
    : `${clean.components.length} 个组件 · ${clean.connections?.length || 0} 条关系`;
  clean.meta.quality_profile = chosenQuality;
  clean.meta.output = 'architecture.html';
  clean.meta.locale = clean.meta.locale || 'zh-CN';
  delete clean.meta.viewBox;
  return clean;
}

/** Normalize the drilldown node detail written beside a sub-architecture. */
export function sanitizeDetail(detail, project, repository) {
  const clean = detail && typeof detail === 'object' ? detail : {};
  const text = (value, limit = 500) => (typeof value === 'string' ? value.slice(0, limit) : '');
  const strings = (value, limit = 8) => (Array.isArray(value) ? value.filter((item) => typeof item === 'string').slice(0, limit).map((item) => item.slice(0, 500)) : []);
  const evidence = [];
  for (const item of Array.isArray(clean.evidence) ? clean.evidence.slice(0, 12) : []) {
    const rel = String(item?.path || '').replace(/\\/g, '/');
    if (!rel || !existsSync(path.join(project.path, rel))) continue;
    const line = Number(item.line) || null;
    const end = Number(item.end_line ?? item.endLine) || null;
    let href = null;
    if (repository?.url) {
      const base = repository.url.replace(/\.git$/i, '');
      href = `${base}/blob/${repository.revision || 'HEAD'}/${rel}${line ? `#L${line}${end ? `-${end}` : ''}` : ''}`;
    }
    evidence.push({ path: rel, line, endLine: end, label: text(item.label, 100), href });
  }
  return {
    summary: text(clean.summary, 600),
    responsibilities: strings(clean.responsibilities, 10),
    entrypoints: (Array.isArray(clean.entrypoints) ? clean.entrypoints : []).slice(0, 20).map((item) => ({
      method: text(item?.method, 12),
      path: text(item?.path, 240),
      auth: text(item?.auth, 40),
    })).filter((item) => item.path),
    data: (Array.isArray(clean.data) ? clean.data : []).slice(0, 12).map((item) => ({ name: text(item?.name, 120), tech: text(item?.tech, 120) })).filter((item) => item.name),
    dependencies: (Array.isArray(clean.dependencies) ? clean.dependencies : []).slice(0, 20).map((item) => ({
      name: text(item?.name, 120),
      direction: /upstream/i.test(String(item?.direction)) ? 'upstream' : 'downstream',
      label: text(item?.label, 160),
    })).filter((item) => item.name),
    risks: strings(clean.risks, 10),
    evidence,
    generatedAt: new Date().toISOString(),
  };
}

/** Freeze the credential-free origin and commit used for provenance links. */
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
