import path from 'node:path';
import { parseNativeState } from '../state.js';
import { requirementIdFor, stableChangeKey } from '../ids.js';
import {
  firstParagraph,
  frontmatter,
  headingTitle,
  latestIso,
  MAX_FILE_BYTES,
  operationOf,
  paragraphAfterHeading,
  readDirectory,
  readProblemMessage,
  readTextFile,
  requirementTitle,
  statTarget,
  toIso,
  toPosix,
  truncate,
} from '../fs.js';

const WORKFLOW = 'native';
const WORKFLOW_LABEL = 'Native';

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

function relativeLabel(projectRoot, absolute) {
  return toPosix(path.relative(projectRoot, absolute));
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

function textValue(value) {
  return value == null ? null : String(value);
}

async function readOptionalText(projectRoot, absolute, warnings) {
  const read = await readTextFile(projectRoot, absolute);
  if (read.problem && read.problem !== 'missing') {
    const message = readProblemMessage(read.problem, relativeLabel(projectRoot, absolute));
    if (message) warnings.push(message);
  }
  return read.text;
}

async function artifactFor(projectRoot, changeDir, relative, meta, warnings) {
  const absolute = path.join(changeDir, ...relative.split('/'));
  const target = await statTarget(projectRoot, absolute);
  if (target.problem && target.problem !== 'missing') {
    const message = readProblemMessage(target.problem, relativeLabel(projectRoot, absolute));
    if (message) warnings.push(message);
  }
  return {
    key: meta.key,
    label: meta.label,
    path: relativeLabel(projectRoot, absolute),
    type: meta.type,
    exists: Boolean(target.isFile),
    size: target.size,
    updatedAt: target.updatedAt,
    previewable: Boolean(meta.previewable),
  };
}

async function readSpecs(projectRoot, changeDir, warnings) {
  const specsDir = path.join(changeDir, 'specs');
  const listing = await readDirectory(projectRoot, specsDir);
  if (listing.problem && listing.problem !== 'missing') {
    const message = readProblemMessage(listing.problem, relativeLabel(projectRoot, specsDir));
    if (message) warnings.push(message);
    return [];
  }
  const specs = [];
  for (const capability of listing.directories) {
    const absolute = path.join(specsDir, capability, 'spec.md');
    const read = await readTextFile(projectRoot, absolute);
    if (read.problem === 'missing') continue;
    if (read.problem) {
      const message = readProblemMessage(read.problem, relativeLabel(projectRoot, absolute));
      if (message) warnings.push(message);
      continue;
    }
    const text = read.text;
    specs.push({
      capability,
      operation: operationOf(text),
      title: requirementTitle(text) || headingTitle(text) || capability,
      path: relativeLabel(projectRoot, absolute),
      text,
    });
  }
  specs.sort((left, right) => left.capability.localeCompare(right.capability));
  return specs;
}

async function readChildren(projectRoot, changeDir, state, warnings) {
  const absolute = path.join(changeDir, 'children.yaml');
  const read = await readTextFile(projectRoot, absolute);
  if (read.problem === 'missing') return state.children;
  if (read.problem) {
    const message = readProblemMessage(read.problem, relativeLabel(projectRoot, absolute));
    if (message) warnings.push(message);
    return state.children;
  }
  const parsed = parseNativeState(read.text);
  for (const warning of parsed.warnings) warnings.push(`${relativeLabel(projectRoot, absolute)}: ${warning}`);
  if (parsed.warnings.length) return state.children;
  return parsed.children.map((child) => ({
    ...child,
    status: state.children.find((candidate) => candidate.name === child.name)?.status ?? null,
  }));
}

async function readNativeChange(projectRoot, changeDir, name, { archived, archiveDate, now, projectId }) {
  const sourcePath = relativeLabel(projectRoot, changeDir);
  const warnings = [];

  const stateTarget = path.join(changeDir, 'comet-state.yaml');
  const stateRead = await readTextFile(projectRoot, stateTarget);
  if (stateRead.problem) {
    const message = readProblemMessage(stateRead.problem, `${sourcePath}/comet-state.yaml`);
    if (message) warnings.push(message);
  }
  const state = stateRead.text == null
    ? { values: {}, acceptance: [], blockers: [], children: [], warnings: [] }
    : parseNativeState(stateRead.text);
  const stateInvalid = Boolean(stateRead.problem) || state.warnings.length > 0;
  for (const warning of state.warnings) warnings.push(`${sourcePath}: ${warning}`);

  const brief = await readOptionalText(projectRoot, path.join(changeDir, 'brief.md'), warnings);
  const verificationText = await readOptionalText(projectRoot, path.join(changeDir, 'verification.md'), warnings);
  const verificationMeta = frontmatter(verificationText);
  const specs = await readSpecs(projectRoot, changeDir, warnings);
  const children = await readChildren(projectRoot, changeDir, state, warnings);

  const verificationState = state.values.verification && typeof state.values.verification === 'object'
    ? state.values.verification
    : null;
  const createdAt = toIso(state.values.created_at ?? state.values.createdAt);
  const archivedFlag = Boolean(archived || isArchivedValue(state.values.archived) || ['archived', 'archive', 'done', 'complete', 'completed'].includes(String(state.values.status || '').toLowerCase()));
  const archiveDateIso = archiveDate ? `${archiveDate}T00:00:00.000Z` : null;
  const archivedAt = archivedFlag
    ? archiveDateIso || latestIso([state.values.archived_at, state.values.completed_at, verificationState?.completed_at, verificationMeta.completed_at])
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
  const verificationResult = verificationState?.result ?? state.values.verification_result ?? verificationMeta.result ?? null;
  const hasVerificationState = Boolean(verificationState && Object.values(verificationState).some((value) => value != null));
  const verification = verificationText || verificationResult || hasVerificationState
    ? {
        result: verificationResult == null ? null : String(verificationResult),
        verdict: verificationState?.verdict ?? verificationMeta.verdict ?? null,
        assurance: verificationState?.assurance ?? verificationMeta.assurance ?? null,
        summary: verificationState?.summary ?? verificationMeta.summary ?? null,
        completedAt: toIso(verificationState?.completed_at) ?? toIso(verificationMeta.completed_at) ?? completedAt,
      }
    : null;

  const artifacts = await Promise.all([
    artifactFor(projectRoot, changeDir, 'brief.md', { key: 'brief', label: '需求简报', type: 'markdown', previewable: true }, warnings),
    ...specs.map((spec) => artifactFor(projectRoot, changeDir, `specs/${spec.capability}/spec.md`, {
      key: `spec:${spec.capability}`,
      label: `规格 · ${spec.capability}`,
      type: 'markdown',
      previewable: true,
    }, warnings)),
    artifactFor(projectRoot, changeDir, 'verification.md', { key: 'verification', label: '验收报告', type: 'markdown', previewable: true }, warnings),
    artifactFor(projectRoot, changeDir, 'comet-state.yaml', { key: 'state', label: '工作流状态', type: 'yaml', previewable: false }, warnings),
  ]);

  const dirTarget = await statTarget(projectRoot, changeDir);
  const updatedAt = latestIso([...artifacts.map((artifact) => artifact.updatedAt), dirTarget.updatedAt, createdAt]);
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
    owner: textValue(state.values.owner ?? state.values.assignee),
    workspace: state.values.workspace ?? null,
    targetAt,
    estimatedFinishAt: status === 'archived' ? null : targetAt || estimateFinish(createdAt, progress, now),
    progress,
    progressSource,
    acceptance,
    tasks: null,
    specs: specs.map(({ text, ...spec }) => spec),
    artifacts,
    blockers: state.blockers,
    blockedReason: textValue(state.values.blocked_reason),
    verification,
    children,
    sourcePath,
    requirementId: projectId ? requirementIdFor(projectId, key) : null,
    warnings,
  };
}

export async function scanNative(root, { now = new Date(), projectId = null } = {}) {
  const projectRoot = path.resolve(root);
  const warnings = [];

  const configPath = path.join(projectRoot, '.comet', 'config.yaml');
  const configRead = await readTextFile(projectRoot, configPath, { maxBytes: MAX_FILE_BYTES });
  if (configRead.problem && configRead.problem !== 'missing') {
    const message = readProblemMessage(configRead.problem, '.comet/config.yaml');
    if (message) warnings.push(message);
  }
  const configuredRoot = artifactRootFromConfig(configRead.text);
  const artifactRoot = normalizeArtifactRoot(configuredRoot);
  if (!artifactRoot) warnings.push(`invalid native artifact_root "${configuredRoot}", falling back to docs`);
  const relativeBase = `${artifactRoot || 'docs'}/comet`;
  const baseDir = path.join(projectRoot, ...(artifactRoot || 'docs').split('/'), 'comet');
  const baseTarget = await statTarget(projectRoot, baseDir);
  const detected = Boolean(baseTarget.isDirectory);
  const changes = [];

  const activeRoot = path.join(baseDir, 'changes');
  const activeListing = await readDirectory(projectRoot, activeRoot);
  if (activeListing.problem && activeListing.problem !== 'missing') {
    const message = readProblemMessage(activeListing.problem, relativeLabel(projectRoot, activeRoot));
    if (message) warnings.push(message);
  }
  for (const name of activeListing.directories) {
    changes.push(await readNativeChange(projectRoot, path.join(activeRoot, name), name, {
      archived: false,
      archiveDate: null,
      now,
      projectId,
    }));
  }

  const archiveRoot = path.join(baseDir, 'archive');
  const archiveListing = await readDirectory(projectRoot, archiveRoot);
  if (archiveListing.problem && archiveListing.problem !== 'missing') {
    const message = readProblemMessage(archiveListing.problem, relativeLabel(projectRoot, archiveRoot));
    if (message) warnings.push(message);
  }
  for (const entryName of archiveListing.directories) {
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
  const stateRead = await readTextFile(projectRoot, path.join(changeDir, 'comet-state.yaml'));
  const state = stateRead.text == null
    ? { values: {}, acceptance: [], blockers: [], children: [], warnings: [] }
    : parseNativeState(stateRead.text);
  const warnings = [...state.warnings];
  if (stateRead.problem) {
    const message = readProblemMessage(stateRead.problem, `${change.sourcePath}/comet-state.yaml`);
    if (message) warnings.unshift(message);
  }
  return {
    values: state.values,
    acceptance: state.acceptance,
    blockers: state.blockers,
    children: state.children,
    warnings,
  };
}
