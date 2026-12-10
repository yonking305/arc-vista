/**
 * Read the Archify workflow artifact that belongs to a business.
 *
 * Same contract as the system portrait: the plugin never re-lays-out the
 * diagram. It opens the delivered `flow.html`, extracts and sanitizes the
 * authored SVG, and parses the diagram semantics back out of the `data-*`
 * attributes so the panel can render the native drawing with its own
 * interactions (pan, zoom, filters, selection).
 */
import { existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { readAttribute, stripLegend } from '../archify.js';

const cache = new Map();
// A broken artifact must never be parsed unbounded: a runaway SVG would block
// the host event loop and freeze the whole app.
const MAX_ARTIFACT_BYTES = 8 * 1024 * 1024;
const MAX_STYLE_BYTES = 2 * 1024 * 1024;
const MAX_NODES = 600;
const MAX_VIEWBOX = 20000;
const CACHE_LIMIT = 24;

/**
 * Keep the authored <style> block: Archify paints with its own CSS variables,
 * and dropping the stylesheet would lose every colour. Scripts, foreign
 * objects and inline handlers are removed.
 */
function extractWorkflowSvg(html) {
  const start = html.indexOf('<svg');
  const end = html.indexOf('</svg>', start);
  if (start < 0 || end < 0) return null;
  return html.slice(start, end + 6)
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-zA-Z]+\s*=\s*("[^"]*"|'[^']*')/g, '')
    .replace(/\s(href|xlink:href)\s*=\s*("\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi, '');
}

/** The artifact paints itself with its own stylesheet; keep every block that
 * targets the diagram so the native colours survive outside the HTML page. */
function collectStyles(html) {
  // Every block is needed: the theme-variable block defines the palette the
  // svg rules consume, and the diagram block defines the classes themselves.
  const styles = [];
  for (const match of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) styles.push(match[1]);
  return styles;
}

function readViewBox(svg) {
  const match = svg.match(/viewBox="([^"]+)"/);
  if (!match) return { width: 0, height: 0 };
  const [x, y, width, height] = match[1].trim().split(/[\s,]+/).map(Number);
  return { x, y, width, height };
}

function parseNodes(svg) {
  const nodes = new Map();
  for (const match of svg.matchAll(/<g\b([^>]*\bdata-node-id="[^"]*"[^>]*)>/g)) {
    const tag = match[0];
    const id = readAttribute(tag, 'data-node-id');
    if (!id || nodes.has(id)) continue;
    nodes.set(id, {
      id,
      kind: readAttribute(tag, 'data-node-kind') || '',
      label: readAttribute(tag, 'data-node-label') || id,
      sublabel: readAttribute(tag, 'data-node-sublabel') || '',
      tag: readAttribute(tag, 'data-node-tag') || '',
    });
  }
  return [...nodes.values()];
}

function parseEdges(svg) {
  const edges = new Map();
  const key = (id, from, to) => id || `${from}->${to}`;
  for (const match of svg.matchAll(/<path\b([^>]*\bdata-edge-from="[^"]*"[^>]*)>/g)) {
    const tag = match[0];
    const from = readAttribute(tag, 'data-edge-from');
    const to = readAttribute(tag, 'data-edge-to');
    if (!from || !to) continue;
    const id = readAttribute(tag, 'data-edge-id');
    edges.set(key(id, from, to), { id: key(id, from, to), from, to, label: '' });
  }
  for (const match of svg.matchAll(/<g\b([^>]*\bdata-edge-label="[^"]*"[^>]*)>/g)) {
    const tag = match[0];
    const from = readAttribute(tag, 'data-edge-from');
    const to = readAttribute(tag, 'data-edge-to');
    if (!from || !to) continue;
    const id = readAttribute(tag, 'data-edge-id');
    const label = readAttribute(tag, 'data-edge-label');
    const current = edges.get(key(id, from, to)) || { id: key(id, from, to), from, to, label: '' };
    current.label = label;
    edges.set(key(id, from, to), current);
  }
  return [...edges.values()];
}

function parseLegend(svg, nodes) {
  const counts = new Map();
  for (const node of nodes) counts.set(node.kind || 'external', (counts.get(node.kind || 'external') || 0) + 1);
  const legend = [];
  for (const match of svg.matchAll(/<g\b([^>]*\bdata-legend-kind="[^"]*"[^>]*)>/g)) {
    const tag = match[0];
    const kind = readAttribute(tag, 'data-legend-kind');
    if (!kind) continue;
    legend.push({ kind, label: readAttribute(tag, 'data-legend-label') || kind, count: counts.get(kind) || 0 });
  }
  for (const [kind, count] of counts) {
    if (!legend.some((item) => item.kind === kind)) legend.push({ kind, label: '', count });
  }
  return legend;
}

function artifactFile(project, business) {
  const relative = business?.flow?.artifact;
  if (!relative) return null;
  const root = path.resolve(project.path);
  const file = path.resolve(root, relative);
  if (file !== root && !file.startsWith(`${root}${path.sep}`)) return null;
  if (!existsSync(file)) return null;
  return file;
}

function stampOf(file) {
  try {
    const info = statSync(file);
    return `${info.mtimeMs}:${info.size}`;
  } catch {
    return null;
  }
}

function cachedRead(file) {
  const stamp = stampOf(file);
  if (!stamp) return null;
  const entry = cache.get(file);
  return entry && entry.stamp === stamp ? entry.value : null;
}

function remember(file, value) {
  const stamp = stampOf(file);
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
  if (stamp) cache.set(file, { stamp, value });
  return value;
}

/**
 * @returns {Promise<{available:boolean, svg?:string, nodes?:Array, edges?:Array,
 *   legend?:Array, title?:string, file?:string, generatedAt?:string, error?:string}>}
 */
export async function readProcessDiagram(project, business) {
  try {
    return await readDiagram(project, business);
  } catch (error) {
    return { available: false, error: String(error?.message || error) };
  }
}

async function readDiagram(project, business) {
  if (!business) return { available: false, error: 'business_missing' };
  const file = artifactFile(project, business);
  if (!file) return { available: false, error: 'artifact_missing' };
  try {
    const size = statSync(file).size;
    if (!Number.isFinite(size) || size > MAX_ARTIFACT_BYTES) {
      return { available: false, error: 'artifact_too_large', size };
    }
  } catch {
    return { available: false, error: 'artifact_missing' };
  }

  const hit = cachedRead(file);
  if (hit) return hit;

  let html;
  try {
    html = await readFile(file, 'utf8');
  } catch (error) {
    return { available: false, error: String(error?.message || error) };
  }
  const raw = extractWorkflowSvg(html);
  if (!raw) return { available: false, error: 'svg_missing' };
  // Keep the full viewBox: workflow artifacts sometimes draw edge labels and
  // arrowheads below the legend's top edge, and shrinking would clip them.
  const svg = stripLegend(raw, { shrink: false });
  const box = readViewBox(svg);
  const styles = collectStyles(html);
  if (!(box.width > 0) || !(box.height > 0) || box.width > MAX_VIEWBOX || box.height > MAX_VIEWBOX) {
    return { available: false, error: 'artifact_invalid_viewbox', width: box.width, height: box.height };
  }
  const styleBytes = styles.reduce((total, css) => total + css.length, 0);
  if (styleBytes > MAX_STYLE_BYTES) {
    return { available: false, error: 'artifact_too_large', styleBytes };
  }
  const nodes = parseNodes(svg);
  if (nodes.length > MAX_NODES) {
    return { available: false, error: 'artifact_too_many_nodes', nodes: nodes.length };
  }
  const edges = parseEdges(svg);
  const legend = parseLegend(svg, nodes);
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const diagram = remember(file, {
    available: true,
    file,
    relative: business.flow?.artifact || '',
    title: business.name || (titleMatch ? titleMatch[1].trim() : ''),
    width: box.width,
    height: box.height,
    generatedAt: statSync(file).mtime.toISOString(),
    revision: business.flow?.revision ?? null,
    svg,
    styles,
    nodes,
    edges,
    legend,
  });
  return diagram;
}

export function clearProcessDiagramCache() {
  cache.clear();
}
