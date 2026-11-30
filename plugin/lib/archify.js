/**
 * Read an Archify architecture artifact from a project's `.archify/` folder.
 *
 * ArcVista does not frame the generated HTML. It extracts the authored SVG and
 * the authored semantics (components, relationships, source evidence, notes)
 * so the client can render them with its own template and visual language.
 */
import { existsSync } from 'node:fs';
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

const ARTIFACT_PREFIX = 'architecture-';
const cache = new Map();

const ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
};

function decodeEntities(value) {
  return String(value || '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, code) => {
    if (code[0] === '#') {
      const hex = code[1] === 'x' || code[1] === 'X';
      const point = Number.parseInt(hex ? code.slice(2) : code.slice(1), hex ? 16 : 10);
      return Number.isFinite(point) && point >= 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match;
    }
    return ENTITIES[code] ?? match;
  });
}

function plainText(html) {
  return decodeEntities(String(html || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function readAttribute(tag, name) {
  const match = tag.match(new RegExp(`\\b${name}="([^"]*)"`));
  return match ? decodeEntities(match[1]) : '';
}

function stripLegend(svg) {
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
  if (box) {
    const [x, y, width, height] = box[1].trim().split(/[\s,]+/).map(Number);
    if (Number.isFinite(top) && top > height * 0.6 && top > 20) {
      const nextHeight = Math.round((top - 12) * 10) / 10;
      out = out.replace(box[0], `viewBox="${x} ${y} ${width} ${nextHeight}"`);
    }
  }
  return out;
}

function sanitizeSvg(svg) {
  return String(svg)
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-zA-Z]+\s*=\s*("[^"]*"|'[^']*')/g, '')
    .replace(/\s(href|xlink:href)\s*=\s*("\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi, '');
}

function extractSvg(html) {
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
  const nodes = [];
  for (const [id, raw] of svgNodeMeta(svg)) {
    nodes.push(normalizeNode({ id, ...raw }, evidence));
  }
  return nodes;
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

async function listArtifacts(projectPath) {
  const root = path.join(projectPath, '.archify');
  if (!existsSync(root)) return { root, items: [] };
  let entries = [];
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return { root, items: [] };
  }
  const items = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith(ARTIFACT_PREFIX)) continue;
    const dir = path.join(root, entry.name);
    let files = [];
    try {
      files = await readdir(dir);
    } catch {
      continue;
    }
    const htmlFiles = files.filter((file) => file.endsWith('.html'));
    if (!htmlFiles.length) continue;
    let delivery = null;
    const deliveryFile = files.find((file) => file.endsWith('.delivery.json'));
    if (deliveryFile) {
      try {
        delivery = JSON.parse(await readFile(path.join(dir, deliveryFile), 'utf8'));
      } catch {
        delivery = null;
      }
    }
    const preferred = delivery?.output ? path.basename(String(delivery.output)) : '';
    const html = htmlFiles.includes(preferred) ? preferred : (htmlFiles.find((file) => !file.includes('visual-check')) || htmlFiles[0]);
    const htmlPath = path.join(dir, html);
    let stamp = 0;
    try {
      stamp = (await stat(htmlPath)).mtimeMs;
    } catch {
      stamp = 0;
    }
    items.push({ directory: entry.name, dir, html, htmlPath, delivery, stamp });
  }
  items.sort((a, b) => (b.stamp - a.stamp) || b.directory.localeCompare(a.directory));
  return { root, items };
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
  const repository = candidate?.meta?.repository || evidence?.repository || null;
  return {
    available: true,
    path: artifact.htmlPath,
    directory: artifact.directory,
    html: artifact.html,
    generatedAt: new Date(artifact.stamp || Date.now()).toISOString(),
    quality: candidate?.meta?.quality_profile || '',
    title,
    subtitle: `${nodes.length} 个组件 · ${connections.length} 条关系`,
    repository,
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
    artifacts: [],
  };
}

export async function readArchifyArtifact(project, options = {}) {
  if (!project?.path) return { available: false, reason: 'project_missing', artifacts: [] };
  const { items } = await listArtifacts(project.path);
  if (!items.length) return { available: false, reason: 'no_architecture_artifact', artifacts: [] };
  const wanted = options.dir ? items.find((item) => item.directory === options.dir) : items[0];
  const artifact = wanted || items[0];
  const key = `${artifact.htmlPath}:${artifact.stamp}`;
  const cached = cache.get(key);
  if (cached) {
    return { ...cached, artifacts: items.map((item) => ({ directory: item.directory, html: item.html })) };
  }
  let html = '';
  try {
    html = await readFile(artifact.htmlPath, 'utf8');
  } catch {
    return { available: false, reason: 'artifact_unreadable', artifacts: [] };
  }
  let candidate = null;
  try {
    candidate = JSON.parse(await readFile(path.join(artifact.dir, 'candidate.json'), 'utf8'));
  } catch {
    candidate = null;
  }
  const evidence = extractEvidence(html);
  const result = buildResult({ artifact, html, candidate, evidence });
  if (!result) return { available: false, reason: 'svg_missing', artifacts: [] };
  cache.set(key, result);
  if (cache.size > 8) {
    const oldest = cache.keys().next().value;
    cache.delete(oldest);
  }
  return { ...result, artifacts: items.map((item) => ({ directory: item.directory, html: item.html })) };
}
