import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

const CHANGE_ROOTS = ['openspec/changes', 'docs/openspec/changes', '.comet/changes'];
const LEGACY_ROOTS = ['docs/comet/specs'];

async function readIf(file) {
  try { return await readFile(file, 'utf8'); } catch { return null; }
}

function scalar(text, key) {
  return String(text || '').match(new RegExp(`^\\s*${key}\\s*:\\s*['"]?([^'"\\n#]+)`, 'm'))?.[1]?.trim() || null;
}

function titleFrom(text, fallback) {
  const h1 = String(text || '').match(/^#\s+(.+)$/m)?.[1]?.trim();
  const heading = String(text || '').match(/^##\s+(?:Purpose|Goal|目标)\s*\n+([^\n]+)/m)?.[1]?.trim();
  return (h1 || heading || fallback || '未命名变更').replace(/^Capability:\s*/i, '').slice(0, 160);
}

function taskStats(tasks) {
  const all = [...String(tasks || '').matchAll(/^\s*[-*]\s+\[([ xX])\]\s+(.+)$/gm)];
  const done = all.filter((match) => match[1].toLowerCase() === 'x').length;
  return { total: all.length, done, open: all.length - done, progress: all.length ? Math.round((done / all.length) * 100) : 0 };
}

function phaseOf(state, files, tasks) {
  const raw = (scalar(state, 'phase') || scalar(state, 'stage') || scalar(state, 'status') || '').toLowerCase();
  if (['archive', 'archived', 'done', 'complete', 'completed'].includes(raw)) return 'archive';
  if (['verify', 'verification', 'review'].includes(raw)) return 'verify';
  if (['build', 'implement', 'implementation', 'development'].includes(raw)) return 'build';
  if (['design', 'plan'].includes(raw)) return 'design';
  if (['open', 'proposal', 'spec', 'shape'].includes(raw)) return 'open';
  if (files.includes('verification.md')) return 'verify';
  if (files.includes('tasks.md') && tasks.total > 0) return 'build';
  if (files.includes('design.md')) return 'design';
  return 'open';
}

async function readChange(changeDir, changeName, archived) {
  const entries = await readdir(changeDir, { withFileTypes: true }).catch(() => []);
  const files = entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
  const [proposal, design, tasksText, specText, stateText, verification] = await Promise.all([
    readIf(path.join(changeDir, 'proposal.md')),
    readIf(path.join(changeDir, 'design.md')),
    readIf(path.join(changeDir, 'tasks.md')),
    readIf(path.join(changeDir, 'spec.md')),
    readIf(path.join(changeDir, 'comet-state.yaml')),
    readIf(path.join(changeDir, 'verification.md')),
  ]);
  const openSpec = await readIf(path.join(changeDir, '.openspec.yaml'));
  const state = stateText || openSpec || '';
  const tasks = taskStats(tasksText);
  const phase = archived ? 'archive' : phaseOf(state, files, tasks);
  const targetAt = scalar(state, 'target_at') || scalar(state, 'target_date');
  const owner = scalar(state, 'owner') || scalar(state, 'assignee');
  const info = await stat(changeDir).catch(() => null);
  const specFiles = [];
  try {
    const specsDir = path.join(changeDir, 'specs');
    for (const entry of await readdir(specsDir, { withFileTypes: true })) {
      if (entry.isDirectory()) specFiles.push(`specs/${entry.name}/spec.md`);
    }
  } catch { /* no specs subdirectory */ }
  return {
    name: changeName,
    title: titleFrom(proposal || specText, changeName),
    phase,
    archived,
    progress: phase === 'archive' ? 100 : tasks.progress,
    tasks,
    owner: owner || null,
    targetAt: targetAt || null,
    lastActivityAt: info?.mtime?.toISOString?.() || null,
    docs: [
      proposal ? 'proposal.md' : null,
      design ? 'design.md' : null,
      tasksText ? 'tasks.md' : null,
      verification ? 'verification.md' : null,
      stateText ? 'comet-state.yaml' : null,
      openSpec ? '.openspec.yaml' : null,
      ...specFiles,
    ].filter(Boolean),
    summary: String(proposal || specText || '').replace(/^#.*$/gm, '').replace(/\s+/g, ' ').trim().slice(0, 240) || null,
  };
}

async function scanRoot(root, relativeRoot, archived = false) {
  const dir = path.join(root, ...relativeRoot.split('/'));
  let entries = [];
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return []; }
  const changes = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name === 'archive') continue;
    changes.push(await readChange(path.join(dir, entry.name), entry.name, archived));
  }
  if (entries.some((entry) => entry.name === 'archive')) {
    const archiveDir = path.join(dir, 'archive');
    for (const entry of await readdir(archiveDir, { withFileTypes: true }).catch(() => [])) {
      if (!entry.isDirectory()) continue;
      changes.push(await readChange(path.join(archiveDir, entry.name), entry.name.replace(/^\d{4}-\d{2}-\d{2}-/, ''), true));
    }
  }
  return changes;
}

export async function scanComet(root) {
  let changes = [];
  const locations = [];
  for (const relative of CHANGE_ROOTS) {
    const found = await scanRoot(root, relative);
    if (found.length) { changes.push(...found); locations.push(relative); }
  }
  for (const relative of LEGACY_ROOTS) {
    const dir = path.join(root, ...relative.split('/'));
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    const legacy = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      legacy.push(await readChange(path.join(dir, entry.name), entry.name, false));
    }
    if (legacy.length) { changes.push(...legacy); locations.push(relative); }
  }
  const unique = new Map();
  for (const change of changes) unique.set(change.name, change);
  changes = [...unique.values()].sort((a, b) => Number(a.archived) - Number(b.archived) || String(b.lastActivityAt).localeCompare(String(a.lastActivityAt)));
  const active = changes.filter((change) => !change.archived);
  const archived = changes.filter((change) => change.archived);
  const phases = { open: 0, design: 0, build: 0, verify: 0, archive: 0 };
  for (const change of changes) phases[change.phase] = (phases[change.phase] || 0) + 1;
  return {
    detected: changes.length > 0,
    location: locations[0] || null,
    specs: changes.length,
    locations,
    changes,
    counts: { total: changes.length, active: active.length, archived: archived.length },
    phases,
    tasks: {
      total: changes.reduce((sum, change) => sum + change.tasks.total, 0),
      done: changes.reduce((sum, change) => sum + change.tasks.done, 0),
    },
  };
}
