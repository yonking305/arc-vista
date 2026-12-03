import { readNativeChangeDetail, scanNative } from './adapters/native.js';
import { scanClassic } from './adapters/classic.js';
import { scanOpenSpec } from './adapters/openspec.js';
import { scanGeneric } from './adapters/generic.js';
import { readDocumentChangeDetail } from './document.js';
import { buildWorkflowMetrics } from './metrics.js';

// Lower priority wins when several adapters claim the same change directory.
export const ADAPTER_PRIORITY = { native: 0, classic: 1, openspec: 2, custom: 3 };

const ADAPTERS = [
  { workflow: 'native', priority: ADAPTER_PRIORITY.native, scan: scanNative },
  { workflow: 'classic', priority: ADAPTER_PRIORITY.classic, scan: scanClassic },
  { workflow: 'openspec', priority: ADAPTER_PRIORITY.openspec, scan: scanOpenSpec },
  { workflow: 'custom', priority: ADAPTER_PRIORITY.custom, scan: scanGeneric },
];

const DETAIL_READERS = {
  native: readNativeChangeDetail,
  classic: readDocumentChangeDetail,
  openspec: readDocumentChangeDetail,
  custom: readDocumentChangeDetail,
};

const STANDARD_PHASES = ['shape', 'open', 'design', 'build', 'verify', 'archive', 'unknown'];

function recency(change) {
  const time = Date.parse(change.updatedAt || '');
  return Number.isNaN(time) ? null : time;
}

function canonicalSource(change) {
  const source = String(change.sourcePath || '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/\/+$/, '');
  return source ? `source:${source}` : `name:${change.workflow}:${change.name}`;
}

/**
 * Dedupe rule: a non-archived change beats an archived one, then the lower
 * numeric adapter priority wins (native > classic > openspec > custom), then
 * the most recently updated change wins. `invalid` is not archived: keeping it
 * preserves the higher-priority adapter's read warnings instead of letting a
 * lower-priority generic read mask them.
 */
function preferChange(current, candidate) {
  const archivedRank = (entry) => (entry.change.status === 'archived' ? 1 : 0);
  if (archivedRank(current) !== archivedRank(candidate)) {
    return archivedRank(current) < archivedRank(candidate) ? current : candidate;
  }
  if (current.priority !== candidate.priority) return current.priority < candidate.priority ? current : candidate;
  const currentTime = recency(current.change) ?? Number.NEGATIVE_INFINITY;
  const candidateTime = recency(candidate.change) ?? Number.NEGATIVE_INFINITY;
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
        const dedupeKey = canonicalSource(change);
        const candidate = { change, priority: adapter.priority };
        const existing = merged.get(dedupeKey);
        merged.set(dedupeKey, existing ? preferChange(existing, candidate) : candidate);
      }
    } catch (error) {
      sources.push({ workflow: adapter.workflow, root: null, detected: false });
      warnings.push(`${adapter.workflow} scan failed: ${error.message}`);
    }
  }

  const changes = [...merged.values()].map((entry) => entry.change).sort(compareChanges);
  for (const change of changes) warnings.push(...(change.warnings || []));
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
    detected: changes.length > 0,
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
    history: change.history || [],
    warnings: [...(change.warnings || [])],
  };
  const reader = DETAIL_READERS[change.workflow];
  if (!reader) return base;
  const detail = await reader(root, change);
  return {
    ...base,
    ...detail,
    // The catalog merges children.yaml (name/dependsOn/covers) with the state
    // status; keep that richer list instead of dropping back to state children.
    children: change.children?.length ? change.children : detail.children,
    warnings: [...base.warnings, ...(detail.warnings || [])],
  };
}

export { buildWorkflowMetrics } from './metrics.js';
export { parseNativeState } from './state.js';
export { requirementIdFor, stableChangeKey } from './ids.js';
