import { open } from 'node:fs/promises';
import path from 'node:path';
import { readDirectory, readProblemMessage, readTextFile, statTarget } from './fs.js';
import { readWorkflowChange } from './index.js';

// The detail endpoint previews documents only. Any artifact outside this list
// (including comet-state.yaml and run checkpoints) is returned as metadata.
export const DETAIL_MAX_BYTES = 256 * 1024;

const SPEC_DOC = /^specs\/([^/]+)\/spec\.md$/;
const DELTA_DOC = /^specs\/([^/]+)\/delta\.yaml$/;

function changeRelative(sourcePath, target) {
  const source = String(sourcePath || '').replace(/\\/g, '/').replace(/\/+$/, '');
  const file = String(target || '').replace(/\\/g, '/').replace(/^\.\//, '');
  if (!source || !file.startsWith(`${source}/`)) return null;
  const relative = file.slice(source.length + 1);
  if (!relative || relative.startsWith('../') || relative.includes('/../')) return null;
  return relative;
}

function artifactKind(relative) {
  if (relative === 'brief.md' || relative === 'verification.md' || relative === 'spec.md') return 'markdown';
  if (SPEC_DOC.test(relative)) return 'markdown';
  if (DELTA_DOC.test(relative)) return 'yaml';
  return null;
}

function absoluteOf(projectRoot, relative) {
  return path.isAbsolute(relative) ? relative : path.join(projectRoot, ...String(relative).split('/'));
}

async function readLimited(projectRoot, relative, limit) {
  const absolute = absoluteOf(projectRoot, relative);
  const target = await statTarget(projectRoot, absolute);
  if (target.problem) {
    return { content: null, truncated: false, exists: false, problem: target.problem, size: target.size, updatedAt: target.updatedAt };
  }
  if (!target.isFile) {
    return { content: null, truncated: false, exists: true, problem: 'not-file', size: null, updatedAt: target.updatedAt };
  }
  if (target.size <= limit) {
    const read = await readTextFile(projectRoot, absolute, { maxBytes: limit });
    return {
      content: read.text,
      truncated: false,
      exists: read.exists,
      problem: read.problem,
      size: read.size,
      updatedAt: read.updatedAt,
    };
  }
  let handle;
  try {
    handle = await open(target.real, 'r');
    // Read a few extra bytes so a cut in the middle of a multi-byte UTF-8
    // character can be detected and dropped instead of showing a replacement.
    const length = limit + 4;
    const buffer = Buffer.alloc(length);
    let offset = 0;
    while (offset < length) {
      const { bytesRead } = await handle.read(buffer, offset, length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    const content = buffer.subarray(0, Math.min(offset, limit)).toString('utf8').replace(/\uFFFD+$/, '');
    return { content, truncated: true, exists: true, problem: null, size: target.size, updatedAt: target.updatedAt };
  } catch {
    return { content: null, truncated: false, exists: true, problem: 'unreadable', size: target.size, updatedAt: target.updatedAt };
  } finally {
    await handle?.close().catch(() => {});
  }
}

function warnRead(warnings, read, label) {
  if (!read.problem || read.problem === 'missing') return;
  const message = readProblemMessage(read.problem, label);
  if (message) warnings.push(message);
}

function scrubValues(value, depth = 0) {
  if (depth > 20 || value == null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => scrubValues(item, depth + 1));
  const result = {};
  for (const [key, inner] of Object.entries(value)) {
    if (key === 'run_checkpoint') continue;
    result[key] = scrubValues(inner, depth + 1);
  }
  return result;
}

async function buildSpecs(projectRoot, sourcePath, catalogSpecs, limit, warnings) {
  const capabilities = new Map();
  for (const spec of catalogSpecs || []) {
    if (!spec?.capability) continue;
    capabilities.set(spec.capability, { ...spec });
  }
  if (sourcePath) {
    const specsRoot = `${sourcePath}/specs`;
    const listing = await readDirectory(projectRoot, absoluteOf(projectRoot, specsRoot));
    if (listing.problem && listing.problem !== 'missing') {
      const message = readProblemMessage(listing.problem, specsRoot);
      if (message) warnings.push(message);
    }
    for (const capability of listing.directories) {
      if (capabilities.has(capability)) continue;
      capabilities.set(capability, {
        capability,
        operation: null,
        title: capability,
        path: `${specsRoot}/${capability}/spec.md`,
      });
    }
  }
  const specs = [];
  for (const spec of [...capabilities.values()].sort((left, right) => left.capability.localeCompare(right.capability))) {
    const relative = changeRelative(sourcePath, spec.path);
    const kind = relative ? artifactKind(relative) : null;
    let content = null;
    let truncated = false;
    if (kind === 'markdown') {
      const read = await readLimited(projectRoot, spec.path, limit);
      warnRead(warnings, read, spec.path);
      content = read.content;
      truncated = Boolean(read.truncated);
    }
    let delta = null;
    if (sourcePath && /^[^/]+$/.test(spec.capability)) {
      const deltaPath = `${sourcePath}/specs/${spec.capability}/delta.yaml`;
      const read = await readLimited(projectRoot, deltaPath, limit);
      warnRead(warnings, read, deltaPath);
      if (read.exists && read.content != null) {
        delta = { path: deltaPath, content: read.content, truncated: Boolean(read.truncated) };
      }
    }
    specs.push({ ...spec, content, truncated, delta });
  }
  return specs;
}

/**
 * Read one workflow change plus previewable document contents. Paths come from
 * the catalog and are resolved with containment checks; only brief, spec,
 * delta.yaml and verification markdown are read. comet-state.yaml stays
 * metadata-only and nested `run_checkpoint` values are removed.
 */
export async function readWorkflowDetail(root, changeId, { now = new Date(), projectId = null, maxBytes = DETAIL_MAX_BYTES } = {}) {
  const projectRoot = path.resolve(root);
  const detail = await readWorkflowChange(projectRoot, changeId, { now, projectId });
  if (!detail) return null;

  const change = detail.change || {};
  const sourcePath = change.sourcePath || '';
  const warnings = [...(detail.warnings || [])];
  const artifacts = [];
  for (const artifact of detail.artifacts || []) {
    const relative = changeRelative(sourcePath, artifact.path);
    const kind = relative ? artifactKind(relative) : null;
    const entry = { ...artifact, content: null, truncated: false };
    const blocked = !kind || artifact.key === 'state' || artifact.previewable === false;
    if (!blocked) {
      const read = await readLimited(projectRoot, artifact.path, maxBytes);
      warnRead(warnings, read, artifact.path);
      entry.content = read.content;
      entry.truncated = Boolean(read.truncated);
    }
    artifacts.push(entry);
  }

  const specs = await buildSpecs(projectRoot, sourcePath, detail.specs, maxBytes, warnings);
  const verificationMarkdown = artifacts.find((item) => item.key === 'verification')?.content ?? null;
  const verification = detail.verification || verificationMarkdown != null
    ? { ...(detail.verification || {}), markdown: verificationMarkdown }
    : null;

  return {
    change,
    acceptance: detail.acceptance || [],
    blockers: detail.blockers || [],
    children: detail.children || [],
    artifacts,
    specs,
    verification,
    values: scrubValues(detail.values),
    warnings,
  };
}
