/**
 * Deterministic fact packs handed to the model.
 *
 * The host always collects facts itself; the model may interpret them but can
 * never invent modules, endpoints or files that are not listed here.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { walkProject } from '../walk.js';

const SOURCE_EXT = new Set(['.java', '.kt', '.js', '.jsx', '.ts', '.tsx', '.vue', '.py', '.go', '.rs', '.cs', '.php', '.rb']);
const MAX_FILES = 80;
const MAX_ENDPOINTS = 60;
const MAX_SNIPPETS = 3;
const MAX_SNIPPET_BYTES = 6000;
const ENTRY_PATTERN = /(controller|resource|handler|service|domain|usecase|usecases|application|api)\.(java|kt|ts|js|tsx|jsx|go|py|cs|php|rs)$/i;

function cap(value, limit, slice = 200) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, limit).map((item) => (typeof item === 'string' ? item.slice(0, slice) : item));
}

function moduleRows(scan) {
  return (scan?.modules || []).slice(0, 40).map((module) => ({
    name: module.name,
    type: module.type || module.unit || '',
    path: module.desc || module.path || '',
    files: module.files ?? null,
  }));
}

function endpointRows(scan, { servicePrefixes = null, limit = MAX_ENDPOINTS } = {}) {
  const rows = (scan?.endpoints || []).filter((endpoint) => {
    if (!servicePrefixes) return true;
    const service = String(endpoint.service || '');
    return servicePrefixes.some((prefix) => service.includes(prefix) || String(endpoint.path || '').includes(prefix));
  });
  return rows.slice(0, limit).map((endpoint) => ({
    method: String(endpoint.method || '').toUpperCase(),
    path: String(endpoint.path || '').slice(0, 160),
    service: String(endpoint.service || '').slice(0, 80),
  }));
}

function projectRow(project, scan) {
  return {
    name: project?.name || scan?.name || 'project',
    kind: scan?.kind || project?.kind || '',
    stack: Array.isArray(project?.stack) && project.stack.length ? project.stack : cap(scan?.frameworks, 6),
    summary: String(scan?.summary || '').slice(0, 320),
    readme: String(scan?.readme || '').slice(0, 240),
  };
}

/** Facts for identifying candidate business domains. */
export function identifyFacts({ project, snapshot }) {
  const scan = snapshot?.payload || {};
  return {
    project: projectRow(project, scan),
    units: (scan.units || []).slice(0, 20).map((unit) => ({
      name: unit.name,
      type: unit.type,
      path: unit.path,
      tech: unit.tech,
    })),
    modules: moduleRows(scan),
    endpoints: endpointRows(scan),
    risks: cap((scan.risks || []).map((risk) => risk.title), 8, 120),
  };
}

function underDomain(rel, prefixes) {
  if (!prefixes.length) return true;
  return prefixes.some((prefix) => rel === prefix || rel.startsWith(`${prefix}/`));
}

function pickFiles(files, business) {
  const prefixes = Array.isArray(business?.domainPaths) ? business.domainPaths : [];
  const scoped = files.filter((file) => underDomain(file.rel, prefixes));
  const pool = scoped.length ? scoped : files;
  const sources = pool.filter((file) => SOURCE_EXT.has(file.ext));
  const ranked = sources
    .map((file) => ({ file, score: ENTRY_PATTERN.test(file.name) ? 2 : 1 }))
    .sort((a, b) => b.score - a.score || a.file.rel.localeCompare(b.file.rel))
    .map((entry) => entry.file);
  return {
    scoped: scoped.length > 0 || prefixes.length === 0,
    files: ranked.slice(0, MAX_FILES),
  };
}

async function readSnippets(root, files) {
  const out = [];
  for (const file of files) {
    try {
      const raw = await readFile(path.join(root, ...file.rel.split('/')), 'utf8');
      out.push({ path: file.rel, text: raw.slice(0, MAX_SNIPPET_BYTES) });
    } catch {
      // A file that disappeared between walk and read is simply skipped.
    }
    if (out.length >= MAX_SNIPPETS) break;
  }
  return out;
}

/**
 * Facts for generating one business flow. `contextMode: 'sources'` adds a few
 * real source excerpts; the default only sends the structural fact pack.
 */
export async function flowFacts({ project, snapshot, business, contextMode = 'facts' }) {
  const scan = snapshot?.payload || {};
  const prefixes = Array.isArray(business?.domainPaths) ? business.domainPaths : [];
  const walk = await walkProject(path.resolve(project.path), { maxFiles: 8000, maxDepth: 10 });
  const picked = pickFiles(walk.files, business);
  const snippets = contextMode === 'sources' ? await readSnippets(project.path, picked.files) : [];
  const servicePrefixes = prefixes.length
    ? prefixes.map((prefix) => prefix.split('/').filter(Boolean).pop() || prefix)
    : null;
  return {
    business: {
      name: business?.name || '',
      summary: business?.summary || '',
      domainPaths: prefixes,
      evidence: (business?.evidence || []).slice(0, 4),
    },
    project: projectRow(project, scan),
    modules: moduleRows(scan),
    endpoints: endpointRows(scan, { servicePrefixes, limit: servicePrefixes ? 40 : 24 }),
    files: picked.files.map((file) => ({ path: file.rel, ext: file.ext, bytes: file.bytes })),
    filesScoped: picked.scoped,
    sourcesNote: picked.scoped ? null : '关键领域目录没有匹配到文件，已回退到整个项目的源码清单。',
    snippets,
  };
}
