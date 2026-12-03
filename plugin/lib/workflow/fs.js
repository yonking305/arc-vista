import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

export const MAX_FILE_BYTES = 512 * 1024;

const realRootCache = new Map();

export function toPosix(value) {
  return String(value || '').split(path.sep).join('/');
}

/**
 * Normalize a change directory into the path it has while active, so a
 * timestamp-less change keeps one stable key after it moves into an archive.
 * `.../changes/archive/YYYY-MM-DD-name` (OpenSpec/Classic/generic) and
 * `.../archive/YYYY-MM-DD-name` (Native) both collapse to `.../changes/name`.
 * Distinct roots keep distinct prefixes, so same-name changes stay distinct.
 */
export function canonicalSourcePath(sourcePath) {
  const normalized = String(sourcePath || '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/\/+$/, '');
  if (!normalized) return '';
  return normalized
    .replace(/\/changes\/archive\/(?:\d{4}-\d{2}-\d{2}-)?([^/]+)$/, '/changes/$1')
    .replace(/\/archive\/(?:\d{4}-\d{2}-\d{2}-)?([^/]+)$/, '/changes/$1');
}

export async function realRootOf(root) {
  const key = path.resolve(root);
  if (!realRootCache.has(key)) realRootCache.set(key, realpath(key).catch(() => key));
  return realRootCache.get(key);
}

export function isInside(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

async function inspectPath(root, target) {
  const absolute = path.resolve(target);
  if (!isInside(path.resolve(root), absolute)) return { absolute, exists: false, problem: 'outside' };
  let real;
  try {
    real = await realpath(absolute);
  } catch (error) {
    const missing = error?.code === 'ENOENT' || error?.code === 'ENOTDIR';
    return { absolute, exists: false, problem: missing ? 'missing' : 'unreadable' };
  }
  const realRoot = await realRootOf(root);
  if (!isInside(realRoot, real)) return { absolute, real, exists: true, problem: 'outside' };
  try {
    return { absolute, real, info: await stat(real), exists: true, problem: null };
  } catch (error) {
    const missing = error?.code === 'ENOENT';
    return { absolute, real, exists: false, problem: missing ? 'missing' : 'unreadable' };
  }
}

export async function statTarget(root, target) {
  const inspected = await inspectPath(root, target);
  const info = inspected.info;
  const problem = inspected.problem;
  const isFile = Boolean(info?.isFile()) && !problem;
  return {
    absolute: inspected.absolute,
    real: inspected.real ?? null,
    exists: inspected.exists,
    problem,
    isFile,
    isDirectory: Boolean(info?.isDirectory()) && !problem,
    size: isFile ? info.size : null,
    // Keep directory mtime too: change/artifact freshness uses the owning
    // directory when every document keeps an older mtime.
    updatedAt: info && !problem ? info.mtime.toISOString() : null,
  };
}

export async function readTextFile(root, target, { maxBytes = MAX_FILE_BYTES } = {}) {
  const inspected = await inspectPath(root, target);
  if (inspected.problem === 'missing') return { text: null, exists: false, problem: 'missing', size: null, updatedAt: null };
  if (inspected.problem) return { text: null, exists: inspected.exists, problem: inspected.problem, size: null, updatedAt: null };
  const info = inspected.info;
  if (!info.isFile()) return { text: null, exists: true, problem: 'not-file', size: null, updatedAt: null };
  if (info.size > maxBytes) return { text: null, exists: true, problem: 'oversize', size: info.size, updatedAt: info.mtime.toISOString() };
  try {
    return {
      text: await readFile(inspected.real, 'utf8'),
      exists: true,
      problem: null,
      size: info.size,
      updatedAt: info.mtime.toISOString(),
    };
  } catch {
    return { text: null, exists: true, problem: 'unreadable', size: null, updatedAt: null };
  }
}

export async function readDirectory(root, target) {
  const inspected = await inspectPath(root, target);
  if (inspected.problem === 'missing') return { exists: false, problem: 'missing', directories: [], files: [] };
  if (inspected.problem) return { exists: inspected.exists, problem: inspected.problem, directories: [], files: [] };
  if (!inspected.info.isDirectory()) return { exists: true, problem: 'not-directory', directories: [], files: [] };
  try {
    const entries = await readdir(inspected.real, { withFileTypes: true });
    return {
      exists: true,
      problem: null,
      directories: entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort(),
      files: entries.filter((entry) => entry.isFile()).map((entry) => entry.name).sort(),
    };
  } catch {
    return { exists: true, problem: 'unreadable', directories: [], files: [] };
  }
}

export function readProblemMessage(problem, label) {
  switch (problem) {
    case 'missing': return `${label} is missing`;
    case 'oversize': return `${label} exceeds 512KB`;
    case 'outside': return `${label} is outside the project root`;
    case 'unreadable': return `${label} cannot be read`;
    case 'not-file': return `${label} is not a file`;
    case 'not-directory': return `${label} is not a directory`;
    default: return null;
  }
}

export function cleanMarkdown(text) {
  return String(text || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_~`>]/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function truncate(value, limit) {
  const text = String(value || '').trim();
  return text ? text.slice(0, limit) : null;
}

export function paragraphAfterHeading(text, names) {
  const lines = String(text || '').split(/\r?\n/);
  const pattern = new RegExp(`^#{1,4}\\s*(?:${names.join('|')})\\s*:?\\s*$`, 'i');
  for (let index = 0; index < lines.length; index += 1) {
    if (!pattern.test(lines[index].trim())) continue;
    const paragraph = [];
    for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
      const line = lines[cursor].trim();
      if (/^#{1,6}\s/.test(line)) break;
      if (line === '') {
        if (paragraph.length) break;
        continue;
      }
      if (line.startsWith('|') || /^[-*+]\s/.test(line) || /^\d+\.\s/.test(line) || /^-{3,}$/.test(line)) continue;
      paragraph.push(line);
    }
    if (paragraph.length) return cleanMarkdown(paragraph.join(' '));
  }
  return null;
}

export function firstParagraph(text) {
  const lines = String(text || '').replace(/^---[\s\S]*?\n---\s*\n/, '').split(/\r?\n/);
  const paragraph = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (line === '') {
      if (paragraph.length) break;
      continue;
    }
    if (/^#{1,6}\s/.test(line) || line.startsWith('|') || /^-{3,}$/.test(line) || line.startsWith('```')) {
      if (paragraph.length) break;
      continue;
    }
    if (/^[-*+]\s/.test(line) || /^\d+\.\s/.test(line)) {
      if (paragraph.length) break;
      continue;
    }
    paragraph.push(line);
  }
  return paragraph.length ? cleanMarkdown(paragraph.join(' ')) : null;
}

export function requirementTitle(text) {
  const match = /^#{1,6}\s+Requirement\s*:\s*(.+)$/im.exec(String(text || ''));
  return match ? cleanMarkdown(match[1]) : null;
}

export function headingTitle(text) {
  const match = /^#\s+(.+)$/m.exec(String(text || ''));
  return match ? cleanMarkdown(match[1]) : null;
}

export function frontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(String(text || ''));
  if (!match) return {};
  const result = {};
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([A-Za-z0-9_.-]+)\s*:\s*(.+)$/.exec(line.trim());
    if (pair) result[pair[1]] = pair[2].replace(/\s+#.*$/, '').trim().replace(/^['"]|['"]$/g, '');
  }
  return result;
}

export function operationOf(text) {
  return frontmatter(text).operation || null;
}

export function toIso(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function latestIso(values) {
  let best = null;
  let bestTime = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    const iso = toIso(value);
    if (!iso) continue;
    const time = Date.parse(iso);
    if (time > bestTime) {
      bestTime = time;
      best = iso;
    }
  }
  return best;
}
