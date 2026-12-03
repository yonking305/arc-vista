import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { scanWorkflows, readWorkflowChange } from '../lib/workflow/index.js';
import { buildWorkflowMetrics } from '../lib/workflow/metrics.js';
import { parseNativeState } from '../lib/workflow/state.js';
import { stableChangeKey, requirementIdFor } from '../lib/workflow/ids.js';

const NOW = new Date('2026-12-03T04:00:00.000Z');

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

async function nativeFixture({ archived = false, artifactRoot = 'docs', stateText } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-wf-'));
  const dirName = archived ? '2026-12-02-order' : 'order';
  const base = path.join(root, artifactRoot, 'comet', archived ? 'archive' : 'changes', dirName);
  await mkdir(path.join(base, 'specs/order'), { recursive: true });
  await mkdir(path.join(root, '.comet'), { recursive: true });
  await writeFile(path.join(root, '.comet/config.yaml'), `schema: comet.project.v1\nnative:\n  artifact_root: ${artifactRoot}\n`);
  await writeFile(path.join(base, 'brief.md'), '# Outcome\n\nShip checkout.\n\n# Acceptance examples\n\n- Checkout works.\n');
  await writeFile(path.join(base, 'specs/order/spec.md'), '# Order\n\n## Requirements\n\n### Requirement: Checkout\n\nCheckout SHALL work.\n');
  await writeFile(path.join(base, 'comet-state.yaml'), stateText ?? stateFixture({ archived }));
  await writeFile(path.join(base, 'verification.md'), '---\ngenerated_from_state_version: 3\n---\n\n# Verification\n\n## Acceptance\n\n| ID | Result |\n| --- | --- |\n| A1 | passed |\n');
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
