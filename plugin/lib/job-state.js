/** In-process registry of long-running Archify jobs, used to detect interrupted work. */
const active = new Map();

export function jobKey(kind, projectId, version, nodeId = '') {
  return [kind, projectId, String(version || ''), String(nodeId || '')].join('::');
}

export function markJobActive(key, value = null) {
  active.set(key, value || { startedAt: Date.now() });
}

export function markJobDone(key) {
  active.delete(key);
}

export function isJobActive(key) {
  return active.has(key);
}
