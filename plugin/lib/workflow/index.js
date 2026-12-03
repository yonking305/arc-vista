import { readNativeChangeDetail, scanNative } from './adapters/native.js';
import { buildWorkflowMetrics } from './metrics.js';

const ADAPTERS = [
  { workflow: 'native', scan: scanNative },
];

const STANDARD_PHASES = ['shape', 'open', 'design', 'build', 'verify', 'archive', 'unknown'];

function recency(change) {
  const time = Date.parse(change.updatedAt || '');
  return Number.isNaN(time) ? null : time;
}

function preferChange(current, candidate) {
  const currentActive = current.status === 'active';
  const candidateActive = candidate.status === 'active';
  if (currentActive !== candidateActive) return currentActive ? current : candidate;
  const currentTime = recency(current) ?? Number.NEGATIVE_INFINITY;
  const candidateTime = recency(candidate) ?? Number.NEGATIVE_INFINITY;
  return candidateTime > currentTime ? candidate : current;
}

function compareChanges(left, right) {
  const rank = (change) => (change.status === 'active' ? 0 : 1);
  if (rank(left) !== rank(right)) return rank(left) - rank(right);
  const leftTime = recency(left);
  const rightTime = recency(right);
  if (leftTime !== rightTime) {
    if (leftTime == null) return 1;
    if (rightTime == null) return -1;
    return rightTime - leftTime;
  }
  return String(left.name).localeCompare(String(right.name));
}

function assignUniqueIds(changes) {
  const seen = new Map();
  for (const change of changes) {
    const base = change.id || `${change.workflow}:${change.name}`;
    const count = seen.get(base) || 0;
    seen.set(base, count + 1);
    change.id = count > 0 ? `${base}:${String(change.key || '').slice(0, 6)}` : base;
  }
}

export async function scanWorkflows(root, { now = new Date(), projectId = null } = {}) {
  const at = now instanceof Date ? now : new Date(now);
  const sources = [];
  const warnings = [];
  const merged = new Map();

  for (const adapter of ADAPTERS) {
    try {
      const result = await adapter.scan(root, { now: at, projectId });
      sources.push({ workflow: adapter.workflow, root: result.root, detected: Boolean(result.detected) });
      warnings.push(...(result.warnings || []));
      for (const change of result.changes || []) {
        const dedupeKey = `${change.workflow}:${change.name}`;
        const existing = merged.get(dedupeKey);
        merged.set(dedupeKey, existing ? preferChange(existing, change) : change);
        for (const warning of change.warnings || []) warnings.push(warning);
      }
    } catch (error) {
      sources.push({ workflow: adapter.workflow, root: null, detected: false });
      warnings.push(`${adapter.workflow} scan failed: ${error.message}`);
    }
  }

  const changes = [...merged.values()].sort(compareChanges);
  assignUniqueIds(changes);

  const phases = {};
  for (const phase of STANDARD_PHASES) phases[phase] = 0;
  for (const change of changes) phases[change.phase] = (phases[change.phase] || 0) + 1;

  const counts = {
    total: changes.length,
    active: changes.filter((change) => change.status === 'active').length,
    archived: changes.filter((change) => change.status === 'archived').length,
  };

  return {
    version: 1,
    detected: changes.length > 0 || sources.some((source) => source.detected),
    sources,
    changes,
    counts,
    phases,
    metrics: buildWorkflowMetrics(changes, at),
    generatedAt: at.toISOString(),
    warnings,
  };
}

export async function readWorkflowChange(root, changeId, { now = new Date(), projectId = null } = {}) {
  if (!changeId) return null;
  const catalog = await scanWorkflows(root, { now, projectId });
  const change = catalog.changes.find((item) => item.id === changeId || item.key === changeId || item.name === changeId);
  if (!change) return null;
  const base = {
    change,
    acceptance: [],
    blockers: [],
    children: [],
    artifacts: change.artifacts,
    specs: change.specs,
    verification: change.verification,
    warnings: [...(change.warnings || [])],
  };
  if (change.workflow !== 'native') return base;
  const detail = await readNativeChangeDetail(root, change);
  return {
    ...base,
    ...detail,
    warnings: [...base.warnings, ...(detail.warnings || [])],
  };
}

export { buildWorkflowMetrics } from './metrics.js';
export { parseNativeState } from './state.js';
export { requirementIdFor, stableChangeKey } from './ids.js';
