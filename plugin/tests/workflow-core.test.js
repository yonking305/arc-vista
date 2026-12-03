import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, rm, rename, symlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { scanWorkflows, readWorkflowChange } from '../lib/workflow/index.js';
import { buildWorkflowMetrics } from '../lib/workflow/metrics.js';
import { parseNativeState } from '../lib/workflow/state.js';
import { stableChangeKey, requirementIdFor } from '../lib/workflow/ids.js';
import { canonicalSourcePath } from '../lib/workflow/fs.js';

const NOW = new Date('2026-12-03T04:00:00.000Z');
const BRIEF = '# Outcome\n\nShip checkout.\n\n# Acceptance examples\n\n- Checkout works.\n';
const VERIFICATION = '---\ngenerated_from_state_version: 3\n---\n\n# Verification\n\n## Acceptance\n\n| ID | Result |\n| --- | --- |\n| A1 | passed |\n';

function stateFixture({ archived = false } = {}) {
  return `schema: comet.native.v4
name: order
phase: ${archived ? 'archive' : 'verify'}
status: ${archived ? 'done' : 'active'}
state_version: 3
created_at: 2026-12-01T02:00:00.000Z
acceptance:
  - id: A1
    source: brief.md
    text: Checkout works.
    result: passed
    reason:
      text: verified
verification_result: pass
verification_report: verification.md
archived: ${archived}
`;
}

// Mirrors the folded output of the `yaml` serializer Comet 0.5.7 uses (80-column
// folding onto indented continuation lines) for long plain and quoted scalars.
const FOLDED_STATE = `schema: comet.native.v4
name: order
phase: verify
status: active
state_version: 7
created_at: 2026-12-01T02:00:00.000Z
owner: chen
workspace:
  isolation: worktree
  change_branch: comet/order
  target_branch: main
  finish: merge
acceptance:
  - id: A1
    source: brief.md
    text: Checkout completes for a guest shopper when the cart contains a physical
      item and a digital gift card in the same order.
    result: passed
    reason:
      text: Verified manually in the staging environment with a guest account and a
        mixed cart.
  - id: A2
    source: brief.md
    text: The order confirmation screen shows the estimated delivery window for
      every physical item.
    result: pending
    reason: null
verification:
  result: pass
  verdict: accepted
  assurance: manual
  summary: All acceptance examples were exercised against the staging build.
  completed_at: 2026-12-03T01:00:00.000Z
blocked_reason: null
`;

async function nativeFixture({
  archived = false,
  artifactRoot = 'docs',
  stateText,
  briefText = BRIEF,
  verificationText,
  childrenText,
  configText,
} = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-wf-'));
  const dirName = archived ? '2026-12-02-order' : 'order';
  const base = path.join(root, artifactRoot, 'comet', archived ? 'archive' : 'changes', dirName);
  await mkdir(path.join(base, 'specs/order'), { recursive: true });
  await mkdir(path.join(root, '.comet'), { recursive: true });
  await writeFile(
    path.join(root, '.comet/config.yaml'),
    configText ?? `schema: comet.project.v1\nnative:\n  artifact_root: ${artifactRoot}\n`,
  );
  await writeFile(path.join(base, 'brief.md'), briefText);
  await writeFile(path.join(base, 'specs/order/spec.md'), '# Order\n\n## Requirements\n\n### Requirement: Checkout\n\nCheckout SHALL work.\n');
  await writeFile(path.join(base, 'comet-state.yaml'), stateText ?? stateFixture({ archived }));
  if (verificationText !== null) await writeFile(path.join(base, 'verification.md'), verificationText ?? VERIFICATION);
  if (childrenText != null) await writeFile(path.join(base, 'children.yaml'), childrenText);
  return { root, base };
}

test('native active change exposes acceptance progress and artifacts', async (t) => {
  const { root } = await nativeFixture();
  t.after(() => rm(root, { recursive: true, force: true }));
  const catalog = await scanWorkflows(root, { projectId: 'acme', now: NOW });
  assert.equal(catalog.detected, true);
  assert.equal(catalog.changes.length, 1);
  const change = catalog.changes[0];
  assert.equal(change.workflow, 'native');
  assert.equal(change.name, 'order');
  assert.equal(change.status, 'active');
  assert.equal(change.progress, 100);
  assert.equal(change.acceptance.passed, 1);
  assert.equal(change.acceptance.total, 1);
  assert.equal(change.verification.result, 'pass');
  assert.ok(change.artifacts.some((item) => item.key === 'brief' && item.exists));
  assert.ok(change.artifacts.some((item) => item.key === 'verification' && item.exists));
});

test('native archived change uses archive date and 100% progress', async (t) => {
  const { root } = await nativeFixture({ archived: true });
  t.after(() => rm(root, { recursive: true, force: true }));
  const catalog = await scanWorkflows(root, { projectId: 'acme', now: NOW });
  const change = catalog.changes[0];
  assert.equal(change.status, 'archived');
  assert.equal(change.progress, 100);
  assert.equal(change.archivedAt.slice(0, 10), '2026-12-02');
  assert.equal(change.completedAt.slice(0, 10), '2026-12-02');
});

test('metrics compute month deltas and cycle days', () => {
  const changes = [
    { key: 'a', status: 'archived', createdAt: '2026-11-20T00:00:00.000Z', completedAt: '2026-12-02T00:00:00.000Z', acceptance: { total: 2, passed: 2 } },
    { key: 'b', status: 'active', createdAt: '2026-12-01T00:00:00.000Z', completedAt: null, acceptance: { total: 4, passed: 1 } },
  ];
  const metrics = buildWorkflowMetrics(changes, NOW);
  assert.equal(metrics.active, 1);
  assert.equal(metrics.startedThisMonth, 1);
  assert.equal(metrics.completedThisMonth, 1);
  assert.equal(metrics.netThisMonth, 0);
  assert.equal(metrics.avgCycleDays, 12);
  assert.equal(metrics.months.length, 6);
});

test('native honors configured artifact_root', async (t) => {
  const { root } = await nativeFixture({ artifactRoot: 'specs-root' });
  t.after(() => rm(root, { recursive: true, force: true }));
  const catalog = await scanWorkflows(root, { projectId: 'acme', now: NOW });
  assert.equal(catalog.detected, true);
  assert.equal(catalog.changes.length, 1);
  assert.equal(catalog.changes[0].name, 'order');
  assert.equal(catalog.sources[0].root, 'specs-root/comet');
});

test('invalid comet-state degrades the change to invalid without dropping it', async (t) => {
  const { root } = await nativeFixture({
    stateText: 'phase: verify\nstatus: active\nacceptance:\n  - id: A1\n   source: brief.md\n',
  });
  t.after(() => rm(root, { recursive: true, force: true }));
  const catalog = await scanWorkflows(root, { projectId: 'acme', now: NOW });
  assert.equal(catalog.changes.length, 1);
  assert.equal(catalog.changes[0].status, 'invalid');
  assert.ok(catalog.changes[0].warnings.length >= 1);
});

test('stable ids survive archiving and requirement ids fit the platform column', async (t) => {
  const active = await nativeFixture();
  const archived = await nativeFixture({ archived: true });
  t.after(() => Promise.all([
    rm(active.root, { recursive: true, force: true }),
    rm(archived.root, { recursive: true, force: true }),
  ]));
  const activeCatalog = await scanWorkflows(active.root, { projectId: 'acme', now: NOW });
  const archivedCatalog = await scanWorkflows(archived.root, { projectId: 'acme', now: NOW });
  const activeChange = activeCatalog.changes[0];
  const archivedChange = archivedCatalog.changes[0];
  assert.match(activeChange.key, /^wf_[0-9a-f]{24}$/);
  assert.equal(activeChange.key, archivedChange.key);
  assert.equal(activeChange.key, stableChangeKey({ workflow: 'native', name: 'order', createdAt: activeChange.createdAt }));
  assert.equal(activeChange.requirementId, requirementIdFor('acme', activeChange.key));
  assert.equal(activeChange.requirementId.length, 32);
  assert.match(activeChange.requirementId, /^WF-[0-9a-f]{29}$/);
});

test('canonicalSourcePath collapses archive prefixes and keeps roots distinct', () => {
  assert.equal(canonicalSourcePath('docs/openspec/changes/archive/2026-12-02-order'), 'docs/openspec/changes/order');
  assert.equal(canonicalSourcePath('openspec/changes/archive/2026-12-02-order'), 'openspec/changes/order');
  assert.equal(canonicalSourcePath('docs/comet/archive/2026-12-02-order'), 'docs/comet/changes/order');
  assert.equal(canonicalSourcePath('docs/comet/archive/order'), 'docs/comet/changes/order');
  assert.equal(canonicalSourcePath('docs/comet/changes/order'), 'docs/comet/changes/order');
  assert.notEqual(
    canonicalSourcePath('openspec/changes/order'),
    canonicalSourcePath('docs/openspec/changes/order'),
  );
});

test('timestamp-less native active and archived changes share a stable key', async (t) => {
  const stateless = 'schema: comet.native.v4\nname: order\nphase: verify\nstatus: active\nacceptance:\n  - id: A1\n    text: Checkout works.\n    result: passed\n';
  const active = await nativeFixture({ stateText: stateless });
  const archived = await nativeFixture({ archived: true, stateText: stateless });
  t.after(() => Promise.all([
    rm(active.root, { recursive: true, force: true }),
    rm(archived.root, { recursive: true, force: true }),
  ]));
  const activeChange = (await scanWorkflows(active.root, { projectId: 'acme', now: NOW })).changes[0];
  const archivedChange = (await scanWorkflows(archived.root, { projectId: 'acme', now: NOW })).changes[0];
  assert.equal(activeChange.createdAt, null);
  assert.equal(archivedChange.createdAt, null);
  assert.equal(activeChange.status, 'active');
  assert.equal(archivedChange.status, 'archived');
  assert.equal(activeChange.key, archivedChange.key);
  assert.equal(activeChange.key, stableChangeKey({
    workflow: 'native',
    name: 'order',
    createdAt: null,
    sourcePath: 'docs/comet/archive/2026-12-02-order',
  }));
});

test('readWorkflowChange returns acceptance details for a native change', async (t) => {
  const { root } = await nativeFixture();
  t.after(() => rm(root, { recursive: true, force: true }));
  const catalog = await scanWorkflows(root, { projectId: 'acme', now: NOW });
  const detail = await readWorkflowChange(root, catalog.changes[0].id, { projectId: 'acme', now: NOW });
  assert.equal(detail.change.name, 'order');
  assert.equal(detail.acceptance.length, 1);
  assert.equal(detail.acceptance[0].id, 'A1');
  assert.equal(detail.acceptance[0].result, 'passed');
  assert.equal(await readWorkflowChange(root, 'native:missing', { now: NOW }), null);
});

test('empty metrics keep nulls instead of fabricating dates', () => {
  const metrics = buildWorkflowMetrics([], NOW);
  assert.equal(metrics.active, 0);
  assert.equal(metrics.archived, 0);
  assert.equal(metrics.startedThisMonth, 0);
  assert.equal(metrics.completedThisMonth, 0);
  assert.equal(metrics.netThisMonth, 0);
  assert.equal(metrics.avgCycleDays, null);
  assert.equal(metrics.medianCycleDays, null);
  assert.equal(metrics.acceptanceRate, null);
  assert.equal(metrics.onTimeRate, null);
  assert.equal(metrics.months.length, 6);
});

test('parseNativeState returns empty values and warnings for malformed state', () => {
  const parsed = parseNativeState('bare text without yaml');
  assert.deepEqual(parsed.values, {});
  assert.deepEqual(parsed.acceptance, []);
  assert.equal(parsed.warnings.length, 1);
});

test('folded YAML continuation lines keep full scalar text without warnings', async (t) => {
  const { root } = await nativeFixture({ stateText: FOLDED_STATE });
  t.after(() => rm(root, { recursive: true, force: true }));
  const catalog = await scanWorkflows(root, { projectId: 'acme', now: NOW });
  const change = catalog.changes[0];
  assert.deepEqual(change.warnings, []);
  assert.equal(change.status, 'active');
  assert.equal(change.tasks, null);
  assert.equal(change.createdAt, '2026-12-01T02:00:00.000Z');
  assert.equal(change.acceptance.total, 2);
  assert.equal(change.acceptance.passed, 1);
  assert.equal(change.progress, 50);

  const detail = await readWorkflowChange(root, change.id, { projectId: 'acme', now: NOW });
  assert.equal(
    detail.acceptance[0].text,
    'Checkout completes for a guest shopper when the cart contains a physical item and a digital gift card in the same order.',
  );
  assert.equal(
    detail.acceptance[0].reason,
    'Verified manually in the staging environment with a guest account and a mixed cart.',
  );
  assert.equal(detail.acceptance[1].reason, null);
});

test('native model reads folded verification, workspace, owner and estimated finish', async (t) => {
  const { root } = await nativeFixture({ stateText: FOLDED_STATE });
  t.after(() => rm(root, { recursive: true, force: true }));
  const catalog = await scanWorkflows(root, { projectId: 'acme', now: NOW });
  const change = catalog.changes[0];
  assert.equal(change.owner, 'chen');
  assert.deepEqual(change.workspace, {
    isolation: 'worktree',
    change_branch: 'comet/order',
    target_branch: 'main',
    finish: 'merge',
  });
  assert.deepEqual(change.verification, {
    result: 'pass',
    verdict: 'accepted',
    assurance: 'manual',
    summary: 'All acceptance examples were exercised against the staging build.',
    completedAt: '2026-12-03T01:00:00.000Z',
    checks: [],
    reportedChecks: [],
  });
  assert.equal(change.estimatedFinishAt, '2026-12-05T06:00:00.000Z');
  assert.equal(change.targetAt, null);
  assert.equal(change.title, 'Ship checkout.');
  assert.equal(change.specs.length, 1);
  assert.deepEqual(
    { capability: change.specs[0].capability, title: change.specs[0].title, path: change.specs[0].path },
    { capability: 'order', title: 'Checkout', path: 'docs/comet/changes/order/specs/order/spec.md' },
  );
});

test('native prefers brief Outcome paragraph for title and summary', async (t) => {
  const { root } = await nativeFixture({
    briefText: '# Outcome\n\nShip a guest checkout experience that keeps delivery estimates visible while the shopper pays without creating an account.\n\n# Acceptance examples\n\n- Checkout works.\n',
    stateText: FOLDED_STATE,
  });
  t.after(() => rm(root, { recursive: true, force: true }));
  const change = (await scanWorkflows(root, { now: NOW })).changes[0];
  const paragraph = 'Ship a guest checkout experience that keeps delivery estimates visible while the shopper pays without creating an account.';
  assert.equal(change.title, paragraph);
  assert.equal(change.summary, paragraph);
});

test('native reads children.yaml when present', async (t) => {
  const { root } = await nativeFixture({
    stateText: FOLDED_STATE,
    childrenText: 'schema: comet.native.children.v2\nchildren:\n  - name: alpha\n    depends_on: []\n    covers: [A1]\n',
  });
  t.after(() => rm(root, { recursive: true, force: true }));
  const change = (await scanWorkflows(root, { now: NOW })).changes[0];
  assert.deepEqual(change.children, [{ name: 'alpha', status: null, covers: ['A1'], dependsOn: [] }]);
});

test('native rejects artifact symlinks that escape the project root', async (t) => {
  const { root } = await nativeFixture();
  const outside = await mkdtemp(path.join(os.tmpdir(), 'arcvista-outside-'));
  t.after(() => Promise.all([
    rm(root, { recursive: true, force: true }),
    rm(outside, { recursive: true, force: true }),
  ]));
  const external = path.join(outside, 'brief.md');
  await writeFile(external, '# Outcome\n\nEscaped title\n');
  const briefPath = path.join(root, 'docs/comet/changes/order/brief.md');
  await rm(briefPath);
  await symlink(external, briefPath);

  const catalog = await scanWorkflows(root, { now: NOW });
  const change = catalog.changes[0];
  assert.notEqual(change.title, 'Escaped title');
  assert.equal(change.artifacts.find((item) => item.key === 'brief').exists, false);
  const warnings = [...catalog.warnings, ...change.warnings].join('\n');
  assert.match(warnings, /outside the project root/i);
});

test('missing and oversized state files produce distinct warnings', async (t) => {
  const missing = await nativeFixture();
  await rm(path.join(missing.base, 'comet-state.yaml'));
  const oversized = await nativeFixture({ stateText: `schema: comet.native.v4\nnotes: ${'x'.repeat(513 * 1024)}\n` });
  t.after(() => Promise.all([
    rm(missing.root, { recursive: true, force: true }),
    rm(oversized.root, { recursive: true, force: true }),
  ]));

  const missingChange = (await scanWorkflows(missing.root, { now: NOW })).changes[0];
  assert.equal(missingChange.status, 'invalid');
  assert.match(missingChange.warnings.join('\n'), /missing/i);

  const oversizedChange = (await scanWorkflows(oversized.root, { now: NOW })).changes[0];
  assert.equal(oversizedChange.status, 'invalid');
  assert.match(oversizedChange.warnings.join('\n'), /exceeds 512KB/i);
});

test('stable key and id survive moving the same change from changes to archive', async (t) => {
  const { root, base } = await nativeFixture();
  t.after(() => rm(root, { recursive: true, force: true }));
  const before = (await scanWorkflows(root, { projectId: 'acme', now: NOW })).changes[0];
  const archive = path.join(root, 'docs/comet/archive');
  await mkdir(archive, { recursive: true });
  await rename(base, path.join(archive, '2026-12-02-order'));
  const after = (await scanWorkflows(root, { projectId: 'acme', now: NOW })).changes[0];
  assert.equal(before.status, 'active');
  assert.equal(after.status, 'archived');
  assert.equal(after.key, before.key);
  assert.equal(after.id, before.id);
});

test('detected is false when only specs exist without any change', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-wf-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'docs/comet/specs/order'), { recursive: true });
  await mkdir(path.join(root, '.comet'), { recursive: true });
  await writeFile(path.join(root, '.comet/config.yaml'), 'schema: comet.project.v1\nnative:\n  artifact_root: docs\n');
  const catalog = await scanWorkflows(root, { now: NOW });
  assert.equal(catalog.detected, false);
  assert.equal(catalog.changes.length, 0);
  assert.equal(catalog.sources[0].detected, true);
});

test('metrics aggregate months in Asia/Shanghai and accept blockedReason', () => {
  const changes = [
    { key: 'dec', status: 'archived', createdAt: '2026-11-01T00:00:00.000Z', completedAt: '2026-11-30T16:00:00.000Z', acceptance: { total: 1, passed: 1 } },
    { key: 'nov', status: 'archived', createdAt: '2026-11-01T00:00:00.000Z', completedAt: '2026-11-30T15:00:00.000Z', acceptance: { total: 1, passed: 1 } },
    { key: 'blocked', status: 'active', createdAt: '2026-12-01T00:00:00.000Z', blockedReason: 'Waiting on the payments API' },
  ];
  const metrics = buildWorkflowMetrics(changes, NOW);
  assert.equal(metrics.completedThisMonth, 1);
  assert.equal(metrics.previousMonth.completed, 1);
  assert.equal(metrics.months.find((month) => month.month === '2026-12').completed, 1);
  assert.equal(metrics.months.find((month) => month.month === '2026-11').completed, 1);
  assert.equal(metrics.blocked, 1);
});

test('native state exposes verification checks and execution history', () => {
  const state = parseNativeState(`schema: comet.native.v4
name: proof
phase: archive
status: done
verification:
  result: pass
  verdict: pass
  assurance: skill-coordinated
  checks:
    - id: build
      name:
        text: Build
      status: passed
      exit_code: 0
      duration_ms: 1200
  completed_at: 2026-12-03T03:00:00.000Z
history:
  - goal_cycle: 1
    iteration: 1
    attempt: 1
    outcome: fail
    unresolved_ids: [A1]
    summary:
      text: first pass failed
    completed_at: 2026-12-03T01:00:00.000Z
  - goal_cycle: 1
    iteration: 2
    attempt: 1
    outcome: pass
    unresolved_ids: []
    summary:
      text: second pass passed
    completed_at: 2026-12-03T03:00:00.000Z
`);
  assert.equal(state.warnings.length, 0);
  assert.equal(state.values.verification.checks[0].name, 'Build');
  assert.equal(state.values.verification.checks[0].exitCode, 0);
  assert.equal(state.history.length, 2);
  assert.equal(state.history[0].outcome, 'fail');
  assert.deepEqual(state.history[0].unresolvedIds, ['A1']);
  assert.equal(state.history[1].summary, 'second pass passed');
});
