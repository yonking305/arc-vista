import { createHash } from 'node:crypto';
import { canonicalSourcePath } from './fs.js';

/**
 * Stable across active → archive even without a `createdAt`: the canonical
 * source path collapses archive date prefixes while keeping distinct roots
 * (and therefore same-name changes in different roots) distinct.
 */
export function stableChangeKey({ workflow, name, createdAt, sourcePath }) {
  const fallback = `no-created-at:${canonicalSourcePath(sourcePath) || name}`;
  const seed = `${workflow}:${name}:${createdAt || fallback}`;
  return `wf_${createHash('sha256').update(seed).digest('hex').slice(0, 24)}`;
}

export function requirementIdFor(projectId, key) {
  return `WF-${createHash('sha256').update(`${projectId}:${key}`).digest('hex').slice(0, 29)}`;
}
