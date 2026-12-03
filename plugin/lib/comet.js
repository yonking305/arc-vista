import { scanWorkflows } from './workflow/index.js';

const LEGACY_PHASES = ['open', 'design', 'build', 'verify', 'archive'];

const LEGACY_PHASE_MAP = {
  shape: 'open',
  open: 'open',
  design: 'design',
  build: 'build',
  verify: 'verify',
  archive: 'archive',
  unknown: 'open',
};

function legacyTasks(change) {
  const tasks = change.tasks;
  if (!tasks) return { total: 0, done: 0, open: 0, progress: 0 };
  const total = tasks.total || 0;
  const done = tasks.done || 0;
  return {
    total,
    done,
    open: tasks.open ?? Math.max(0, total - done),
    progress: tasks.progress ?? (total ? Math.round((done / total) * 100) : 0),
  };
}

function legacyDocs(change) {
  const sourcePath = String(change.sourcePath || '');
  const prefix = sourcePath ? `${sourcePath}/` : '';
  return (change.artifacts || [])
    .filter((artifact) => artifact.exists)
    .map((artifact) => {
      const artifactPath = String(artifact.path || '');
      return prefix && artifactPath.startsWith(prefix) ? artifactPath.slice(prefix.length) : artifactPath;
    })
    .filter(Boolean);
}

function legacyChange(change) {
  return {
    name: change.name,
    title: change.title,
    phase: LEGACY_PHASE_MAP[change.phase] || 'open',
    archived: Boolean(change.archived),
    progress: change.progress ?? 0,
    tasks: legacyTasks(change),
    owner: change.owner || null,
    targetAt: change.targetAt || null,
    lastActivityAt: change.updatedAt || change.createdAt || null,
    docs: legacyDocs(change),
    summary: change.summary || null,
  };
}

/**
 * Map the Task 1 workflow catalog onto the legacy `scanComet` shape so the
 * scanner, wiki and platform sync keep working during the workflow redesign.
 */
export function cometFromCatalog(catalog) {
  const changes = (catalog.changes || []).map(legacyChange);
  const sourceRoots = new Map((catalog.sources || []).map((source) => [source.workflow, source.root]));
  const locations = [];
  for (const change of catalog.changes || []) {
    // Prefer the root that actually produced this change; a workflow can scan
    // several roots (docs/openspec vs openspec) and sources only records one.
    const root = change.sourceRoot || sourceRoots.get(change.workflow);
    if (root && !locations.includes(root)) locations.push(root);
  }

  const phases = {};
  for (const phase of LEGACY_PHASES) phases[phase] = 0;
  for (const change of changes) phases[change.phase] = (phases[change.phase] || 0) + 1;

  const tasks = changes.reduce((sum, change) => ({
    total: sum.total + change.tasks.total,
    done: sum.done + change.tasks.done,
    open: sum.open + change.tasks.open,
    progress: 0,
  }), { total: 0, done: 0, open: 0, progress: 0 });
  tasks.progress = tasks.total ? Math.round((tasks.done / tasks.total) * 100) : 0;

  // Invalid changes are not archived; the legacy counts group them with active
  // so total === active + archived for the old dashboard.
  const archivedCount = changes.filter((change) => change.archived).length;

  return {
    detected: Boolean(catalog.detected),
    location: locations[0] || null,
    specs: changes.length,
    locations,
    changes,
    counts: {
      total: changes.length,
      active: changes.length - archivedCount,
      archived: archivedCount,
    },
    phases,
    tasks,
  };
}

export async function scanComet(root, options = {}) {
  const catalog = await scanWorkflows(root, options);
  return cometFromCatalog(catalog);
}
