import { createHash } from 'node:crypto';

export function stableChangeKey({ workflow, name, createdAt }) {
  const seed = `${workflow}:${name}:${createdAt || 'no-created-at'}`;
  return `wf_${createHash('sha256').update(seed).digest('hex').slice(0, 24)}`;
}

export function requirementIdFor(projectId, key) {
  return `WF-${createHash('sha256').update(`${projectId}:${key}`).digest('hex').slice(0, 29)}`;
}
