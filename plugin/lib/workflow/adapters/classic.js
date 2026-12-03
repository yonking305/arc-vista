import path from 'node:path';
import { parseNativeState } from '../state.js';
import { requirementIdFor, stableChangeKey } from '../ids.js';
import {
  firstParagraph,
  frontmatter,
  headingTitle,
  latestIso,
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

export const DOCUMENT_ROOTS = {
  classic: ['docs/openspec/changes', 'openspec/changes'],
  openspec: ['openspec/changes', 'docs/openspec/changes'],
  custom: ['.comet/changes', 'docs/comet/changes', 'openspec/changes', 'docs/openspec/changes'],
};

export const SIGNATURE_FILES = [
  'brief.md',
  'proposal.md',
  'tasks.md',
  'spec.md',
  'verification.md',
  'comet-state.yaml',
  '.openspec.yaml',
  '.comet.yaml',
];

const STATE_FILES = ['comet-state.yaml', '.openspec.yaml', '.comet.yaml'];

const PHASE_ALIASES = {
  open: 'open',
  proposal: 'open',
  spec: 'open',
  shape: 'open',
  shaping: 'open',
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

const STAGE_LABELS = {
  open: '需求',
  design: '设计',
  build: '开发',
  verify: '验收',
  archive: '归档',
  unknown: '未知',
};

const PHASE_PROGRESS = { open: 0, design: 20, build: 45, verify: 80, archive: 100 };

const ARTIFACT_SPECS = {
  classic: [
    { file: 'proposal.md', key: 'proposal', label: '变更提案' },
    { file: 'design.md', key: 'design', label: '技术设计' },
    { file: 'tasks.md', key: 'tasks', label: '任务清单' },
    { file: 'spec.md', key: 'spec', label: '规格' },
    { file: 'verification.md', key: 'verification', label: '验收报告' },
  ],
  openspec: [
    { file: 'proposal.md', key: 'proposal', label: '变更提案' },
    { file: 'design.md', key: 'design', label: '技术设计' },
    { file: 'tasks.md', key: 'tasks', label: '任务清单' },
    { file: 'spec.md', key: 'spec', label: '规格' },
    { file: 'verification.md', key: 'verification', label: '验收报告' },
  ],
  custom: [
    { file: 'brief.md', key: 'brief', label: '需求简报' },
    { file: 'proposal.md', key: 'proposal', label: '变更提案' },
    { file: 'tasks.md', key: 'tasks', label: '任务清单' },
    { file: 'spec.md', key: 'spec', label: '规格' },
    { file: 'verification.md', key: 'verification', label: '验收报告' },
  ],
};

function relativeLabel(projectRoot, absolute) {
  return toPosix(path.relative(projectRoot, absolute));
}

function textValue(value) {
  return value == null ? null : String(value);
}

function normalizePhase(value) {
  return PHASE_ALIASES[String(value || '').toLowerCase()] || null;
}

function isTerminalState(values) {
  const status = String(values.status || '').toLowerCase();
  const phase = String(values.phase || values.stage || '').toLowerCase();
  return ['archive', 'archived', 'done', 'complete', 'completed'].includes(status)
    || ['archive', 'archived', 'done', 'complete', 'completed'].includes(phase);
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

export function taskStats(text) {
  if (text == null) return { total: 0, done: 0, open: 0, progress: 0 };
  const all = [...String(text).matchAll(/^\s*[-*]\s+\[([ xX])\]\s+(.+)$/gm)];
  const done = all.filter((match) => match[1].toLowerCase() === 'x').length;
  return {
    total: all.length,
    done,
    open: all.length - done,
    progress: all.length ? Math.round((done / all.length) * 100) : 0,
  };
}

function tableAcceptance(text) {
  const items = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line.startsWith('|')) continue;
    const cells = line.replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
    const result = cells.find((cell) => /^(passed|failed|blocked|pending|pass|fail)$/i.test(cell));
    if (!result) continue;
    items.push({ id: cells[0] || null, text: null, result: result.toLowerCase() });
  }
  return items;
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

async function readOptionalText(projectRoot, absolute, warnings) {
  const read = await readTextFile(projectRoot, absolute);
  if (read.problem && read.problem !== 'missing') {
    const message = readProblemMessage(read.problem, relativeLabel(projectRoot, absolute));
    if (message) warnings.push(message);
  }
  return read.text;
}

async function readState(projectRoot, changeDir, sourcePath, warnings) {
  for (const file of STATE_FILES) {
    const absolute = path.join(changeDir, file);
    const read = await readTextFile(projectRoot, absolute);
    if (read.problem === 'missing') continue;
    if (read.problem) {
      const message = readProblemMessage(read.problem, `${sourcePath}/${file}`);
      if (message) warnings.push(message);
      return {
        fileName: file,
        invalid: true,
        parsed: { values: {}, acceptance: [], blockers: [], children: [], warnings: [] },
      };
    }
    const parsed = parseNativeState(read.text);
    for (const warning of parsed.warnings) warnings.push(`${sourcePath}/${file}: ${warning}`);
    return { fileName: file, invalid: parsed.warnings.length > 0, parsed };
  }
  return {
    fileName: null,
    invalid: false,
    parsed: { values: {}, acceptance: [], blockers: [], children: [], warnings: [] },
  };
}

async function readSpecs(projectRoot, changeDir, name, warnings) {
  const specs = [];
  const specsDir = path.join(changeDir, 'specs');
  const listing = await readDirectory(projectRoot, specsDir);
  if (listing.problem && listing.problem !== 'missing') {
    const message = readProblemMessage(listing.problem, relativeLabel(projectRoot, specsDir));
    if (message) warnings.push(message);
  }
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
  const topSpec = path.join(changeDir, 'spec.md');
  const topRead = await readTextFile(projectRoot, topSpec);
  if (topRead.problem && topRead.problem !== 'missing') {
    const message = readProblemMessage(topRead.problem, relativeLabel(projectRoot, topSpec));
    if (message) warnings.push(message);
  } else if (topRead.text != null) {
    specs.push({
      capability: name,
      operation: operationOf(topRead.text),
      title: requirementTitle(topRead.text) || headingTitle(topRead.text) || name,
      path: relativeLabel(projectRoot, topSpec),
      text: topRead.text,
    });
  }
  specs.sort((left, right) => left.capability.localeCompare(right.capability) || left.path.localeCompare(right.path));
  return specs;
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

async function readDocumentChange(projectRoot, changeDir, name, {
  workflow,
  workflowLabel,
  archived,
  archiveDate,
  now,
  projectId,
}) {
  const sourcePath = relativeLabel(projectRoot, changeDir);
  const warnings = [];

  const state = await readState(projectRoot, changeDir, sourcePath, warnings);
  const values = state.parsed.values;

  const brief = workflow === 'custom'
    ? await readOptionalText(projectRoot, path.join(changeDir, 'brief.md'), warnings)
    : null;
  const proposal = await readOptionalText(projectRoot, path.join(changeDir, 'proposal.md'), warnings);
  const design = await readOptionalText(projectRoot, path.join(changeDir, 'design.md'), warnings);
  const tasksText = await readOptionalText(projectRoot, path.join(changeDir, 'tasks.md'), warnings);
  const verificationText = await readOptionalText(projectRoot, path.join(changeDir, 'verification.md'), warnings);
  const verificationMeta = frontmatter(verificationText);
  const specs = await readSpecs(projectRoot, changeDir, name, warnings);

  const archivedFlag = Boolean(
    archived
    || values.archived === true
    || String(values.archived || '').toLowerCase() === 'true'
    || isTerminalState(values),
  );
  const archiveDateIso = archiveDate ? `${archiveDate}T00:00:00.000Z` : null;
  const archivedAt = archivedFlag
    ? archiveDateIso || latestIso([values.archived_at, values.completed_at, verificationMeta.completed_at])
    : null;
  const status = archivedFlag ? 'archived' : state.invalid ? 'invalid' : 'active';

  let phase = normalizePhase(values.phase ?? values.stage);
  if (!phase && archivedFlag) phase = 'archive';
  if (!phase && values.status) phase = normalizePhase(values.status);
  if (!phase) {
    if (verificationText != null) phase = 'verify';
    else if (tasksText != null) phase = 'build';
    else if (design != null) phase = 'design';
    else phase = 'open';
  }

  const tasks = taskStats(tasksText);
  const verificationResults = tableAcceptance(verificationText);
  const stateAcceptance = state.parsed.acceptance.length > 0
    ? acceptanceSummary(state.parsed.acceptance)
    : acceptanceSummary(verificationResults);

  let progress;
  let progressSource;
  if (status === 'archived') {
    progress = 100;
    progressSource = 'archived';
  } else if (tasks.total > 0) {
    progress = tasks.progress;
    progressSource = 'tasks';
  } else if (stateAcceptance.total > 0) {
    progress = Math.round((stateAcceptance.passed / stateAcceptance.total) * 100);
    progressSource = 'acceptance';
  } else {
    progress = PHASE_PROGRESS[phase] ?? 0;
    progressSource = 'phase';
  }

  const briefTitle = paragraphAfterHeading(brief, ['Outcome', 'Goal', '目标']);
  const title = truncate(briefTitle || requirementTitle(specs[0]?.text) || headingTitle(proposal) || headingTitle(brief) || name, 160) || name;
  const summary = truncate(
    firstParagraph(brief)
    || firstParagraph(proposal)
    || paragraphAfterHeading(specs[0]?.text, ['Purpose', 'Goal', '目标', '目的']),
    240,
  );

  const createdAt = toIso(values.created_at ?? values.createdAt);
  const targetAt = toIso(values.target_at ?? values.target_date);
  const completedAt = archivedFlag ? archivedAt : null;

  const stateVerification = values.verification && typeof values.verification === 'object'
    ? values.verification
    : null;
  const verificationResult = stateVerification?.result ?? verificationMeta.result ?? null;
  const hasVerificationState = Boolean(
    stateVerification && Object.values(stateVerification).some((value) => value != null),
  );
  const verification = verificationText != null || verificationResult != null || hasVerificationState
    ? {
        result: verificationResult == null ? null : String(verificationResult),
        verdict: stateVerification?.verdict ?? verificationMeta.verdict ?? null,
        assurance: stateVerification?.assurance ?? verificationMeta.assurance ?? null,
        summary: stateVerification?.summary ?? verificationMeta.summary ?? null,
        completedAt: toIso(stateVerification?.completed_at) ?? toIso(verificationMeta.completed_at) ?? completedAt,
      }
    : null;

  const artifactSpecs = ARTIFACT_SPECS[workflow] || ARTIFACT_SPECS.custom;
  const artifacts = await Promise.all([
    ...artifactSpecs.map((meta) => artifactFor(projectRoot, changeDir, meta.file, {
      key: meta.key,
      label: meta.label,
      type: 'markdown',
      previewable: true,
    }, warnings)),
    ...specs.filter((spec) => spec.capability !== name || spec.path.includes('/specs/')).map((spec) => artifactFor(projectRoot, changeDir, spec.path.slice(sourcePath.length + 1), {
      key: `spec:${spec.capability}`,
      label: `规格 · ${spec.capability}`,
      type: 'markdown',
      previewable: true,
    }, warnings)),
    artifactFor(projectRoot, changeDir, state.fileName || 'comet-state.yaml', {
      key: 'state',
      label: '工作流状态',
      type: 'yaml',
      previewable: false,
    }, warnings),
  ]);

  const dirTarget = await statTarget(projectRoot, changeDir);
  const updatedAt = latestIso([...artifacts.map((artifact) => artifact.updatedAt), dirTarget.updatedAt, createdAt]);
  const key = stableChangeKey({ workflow, name, createdAt });
  const blockers = state.parsed.blockers;
  const blockedReason = textValue(values.blocked_reason)
    ?? textValue(blockers[0]?.reason)
    ?? null;

  return {
    id: `${workflow}:${name}`,
    key,
    workflow,
    workflowLabel,
    name,
    title,
    summary: summary || null,
    status,
    phase,
    stageLabel: STAGE_LABELS[phase] || STAGE_LABELS.unknown,
    archived: archivedFlag,
    archivedAt,
    createdAt,
    updatedAt,
    completedAt,
    owner: textValue(values.owner ?? values.assignee),
    targetAt,
    estimatedFinishAt: status === 'archived' ? null : targetAt || estimateFinish(createdAt, progress, now),
    progress,
    progressSource,
    acceptance: stateAcceptance,
    tasks,
    specs: specs.map(({ text, ...spec }) => spec),
    artifacts,
    blockers,
    blockedReason,
    verification,
    children: state.parsed.children,
    sourcePath,
    requirementId: projectId ? requirementIdFor(projectId, key) : null,
    warnings,
  };
}

function candidateDirectories(projectRoot, relativeRoot, listing) {
  const candidates = [];
  for (const name of listing.directories) {
    if (name === 'archive') continue;
    candidates.push({
      name,
      dir: path.join(projectRoot, ...relativeRoot.split('/'), name),
      archived: false,
      archiveDate: null,
    });
  }
  return candidates;
}

async function collectCandidates(projectRoot, roots, warnings) {
  const candidates = [];
  let detected = false;
  let detectedRoot = null;
  for (const relativeRoot of roots) {
    const absoluteRoot = path.join(projectRoot, ...relativeRoot.split('/'));
    const listing = await readDirectory(projectRoot, absoluteRoot);
    if (!listing.exists) continue;
    detected = true;
    if (!detectedRoot) detectedRoot = relativeRoot;
    if (listing.problem) {
      const message = readProblemMessage(listing.problem, relativeRoot);
      if (message) warnings.push(message);
      continue;
    }
    candidates.push(...candidateDirectories(projectRoot, relativeRoot, listing));
    const archiveRoot = path.join(absoluteRoot, 'archive');
    const archiveListing = await readDirectory(projectRoot, archiveRoot);
    if (archiveListing.problem && archiveListing.problem !== 'missing') {
      const message = readProblemMessage(archiveListing.problem, `${relativeRoot}/archive`);
      if (message) warnings.push(message);
    }
    for (const entry of archiveListing.directories) {
      const match = /^(\d{4}-\d{2}-\d{2})-(.+)$/.exec(entry);
      candidates.push({
        name: match ? match[2] : entry,
        dir: path.join(archiveRoot, entry),
        archived: true,
        archiveDate: match ? match[1] : null,
      });
    }
  }
  return { candidates, detected, root: detectedRoot || roots[0] };
}

async function hasStateFile(projectRoot, changeDir) {
  for (const file of STATE_FILES) {
    const target = await statTarget(projectRoot, path.join(changeDir, file));
    if (target.isFile) return true;
  }
  return false;
}

async function hasOpenSpecDocs(projectRoot, changeDir) {
  const listing = await readDirectory(projectRoot, changeDir);
  if (!listing.exists || listing.problem) return false;
  if (['proposal.md', 'design.md', 'tasks.md', 'spec.md'].some((file) => listing.files.includes(file))) return true;
  if (!listing.directories.includes('specs')) return false;
  const specs = await readDirectory(projectRoot, path.join(changeDir, 'specs'));
  for (const capability of specs.directories) {
    const target = await statTarget(projectRoot, path.join(changeDir, 'specs', capability, 'spec.md'));
    if (target.isFile) return true;
  }
  return false;
}

async function signatureCount(projectRoot, changeDir) {
  const listing = await readDirectory(projectRoot, changeDir);
  if (!listing.exists || listing.problem) return 0;
  let count = SIGNATURE_FILES.filter((file) => listing.files.includes(file)).length;
  if (listing.directories.includes('specs')) {
    const specs = await readDirectory(projectRoot, path.join(changeDir, 'specs'));
    for (const capability of specs.directories) {
      const target = await statTarget(projectRoot, path.join(changeDir, 'specs', capability, 'spec.md'));
      if (target.isFile) {
        count += 1;
        break;
      }
    }
  }
  return count;
}

async function scanDocumentWorkflow(root, { now = new Date(), projectId = null } = {}, {
  workflow,
  workflowLabel,
  roots,
  claim,
}) {
  const projectRoot = path.resolve(root);
  const warnings = [];
  const { candidates, detected, root: detectedRoot } = await collectCandidates(projectRoot, roots, warnings);
  const changes = [];
  for (const candidate of candidates) {
    if (!(await claim(projectRoot, candidate.dir))) continue;
    changes.push(await readDocumentChange(projectRoot, candidate.dir, candidate.name, {
      workflow,
      workflowLabel,
      archived: candidate.archived,
      archiveDate: candidate.archiveDate,
      now,
      projectId,
    }));
  }
  return { workflow, root: detectedRoot, detected, changes, warnings };
}

export async function scanClassic(root, options = {}) {
  return scanDocumentWorkflow(root, options, {
    workflow: 'classic',
    workflowLabel: 'Classic',
    roots: DOCUMENT_ROOTS.classic,
    claim: hasStateFile,
  });
}

export async function scanOpenSpec(root, options = {}) {
  return scanDocumentWorkflow(root, options, {
    workflow: 'openspec',
    workflowLabel: 'OpenSpec',
    roots: DOCUMENT_ROOTS.openspec,
    claim: async (projectRoot, changeDir) => (
      !(await hasStateFile(projectRoot, changeDir)) && (await hasOpenSpecDocs(projectRoot, changeDir))
    ),
  });
}

export async function scanGeneric(root, options = {}) {
  return scanDocumentWorkflow(root, options, {
    workflow: 'custom',
    workflowLabel: '自定义',
    roots: DOCUMENT_ROOTS.custom,
    claim: async (projectRoot, changeDir) => (await signatureCount(projectRoot, changeDir)) >= 2,
  });
}

export async function readDocumentChangeDetail(root, change) {
  const projectRoot = path.resolve(root);
  if (!change || !change.sourcePath) {
    return { values: {}, acceptance: [], blockers: [], children: [], warnings: ['change has no source path'] };
  }
  const changeDir = path.join(projectRoot, ...String(change.sourcePath).split('/'));
  const warnings = [];
  const state = await readState(projectRoot, changeDir, change.sourcePath, warnings);
  return {
    values: state.parsed.values,
    acceptance: state.parsed.acceptance,
    blockers: state.parsed.blockers,
    children: state.parsed.children,
    warnings,
  };
}
