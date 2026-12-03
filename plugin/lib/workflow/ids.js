import { createHash } from 'node:crypto';

function canonicalSource(sourcePath) {
  return String(sourcePath || '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/\/+$/, '');
}

/**
 * Stable across active → archive while `createdAt` exists. Without a timestamp
 * the canonical source path distinguishes same-name changes in different roots
 * (an archived move may change the key only in that timestamp-less case).
 */
export function stableChangeKey({ workflow, name, createdAt, sourcePath }) {
  const fallback = `no-created-at:${canonicalSource(sourcePath) || name}`;
  const seed = `${workflow}:${name}:${createdAt || fallback}`;
  return `wf_${createHash('sha256').update(seed).digest('hex').slice(0, 24)}`;
}

export function requirementIdFor(projectId, key) {
  return `WF-${createHash('sha256').update(`${projectId}:${key}`).digest('hex').slice(0, 29)}`;
}
