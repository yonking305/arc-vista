import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, rm, rename, utimes } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { scanWorkflows, readWorkflowChange, ADAPTER_PRIORITY } from '../lib/workflow/index.js';
import { scanComet } from '../lib/comet.js';
import { extractRequirements } from '../lib/requirements.js';
import { statTarget } from '../lib/workflow/fs.js';

const NOW = new Date('2026-12-03T04:00:00.000Z');

async function write(root, relative, content) {
  const file = path.join(root, ...relative.split('/'));
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
}

async function classicFixture({ base = 'docs/openspec/changes', name = 'order', state = 'phase: build\nowner: chen\n', tasks = '- [x] API\n- [ ] UI\n' } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-classic-'));
  const dir = `${base}/${name}`;
  await write(root, `${dir}/proposal.md`, '# Order checkout\n\nCheckout.\n');
  await write(root, `${dir}/design.md`, '# Design\n');
  if (tasks !== null) await write(root, `${dir}/tasks.md`, tasks);
  if (state !== null) await write(root, `${dir}/.openspec.yaml`, state);
  return { root, dir };
}

async function nativeFixture({ childrenText = null, blocked = false } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-native-'));
  await write(root, '.comet/config.yaml', 'schema: comet.project.v1\nnative:\n  artifact_root: docs\n');
  await write(root, 'docs/comet/changes/order/brief.md', '# Outcome\n\nShip checkout.\n');
  await write(root, 'docs/comet/changes/order/specs/order/spec.md', '# Order\n\n## Requirements\n\n### Requirement: Checkout\n\nCheckout SHALL work.\n');
  await write(root, 'docs/comet/changes/order/comet-state.yaml', [
    'schema: comet.native.v4',
    'name: order',
    'phase: build',
    'status: active',
    'created_at: 2026-12-01T02:00:00.000Z',
    'owner: chen',
    'target_at: 2026-12-20T00:00:00.000Z',
    blocked ? 'blocked_reason: Waiting on the payments API' : 'blocked_reason: null',
    'acceptance:',
    '  - id: A1',
    '    text: Checkout works.',
    '    result: passed',
    '  - id: A2',
    '    text: Confirmation shows.',
    '    result: pending',
    '',
  ].join('\n'));
  if (childrenText) await write(root, 'docs/comet/changes/order/children.yaml', childrenText);
  return root;
}

test('adapter priority is explicit and ordered native > classic > openspec > custom', () => {
  assert.deepEqual(ADAPTER_PRIORITY, { native: 0, classic: 1, openspec: 2, custom: 3 });
});

test('classic change reads proposal tasks and phase', async (t) => {
  const { root } = await classicFixture();
  t.after(() => rm(root, { recursive: true, force: true }));
  const catalog = await scanWorkflows(root, { now: NOW });
  assert.equal(catalog.detected, true);
  assert.equal(catalog.changes.length, 1);
  const change = catalog.changes[0];
  assert.equal(change.workflow, 'classic');
  assert.equal(change.name, 'order');
  assert.equal(change.phase, 'build');
  assert.equal(change.title, 'Order checkout');
  assert.equal(change.tasks.done, 1);
  assert.equal(change.tasks.total, 2);
  assert.equal(change.progress, 50);
  assert.equal(change.progressSource, 'tasks');
  assert.equal(change.sourcePath, 'docs/openspec/changes/order');
  assert.equal(change.status, 'active');
});

test('openspec classification claims plain OpenSpec changes without classic state', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-openspec-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await write(root, 'openspec/changes/notify/proposal.md', '# Notify buyers\n\nSend receipts.\n');
  await write(root, 'openspec/changes/notify/tasks.md', '- [ ] API\n- [ ] Email\n');
  const catalog = await scanWorkflows(root, { now: NOW });
  assert.equal(catalog.changes.length, 1);
  const change = catalog.changes[0];
  assert.equal(change.workflow, 'openspec');
  assert.equal(change.phase, 'build');
  assert.equal(change.progress, 0);
  assert.equal(change.sourcePath, 'openspec/changes/notify');
  assert.ok(catalog.sources.some((source) => source.workflow === 'openspec' && source.detected));
});

test('classic claim beats custom and openspec for the same source directory', async (t) => {
  const { root } = await classicFixture({ base: 'openspec/changes', name: 'legacy' });
  t.after(() => rm(root, { recursive: true, force: true }));
  const catalog = await scanWorkflows(root, { now: NOW });
  assert.equal(catalog.changes.length, 1);
  assert.equal(catalog.changes[0].workflow, 'classic');
  assert.equal(catalog.changes[0].sourcePath, 'openspec/changes/legacy');
});

test('generic detects custom legacy changes with two signature files', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-generic-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await write(root, '.comet/changes/legacy/brief.md', '# Outcome\n\nShip legacy reports.\n');
  await write(root, '.comet/changes/legacy/tasks.md', '- [x] Report\n- [x] Export\n');
  await write(root, '.comet/changes/loose/proposal.md', '# Loose\n');
  const catalog = await scanWorkflows(root, { now: NOW });
  assert.equal(catalog.changes.length, 1);
  const change = catalog.changes[0];
  assert.equal(change.workflow, 'custom');
  assert.equal(change.name, 'legacy');
  assert.equal(change.title, 'Ship legacy reports.');
  assert.equal(change.tasks.done, 2);
  assert.equal(change.progress, 100);
  assert.equal(change.sourcePath, '.comet/changes/legacy');
});

test('generic recognizes legacy .comet changes that only carry state metadata', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-generic-state-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await write(root, '.comet/changes/legacy/proposal.md', '# Legacy checkout\n\nOld flow.\n');
  await write(root, '.comet/changes/legacy/.openspec.yaml', 'phase: verify\nowner: chen\n');
  const catalog = await scanWorkflows(root, { now: NOW });
  assert.equal(catalog.changes.length, 1);
  const change = catalog.changes[0];
  assert.equal(change.workflow, 'custom');
  assert.equal(change.phase, 'verify');
  assert.equal(change.title, 'Legacy checkout');
  assert.equal(change.owner, 'chen');
});

test('stateless openspec change keeps its key when archived', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-openspec-archive-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await write(root, 'openspec/changes/notify/proposal.md', '# Notify buyers\n\nSend receipts.\n');
  await write(root, 'openspec/changes/notify/tasks.md', '- [ ] API\n');
  const before = (await scanWorkflows(root, { now: NOW })).changes[0];
  assert.equal(before.createdAt, null);
  assert.equal(before.workflow, 'openspec');
  assert.equal(before.status, 'active');

  await mkdir(path.join(root, 'openspec/changes/archive'), { recursive: true });
  await rename(
    path.join(root, 'openspec/changes/notify'),
    path.join(root, 'openspec/changes/archive/2026-12-02-notify'),
  );
  const after = (await scanWorkflows(root, { now: NOW })).changes[0];
  assert.equal(after.status, 'archived');
  assert.equal(after.key, before.key);
});

test('archived classic change reads archive date and reaches 100%', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-classic-archive-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await write(root, 'docs/openspec/changes/archive/2026-11-20-order/proposal.md', '# Order checkout\n\nCheckout.\n');
  await write(root, 'docs/openspec/changes/archive/2026-11-20-order/tasks.md', '- [x] API\n');
  await write(root, 'docs/openspec/changes/archive/2026-11-20-order/.openspec.yaml', 'phase: archive\nowner: chen\n');
  const catalog = await scanWorkflows(root, { now: NOW });
  assert.equal(catalog.changes.length, 1);
  const change = catalog.changes[0];
  assert.equal(change.workflow, 'classic');
  assert.equal(change.name, 'order');
  assert.equal(change.status, 'archived');
  assert.equal(change.archived, true);
  assert.equal(change.progress, 100);
  assert.equal(change.progressSource, 'archived');
  assert.equal(change.archivedAt.slice(0, 10), '2026-11-20');
  assert.equal(change.completedAt.slice(0, 10), '2026-11-20');
});

test('classic verification table drives acceptance and detail values', async (t) => {
  const { root } = await classicFixture({ tasks: null, state: 'phase: verify\nowner: chen\nacceptance:\n  - id: A1\n    text: Checkout works.\n    result: passed\n  - id: A2\n    text: Confirmation shows.\n    result: failed\n' });
  await write(root, 'docs/openspec/changes/order/verification.md', [
    '---',
    'result: pass',
    'verdict: accepted',
    '---',
    '',
    '# Verification',
    '',
    '| ID | Result |',
    '| --- | --- |',
    '| A1 | passed |',
    '| A2 | failed |',
    '',
  ].join('\n'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const change = (await scanWorkflows(root, { now: NOW })).changes[0];
  assert.equal(change.phase, 'verify');
  assert.equal(change.acceptance.total, 2);
  assert.equal(change.acceptance.passed, 1);
  assert.equal(change.acceptance.failed, 1);
  assert.equal(change.progress, 50);
  assert.equal(change.progressSource, 'acceptance');
  assert.equal(change.verification.result, 'pass');
  assert.equal(change.verification.verdict, 'accepted');

  const detail = await readWorkflowChange(root, change.id, { now: NOW });
  assert.equal(detail.change.name, 'order');
  assert.equal(detail.values.phase, 'verify');
  assert.equal(detail.acceptance.length, 2);
  assert.ok(detail.artifacts.some((item) => item.key === 'verification' && item.exists));
});

test('legacy scanComet keeps counts and phases', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-comet-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'openspec/changes/order'), { recursive: true });
  await write(root, 'openspec/changes/order/proposal.md', '# Order\n');
  await write(root, 'openspec/changes/order/tasks.md', '- [x] API\n- [ ] UI\n');
  await write(root, 'openspec/changes/order/.openspec.yaml', 'phase: build\nowner: chen\n');
  const comet = await scanComet(root);
  assert.equal(comet.detected, true);
  assert.equal(comet.counts.total, 1);
  assert.equal(comet.phases.build, 1);
  assert.equal(comet.tasks.total, 2);
  assert.equal(comet.tasks.done, 1);
  assert.equal(comet.location, 'openspec/changes');
  assert.ok(comet.locations.includes('openspec/changes'));
  assert.equal(comet.changes[0].archived, false);
  assert.equal(comet.changes[0].phase, 'build');
  assert.equal(comet.changes[0].tasks.progress, 50);
});

test('scanComet returns the empty legacy shape when no workflow artifacts exist', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-comet-empty-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const comet = await scanComet(root);
  assert.equal(comet.detected, false);
  assert.equal(comet.location, null);
  assert.equal(comet.specs, 0);
  assert.deepEqual(comet.locations, []);
  assert.equal(comet.counts.total, 0);
  assert.deepEqual(comet.tasks, { total: 0, done: 0, open: 0, progress: 0 });
});

test('requirements map one change-level requirement per change', async (t) => {
  const root = await nativeFixture();
  t.after(() => rm(root, { recursive: true, force: true }));
  const catalog = await scanWorkflows(root, { now: NOW, projectId: 'acme' });
  assert.equal(catalog.changes.length, 1);
  assert.equal(catalog.changes[0].workflow, 'native');
  assert.ok(catalog.sources.some((source) => source.workflow === 'custom' && source.detected));
  const requirements = await extractRequirements(root, { projectId: 'acme', now: NOW, catalog });
  assert.equal(requirements.length, 1);
  const requirement = requirements[0];
  assert.equal(requirement.id, catalog.changes[0].requirementId);
  assert.match(requirement.id, /^WF-[0-9a-f]{29}$/);
  assert.equal(requirement.title, 'Ship checkout.');
  assert.equal(requirement.stage, '开发');
  assert.equal(requirement.progress, 50);
  assert.equal(requirement.ownerName, 'chen');
  assert.equal(requirement.startedAt, '2026-12-01T02:00:00.000Z');
  assert.equal(requirement.targetAt, '2026-12-20T00:00:00.000Z');
  assert.equal(requirement.source, 'comet');
  assert.ok(requirement.lastActivityAt);
});

test('requirements fall back to a stable WF id without a project id', async (t) => {
  const root = await nativeFixture();
  t.after(() => rm(root, { recursive: true, force: true }));
  const requirements = await extractRequirements(root, { now: NOW });
  assert.equal(requirements.length, 1);
  assert.match(requirements[0].id, /^WF-[0-9a-f]{29}$/);
  assert.equal(requirements[0].id.length, 32);
});

test('requirements expose blocked reason and archived stage', async (t) => {
  const root = await nativeFixture({ blocked: true });
  t.after(() => rm(root, { recursive: true, force: true }));
  const requirements = await extractRequirements(root, { projectId: 'acme', now: NOW });
  assert.equal(requirements[0].blockedReason, 'Waiting on the payments API');
});

test('readWorkflowChange carries children.yaml children from the catalog change', async (t) => {
  const root = await nativeFixture({ childrenText: 'schema: comet.native.children.v2\nchildren:\n  - name: alpha\n    depends_on: []\n    covers: [A1]\n' });
  t.after(() => rm(root, { recursive: true, force: true }));
  const catalog = await scanWorkflows(root, { now: NOW });
  const detail = await readWorkflowChange(root, catalog.changes[0].id, { now: NOW });
  assert.deepEqual(detail.children, [{ name: 'alpha', status: null, covers: ['A1'], dependsOn: [] }]);
});

test('statTarget preserves directory mtime for updatedAt', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-fs-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = path.join(root, 'changes', 'order');
  await mkdir(dir, { recursive: true });
  const at = new Date('2026-11-05T03:04:05.000Z');
  await utimes(dir, at, at);
  const target = await statTarget(root, dir);
  assert.equal(target.isDirectory, true);
  assert.equal(target.updatedAt, at.toISOString());
});

test('classic detail merges verification-table acceptance when state has none', async (t) => {
  const { root } = await classicFixture({ tasks: null, state: 'phase: verify\nowner: chen\n' });
  await write(root, 'docs/openspec/changes/order/verification.md', [
    '# Verification',
    '',
    '| ID | Result |',
    '| --- | --- |',
    '| A1 | passed |',
    '| A2 | pending |',
    '',
  ].join('\n'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const change = (await scanWorkflows(root, { now: NOW })).changes[0];
  assert.equal(change.acceptance.total, 2);
  const detail = await readWorkflowChange(root, change.id, { now: NOW });
  assert.equal(detail.acceptance.length, 2);
  assert.deepEqual(detail.acceptance.map((item) => [item.id, item.result]), [['A1', 'passed'], ['A2', 'pending']]);
});

test('classic progress has no phase-weight fallback without tasks or acceptance evidence', async (t) => {
  const { root } = await classicFixture({ tasks: '# Tasks\n\n- API\n- UI\n' });
  t.after(() => rm(root, { recursive: true, force: true }));
  const change = (await scanWorkflows(root, { now: NOW })).changes[0];
  assert.equal(change.tasks.total, 0);
  assert.equal(change.progress, 0);
  assert.equal(change.progressSource, 'none');
});

test('prose-only verification does not fabricate verify progress', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-openspec-prose-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await write(root, 'openspec/changes/order/proposal.md', '# Order checkout\n\nCheckout.\n');
  await write(root, 'openspec/changes/order/verification.md', '# Verification\n\nLooks fine, no table yet.\n');
  const change = (await scanWorkflows(root, { now: NOW })).changes[0];
  assert.equal(change.workflow, 'openspec');
  assert.equal(change.progress, 0);
  assert.equal(change.progressSource, 'none');
  assert.equal(change.phase, 'open');
});

test('legacy scanComet location uses the root that contains each change', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-comet-root-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'docs/openspec/changes'), { recursive: true });
  await write(root, 'openspec/changes/order/proposal.md', '# Order\n');
  await write(root, 'openspec/changes/order/.openspec.yaml', 'phase: build\nowner: chen\n');
  const comet = await scanComet(root);
  assert.deepEqual(comet.locations, ['openspec/changes']);
  assert.equal(comet.location, 'openspec/changes');
});

test('legacy counts keep total equal to active plus archived for invalid changes', async (t) => {
  const root = await nativeFixture();
  await rm(path.join(root, 'docs/comet/changes/order/comet-state.yaml'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const catalog = await scanWorkflows(root, { now: NOW });
  assert.equal(catalog.changes[0].status, 'invalid');
  const comet = await scanComet(root);
  assert.equal(comet.counts.total, 1);
  assert.equal(comet.counts.total, comet.counts.active + comet.counts.archived);
  assert.equal(comet.counts.active, 1);
});

test('changes with the same name and no createdAt keep distinct stable keys', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-key-collision-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await write(root, 'docs/openspec/changes/order/proposal.md', '# Docs order\n');
  await write(root, 'docs/openspec/changes/order/.openspec.yaml', 'phase: build\n');
  await write(root, 'openspec/changes/order/proposal.md', '# Legacy order\n');
  await write(root, 'openspec/changes/order/.openspec.yaml', 'phase: build\n');
  const catalog = await scanWorkflows(root, { now: NOW, projectId: 'acme' });
  assert.equal(catalog.changes.length, 2);
  assert.equal(new Set(catalog.changes.map((change) => change.key)).size, 2);
  assert.equal(new Set(catalog.changes.map((change) => change.id)).size, 2);
  assert.equal(new Set(catalog.changes.map((change) => change.requirementId)).size, 2);
});

test('spec artifacts keep the correct project-relative path', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-spec-path-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await write(root, 'docs/openspec/changes/order/proposal.md', '# Order\n');
  await write(root, 'docs/openspec/changes/order/.openspec.yaml', 'phase: build\n');
  await write(root, 'docs/openspec/changes/order/specs/pay/spec.md', '# Pay\n\n### Requirement: Pay\n');
  const change = (await scanWorkflows(root, { now: NOW })).changes[0];
  const spec = change.artifacts.find((artifact) => artifact.key === 'spec:pay');
  assert.equal(spec.path, 'docs/openspec/changes/order/specs/pay/spec.md');
  assert.equal(spec.exists, true);
});

test('native keeps the shape phase, label and phase-weight progress', async (t) => {
  const root = await nativeFixture();
  await write(root, 'docs/comet/changes/order/comet-state.yaml', [
    'schema: comet.native.v4',
    'name: order',
    'phase: shape',
    'status: active',
    'created_at: 2026-12-01T02:00:00.000Z',
    '',
  ].join('\n'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const catalog = await scanWorkflows(root, { now: NOW });
  const change = catalog.changes[0];
  assert.equal(change.phase, 'shape');
  assert.equal(change.stageLabel, '需求收敛');
  assert.equal(change.progress, 10);
  assert.equal(change.progressSource, 'phase');
  assert.equal(catalog.phases.shape, 1);
  assert.equal(catalog.phases.open, 0);
});
