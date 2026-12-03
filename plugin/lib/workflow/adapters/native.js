import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { parseNativeState } from '../state.js';
import { requirementIdFor, stableChangeKey } from '../ids.js';

const WORKFLOW = 'native';
const WORKFLOW_LABEL = 'Native';
const MAX_FILE_BYTES = 512 * 1024;

const PHASE_ALIASES = {
  shape: 'shape',
  shaping: 'shape',
  spec: 'shape',
  open: 'open',
  proposal: 'open',
  design: 'design',
  plan: 'design',
  build: 'build',
  implement: 'build',
  implementation: 'build',
  development: 'build',
  verify: 'verify',
  verification: 'verify',
  review: 'verify',
  archive: 'archive',
  archived: 'archive',
  done: 'archive',
  complete: 'archive',
  completed: 'archive',
};

const PHASE_LABELS = {
  shape: '需求收敛',
  open: '需求',
  design: '设计',
  build: '开发',
  verify: '验收',
  archive: '归档',
  unknown: '未知',
};

const PHASE_PROGRESS = { shape: 10, build: 45, verify: 80, archive: 100 };
const realRootCache = new Map();

async function realRootOf(root) {
  const key = path.resolve(root);
  if (!realRootCache.has(key)) realRootCache.set(key, realpath(key).catch(() => key));
  return realRootCache.get(key);
}

function isInside(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

async function resolveReadable(root, file) {
  const base = path.resolve(root);
  const absolute = path.resolve(file);
  if (!isInside(base, absolute)) return null;
  const [real, realRoot] = await Promise.all([realpath(absolute).catch(() => null), realRootOf(root)]);
  if (!real || !realRoot || !isInside(realRoot, real)) return null;
  return real;
}

async function statInside(root, file) {
  const real = await resolveReadable(root, file);
  if (!real) return null;
  return stat(real).catch(() => null);
}

async function statFile(root, file) {
  const info = await statInside(root, file);
  return info?.isFile() ? info : null;
}

async function statDirectory(root, file) {
  const info = await statInside(root, file);
  return info?.isDirectory() ? info : null;
}

async function readTextInside(root, file) {
  const info = await statFile(root, file);
  if (!info || info.size > MAX_FILE_BYTES) return null;
  const real = await resolveReadable(root, file);
  if (!real) return null;
  return readFile(real, 'utf8').catch(() => null);
}

async function listDirectories(root, directory) {
  if (!(await statDirectory(root, directory))) return [];
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
}

function toPosix(value) {
  return String(value || '').split(path.sep).join('/');
}

function cleanMarkdown(text) {
  return String(text || '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_~`>]/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncate(value, limit) {
  const text = String(value || '').trim();
  return text ? text.slice(0, limit) : null;
}

function paragraphAfterHeading(text, names) {
  const lines = String(text || '').split(/\r?\n/);
  const pattern = new RegExp(`^#{1,4}\\s*(?:${names.join('|')})\\s*:?\\s*$`, 'i');
  for (let index = 0; index < lines.length; index += 1) {
    if (!pattern.test(lines[index].trim())) continue;
    const paragraph = [];
    for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
      const line = lines[cursor].trim();
      if (/^#{1,6}\s/.test(line)) break;
      if (line === '') {
        if (paragraph.length) break;
        continue;
      }
      if (line.startsWith('|') || /^[-*+]\s/.test(line) || /^\d+\.\s/.test(line) || /^-{3,}$/.test(line)) continue;
      paragraph.push(line);
    }
    if (paragraph.length) return cleanMarkdown(paragraph.join(' '));
  }
  return null;
}

function firstParagraph(text) {
  const lines = String(text || '').replace(/^---[\s\S]*?\n---\s*\n/, '').split(/\r?\n/);
  const paragraph = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (line === '') {
      if (paragraph.length) break;
      continue;
    }
    if (/^#{1,6}\s/.test(line) || line.startsWith('|') || /^-{3,}$/.test(line) || line.startsWith('```')) {
      if (paragraph.length) break;
      continue;
    }
    if (/^[-*+]\s/.test(line) || /^\d+\.\s/.test(line)) {
      if (paragraph.length) break;
      continue;
    }
    paragraph.push(line);
  }
  return paragraph.length ? cleanMarkdown(paragraph.join(' ')) : null;
}

function requirementTitle(text) {
  const match = /^#{1,6}\s+Requirement\s*:\s*(.+)$/im.exec(String(text || ''));
  return match ? cleanMarkdown(match[1]) : null;
}

function headingTitle(text) {
  const match = /^#\s+(.+)$/m.exec(String(text || ''));
  return match ? cleanMarkdown(match[1]) : null;
}

function frontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(String(text || ''));
  if (!match) return {};
  const result = {};
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([A-Za-z0-9_.-]+)\s*:\s*(.+)$/.exec(line.trim());
    if (pair) result[pair[1]] = pair[2].replace(/\s+#.*$/, '').trim().replace(/^['"]|['"]$/g, '');
  }
  return result;
}

function operationOf(text) {
  const meta = frontmatter(text);
  return meta.operation || null;
}

function toIso(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function latestIso(values) {
  let best = null;
  let bestTime = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    const iso = toIso(value);
    if (!iso) continue;
    const time = Date.parse(iso);
    if (time > bestTime) {
      bestTime = time;
      best = iso;
    }
  }
  return best;
}

function normalizePhase(value) {
  return PHASE_ALIASES[String(value || '').toLowerCase()] || null;
}

function isArchivedValue(value) {
  return value === true || String(value || '').toLowerCase() === 'true';
}

function acceptanceSummary(items) {
  const summary = { total: items.length, passed: 0, failed: 0, blocked: 0, pending: 0 };
  for (const item of items) {
    const result = String(item.result || '').toLowerCase();
    if (['passed', 'pass', 'ok', 'done'].includes(result)) summary.passed += 1;
    else if (['failed', 'fail', 'error'].includes(result)) summary.failed += 1;
    else if (result === 'blocked') summary.blocked += 1;
    else summary.pending += 1;
  }
  return summary;
}

function estimateFinish(createdAt, progress, now) {
  if (!createdAt || !(progress > 0)) return null;
  const start = Date.parse(createdAt);
  if (!Number.isFinite(start)) return null;
  const nowTime = (now instanceof Date ? now : new Date(now)).getTime();
  if (!Number.isFinite(nowTime)) return null;
  if (progress >= 100) return new Date(nowTime).toISOString();
  const elapsed = nowTime - start;
  if (elapsed <= 0) return null;
  return new Date(start + (elapsed * 100) / progress).toISOString();
}

function artifactRootFromConfig(text) {
  if (!text) return 'docs';
  const lines = String(text).split(/\r?\n/);
  let insideNative = false;
  for (const line of lines) {
    if (/^[A-Za-z0-9_.-]+\s*:/.test(line)) insideNative = /^native\s*:/.test(line);
    if (!insideNative) continue;
    const match = /^\s+artifact_root\s*:\s*(.+)$/.exec(line);
    if (match) {
      const value = match[1].replace(/\s+#.*$/, '').trim().replace(/^['"]|['"]$/g, '');
      if (value) return value;
    }
  }
  return 'docs';
}

function normalizeArtifactRoot(value) {
  const cleaned = String(value || '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
  if (!cleaned || path.posix.isAbsolute(cleaned)) return null;
  const segments = cleaned.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) return null;
  return cleaned;
}

async function artifactFor(projectRoot, changeDir, relative, meta) {
  const absolute = path.join(changeDir, ...relative.split('/'));
  const info = await statFile(projectRoot, absolute);
  return {
    key: meta.key,
    label: meta.label,
    path: toPosix(path.relative(projectRoot, absolute)),
    type: meta.type,
    exists: Boolean(info),
    size: info?.size ?? null,
    updatedAt: info?.mtime?.toISOString() ?? null,
    previewable: Boolean(meta.previewable),
  };
}

async function readSpecs(projectRoot, changeDir) {
  const specsDir = path.join(changeDir, 'specs');
  if (!(await statDirectory(projectRoot, specsDir))) return [];
  const entries = await readdir(specsDir, { withFileTypes: true }).catch(() => []);
  const specs = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const absolute = path.join(specsDir, entry.name, 'spec.md');
    const info = await statFile(projectRoot, absolute);
    if (!info) continue;
    const text = await readTextInside(projectRoot, absolute);
    specs.push({
      capability: entry.name,
      operation: operationOf(text),
      title: requirementTitle(text) || headingTitle(text) || entry.name,
      path: toPosix(path.relative(projectRoot, absolute)),
      text,
    });
  }
  specs.sort((left, right) => left.capability.localeCompare(right.capability));
  return specs;
}

async function readNativeChange(projectRoot, changeDir, name, { archived, archiveDate, now, projectId }) {
  const sourcePath = toPosix(path.relative(projectRoot, changeDir));
  const stateText = await readTextInside(projectRoot, path.join(changeDir, 'comet-state.yaml'));
  const state = parseNativeState(stateText);
  const warnings = state.warnings.map((warning) => `${sourcePath}: ${warning}`);
  const stateInvalid = state.warnings.length > 0;
  const brief = await readTextInside(projectRoot, path.join(changeDir, 'brief.md'));
  const verificationText = await readTextInside(projectRoot, path.join(changeDir, 'verification.md'));
  const verificationMeta = frontmatter(verificationText);
  const specs = await readSpecs(projectRoot, changeDir);

  const createdAt = toIso(state.values.created_at ?? state.values.createdAt);
  const archivedFlag = Boolean(archived || isArchivedValue(state.values.archived) || ['archived', 'archive', 'done', 'complete', 'completed'].includes(String(state.values.status || '').toLowerCase()));
  const archiveDateIso = archiveDate ? `${archiveDate}T00:00:00.000Z` : null;
  const archivedAt = archivedFlag
    ? archiveDateIso || latestIso([state.values.archived_at, state.values.completed_at, verificationMeta.completed_at])
    : null;
  const status = archivedFlag ? 'archived' : stateInvalid ? 'invalid' : 'active';

  let phase = normalizePhase(state.values.phase ?? state.values.stage);
  if (!phase && archivedFlag) phase = 'archive';
  if (!phase && state.values.status) phase = normalizePhase(state.values.status);
  phase = phase || 'unknown';

  const acceptance = acceptanceSummary(state.acceptance);
  let progress;
  let progressSource;
  if (status === 'archived') {
    progress = 100;
    progressSource = 'archived';
  } else if (acceptance.total > 0) {
    progress = Math.round((acceptance.passed / acceptance.total) * 100);
    progressSource = 'acceptance';
  } else {
    progress = PHASE_PROGRESS[phase] ?? 0;
    progressSource = 'phase';
  }

  const briefTitle = paragraphAfterHeading(brief, ['Outcome', 'Goal', '目标']);
  const specTitle = requirementTitle(specs[0]?.text);
  const title = truncate(briefTitle || specTitle || name, 160) || name;
  const summary = truncate(firstParagraph(brief) || paragraphAfterHeading(specs[0]?.text, ['Purpose', 'Goal', '目标', '目的']), 240);

  const targetAt = toIso(state.values.target_at ?? state.values.target_date);
  const completedAt = archivedFlag ? archivedAt : null;
  const verificationResult = state.values.verification_result ?? verificationMeta.result ?? null;
  const verification = verificationText || verificationResult
    ? {
        result: verificationResult == null ? null : String(verificationResult),
        verdict: state.values.verification_verdict ?? verificationMeta.verdict ?? null,
        assurance: state.values.assurance ?? verificationMeta.assurance ?? null,
        summary: state.values.verification_summary ?? verificationMeta.summary ?? null,
        completedAt: toIso(state.values.verification_completed_at) ?? toIso(verificationMeta.completed_at) ?? completedAt,
      }
    : null;

  const artifacts = await Promise.all([
    artifactFor(projectRoot, changeDir, 'brief.md', { key: 'brief', label: '需求简报', type: 'markdown', previewable: true }),
    ...specs.map((spec) => artifactFor(projectRoot, changeDir, `specs/${spec.capability}/spec.md`, {
      key: `spec:${spec.capability}`,
      label: `规格 · ${spec.capability}`,
      type: 'markdown',
      previewable: true,
    })),
    artifactFor(projectRoot, changeDir, 'verification.md', { key: 'verification', label: '验收报告', type: 'markdown', previewable: true }),
    artifactFor(projectRoot, changeDir, 'comet-state.yaml', { key: 'state', label: '工作流状态', type: 'yaml', previewable: false }),
  ]);

  const dirInfo = await statDirectory(projectRoot, changeDir);
  const updatedAt = latestIso([...artifacts.map((artifact) => artifact.updatedAt), dirInfo?.mtime?.toISOString(), createdAt]);

  const key = stableChangeKey({ workflow: WORKFLOW, name, createdAt });

  return {
    id: `${WORKFLOW}:${name}`,
    key,
    workflow: WORKFLOW,
    workflowLabel: WORKFLOW_LABEL,
    name,
    title,
    summary: summary || null,
    status,
    phase,
    stageLabel: PHASE_LABELS[phase] || PHASE_LABELS.unknown,
    archived: archivedFlag,
    archivedAt,
    createdAt,
    updatedAt,
    completedAt,
    owner: state.values.owner == null
      ? (state.values.assignee == null ? null : String(state.values.assignee))
      : String(state.values.owner),
    targetAt,
    estimatedFinishAt: status === 'archived' ? null : targetAt || estimateFinish(createdAt, progress, now),
    progress,
    progressSource,
    acceptance,
    tasks: { total: 0, done: 0, open: 0, progress: 0 },
    specs: specs.map(({ text, ...spec }) => spec),
    artifacts,
    blockers: state.blockers,
    verification,
    children: state.children,
    sourcePath,
    requirementId: projectId ? requirementIdFor(projectId, key) : null,
    warnings,
  };
}

export async function scanNative(root, { now = new Date(), projectId = null } = {}) {
  const projectRoot = path.resolve(root);
  const warnings = [];
  const configText = await readTextInside(projectRoot, path.join(projectRoot, '.comet', 'config.yaml'));
  const configuredRoot = artifactRootFromConfig(configText);
  const artifactRoot = normalizeArtifactRoot(configuredRoot);
  if (!artifactRoot) {
    warnings.push(`invalid native artifact_root "${configuredRoot}", falling back to docs`);
  }
  const relativeBase = `${artifactRoot || 'docs'}/comet`;
  const baseDir = path.join(projectRoot, ...(artifactRoot || 'docs').split('/'), 'comet');
  const detected = Boolean(await statDirectory(projectRoot, baseDir));
  const changes = [];

  const activeRoot = path.join(baseDir, 'changes');
  for (const name of await listDirectories(projectRoot, activeRoot)) {
    changes.push(await readNativeChange(projectRoot, path.join(activeRoot, name), name, {
      archived: false,
      archiveDate: null,
      now,
      projectId,
    }));
  }

  const archiveRoot = path.join(baseDir, 'archive');
  for (const entryName of await listDirectories(projectRoot, archiveRoot)) {
    const match = /^(\d{4}-\d{2}-\d{2})-(.+)$/.exec(entryName);
    const name = match ? match[2] : entryName;
    const archiveDate = match ? match[1] : null;
    changes.push(await readNativeChange(projectRoot, path.join(archiveRoot, entryName), name, {
      archived: true,
      archiveDate,
      now,
      projectId,
    }));
  }

  return { workflow: WORKFLOW, root: toPosix(relativeBase), detected, changes, warnings };
}

export async function readNativeChangeDetail(root, change) {
  const projectRoot = path.resolve(root);
  if (!change || !change.sourcePath) return { acceptance: [], blockers: [], children: [], values: {}, warnings: ['change has no source path'] };
  const changeDir = path.join(projectRoot, ...String(change.sourcePath).split('/'));
  const stateText = await readTextInside(projectRoot, path.join(changeDir, 'comet-state.yaml'));
  const state = parseNativeState(stateText);
  return {
    values: state.values,
    acceptance: state.acceptance,
    blockers: state.blockers,
    children: state.children,
    warnings: state.warnings,
  };
}
