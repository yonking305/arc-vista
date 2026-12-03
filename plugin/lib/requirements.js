import { requirementIdFor } from './workflow/ids.js';
import { scanWorkflows } from './workflow/index.js';

const STAGE_BY_PHASE = {
  shape: '分析',
  open: '分析',
  design: '设计',
  build: '开发',
  verify: '验收',
  archive: '上线',
  unknown: '分析',
};

function blockedReasonFor(change) {
  if (change.blockedReason) return change.blockedReason;
  const first = change.blockers?.find((blocker) => blocker?.reason);
  return first ? first.reason : null;
}

function requirementIdOf(change, projectId) {
  if (change.requirementId) return change.requirementId;
  // The legacy snapshot path scans without a registry project id; keep a
  // deterministic WF- id instead of a null primary key the platform skips.
  return requirementIdFor(projectId || '', change.key || change.name);
}

/**
 * Map the workflow catalog onto the platform requirement shape. One change is
 * one requirement: capabilities are change artifacts, not separate rows.
 */
export async function extractRequirements(root, { projectId = null, now = new Date(), catalog = null } = {}) {
  const scanned = catalog || await scanWorkflows(root, { now, projectId });
  return scanned.changes.map((change) => ({
    id: String(requirementIdOf(change, projectId)).slice(0, 32),
    title: String(change.title || change.name || '未命名变更').slice(0, 240),
    stage: STAGE_BY_PHASE[change.phase] || STAGE_BY_PHASE.unknown,
    progress: change.progress ?? 0,
    ownerName: change.owner || '未指定',
    startedAt: change.createdAt || null,
    targetAt: change.targetAt || null,
    estimatedFinishAt: change.estimatedFinishAt || null,
    blockedReason: blockedReasonFor(change),
    lastActivityAt: change.updatedAt || change.createdAt || null,
    source: 'comet',
  }));
}
