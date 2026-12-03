import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, stat, symlink, unlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ProjectRegistry } from '../lib/registry.js';
import { createArcVistaHandler } from '../lib/http.js';

const ASSETS_DIR = fileURLToPath(new URL('../docs/workflow-assets/', import.meta.url));

// Mirrors MarkdownLite's heading slug so TOC anchors can be checked without a browser.
function guideSlug(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[`*_~]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '') || 'section';
}

const BRIEF = '# Outcome\n\nShip checkout.\n';
const SPEC = '# Order\n\n## Requirements\n\n### Requirement: Checkout\n\nCheckout SHALL work for guests.\n';
const VERIFICATION = '---\nresult: pass\n---\n\n# Verification\n\nAll acceptance examples passed.\n';

function stateFixture() {
  return [
    'schema: comet.native.v4',
    'name: order',
    'phase: verify',
    'status: active',
    'state_version: 3',
    'created_at: 2026-12-01T02:00:00.000Z',
    'owner: chen',
    'run_checkpoint: super secret checkpoint body',
    'notes: secret notes body',
    'acceptance:',
    '  - id: A1',
    '    source: brief.md',
    '    text: Checkout works.',
    '    result: passed',
    '',
  ].join('\n');
}

function blockedStateFixture() {
  return [
    'schema: comet.native.v4',
    'name: order',
    'phase: verify',
    'status: blocked',
    'state_version: 3',
    'created_at: 2026-12-01T02:00:00.000Z',
    'owner: chen',
    'blockers:',
    '  - owner: payments-team',
    '    reason: Waiting on the payments API',
    '    acceptance_ids: [A1]',
    'acceptance:',
    '  - id: A1',
    '    source: brief.md',
    '    text: Checkout works.',
    '    result: pending',
    '',
  ].join('\n');
}

async function nativeFixture(t, { brief = BRIEF, spec = SPEC, state = stateFixture() } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-wf-api-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const base = path.join(root, 'docs/comet/changes/order');
  await mkdir(path.join(base, 'specs/order'), { recursive: true });
  await mkdir(path.join(root, '.comet'), { recursive: true });
  await writeFile(
    path.join(root, '.comet/config.yaml'),
    'schema: comet.project.v1\nnative:\n  artifact_root: docs\n',
  );
  await writeFile(path.join(base, 'brief.md'), brief);
  await writeFile(path.join(base, 'specs/order/spec.md'), spec);
  await writeFile(path.join(base, 'specs/order/delta.yaml'), 'operation: add\n');
  await writeFile(path.join(base, 'comet-state.yaml'), state);
  await writeFile(path.join(base, 'verification.md'), VERIFICATION);
  return root;
}

async function startApp(t, root) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-wf-api-data-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const registry = new ProjectRegistry(dataDir);
  await registry.add({ projectPath: root, name: 'acme' });
  const handler = createArcVistaHandler({ registry, llm: null, dataDir, picker: null });
  const server = createServer((req, res) => handler(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}/arcvista`;
}

test('workflow API returns live catalog, detail and guide', async (t) => {
  const root = await nativeFixture(t);
  const base = await startApp(t, root);

  const catalogResponse = await fetch(`${base}/api/projects/acme/workflow`);
  assert.equal(catalogResponse.status, 200);
  const catalog = await catalogResponse.json();
  assert.equal(catalog.ok, true);
  assert.match(catalog.generatedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(catalog.catalog.changes[0].name, 'order');
  assert.equal(catalog.guide.available, true);

  const changeId = catalog.catalog.changes[0].id;
  const detailResponse = await fetch(`${base}/api/projects/acme/workflow/change?id=${encodeURIComponent(changeId)}`);
  assert.equal(detailResponse.status, 200);
  const detail = await detailResponse.json();
  assert.equal(detail.ok, true);
  assert.match(detail.artifacts.find((item) => item.key === 'brief').content, /Ship checkout/);
  assert.match(detail.specs[0].content, /Checkout SHALL work/);
  assert.match(detail.verification.markdown, /All acceptance examples passed/);
  assert.equal(detail.verification.result, 'pass');

  const guideResponse = await fetch(`${base}/api/projects/acme/workflow/guide`);
  assert.equal(guideResponse.status, 200);
  const guide = await guideResponse.json();
  assert.match(guide.markdown, /SDD/);
  assert.match(guide.markdown, /Native/);
  assert.equal(guide.assetsBase, '/arcvista/api/projects/acme/workflow/assets');
});

test('native blockers populate blockedReason in the catalog, metrics and sync payload', async (t) => {
  const root = await nativeFixture(t, { state: blockedStateFixture() });
  await mkdir(path.join(root, '.arcvista/snapshots'), { recursive: true });
  await writeFile(
    path.join(root, '.arcvista/snapshots/v001.json'),
    JSON.stringify({ version: '#1', createdAt: '2026-12-03T00:00:00.000Z', payload: { requirements: [] } }),
  );
  const base = await startApp(t, root);

  const catalog = await fetch(`${base}/api/projects/acme/workflow`).then((response) => response.json());
  const change = catalog.catalog.changes[0];
  assert.equal(change.status, 'active');
  assert.equal(change.blockedReason, 'Waiting on the payments API');
  assert.equal(catalog.catalog.metrics.blocked, 1);

  let received = null;
  const platform = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      received = JSON.parse(body);
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise((resolve) => platform.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => platform.close(resolve)));

  const response = await fetch(`${base}/api/projects/acme/sync`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ platformUrl: `http://127.0.0.1:${platform.address().port}` }),
  });
  assert.equal(response.status, 200);
  assert.equal(received.workflow.changes[0].blockedReason, 'Waiting on the payments API');
});

test('workflow guide embeds diagrams and every referenced asset exists', async (t) => {
  const root = await nativeFixture(t);
  const base = await startApp(t, root);
  const guide = await fetch(`${base}/api/projects/acme/workflow/guide`).then((response) => response.json());
  assert.equal(guide.available, true);

  const references = [...guide.markdown.matchAll(/!\[([^\]]*)\]\((assets\/[^)\s]+)\)/g)];
  assert.ok(references.length >= 8, `expected at least 8 diagrams, got ${references.length}`);
  assert.ok(references.every((match) => match[1].trim().length > 0), 'every diagram needs alt text');
  assert.match(guide.markdown, /\| --- \| --- \|/, 'the guide uses pipe tables');

  const headingSlugs = new Set([...guide.markdown.matchAll(/^#{2,4}\s+(.+)$/gm)].map((match) => `av-md-${guideSlug(match[1])}`));
  const tocAnchors = [...guide.markdown.matchAll(/\]\(#(av-md-[^)]+)\)/g)].map((match) => match[1]);
  assert.ok(tocAnchors.length >= 10, `expected a table of contents, got ${tocAnchors.length} anchors`);
  for (const anchor of tocAnchors) {
    assert.ok(headingSlugs.has(anchor), `${anchor} must point at an existing heading`);
  }

  // Scope and ownership claims stay honest now that the platform is shipped.
  assert.match(guide.markdown, /workflow_changes/);
  assert.match(guide.markdown, /workflowSyncSummary/);
  assert.doesNotMatch(guide.markdown, /目标行为/);
  assert.match(guide.markdown, /snapshot\.payload\.workflow/);
  assert.match(guide.markdown, /不单独扫描/);
  assert.match(guide.markdown, /verification\.md[^\n]*Runtime 维护/);
  assert.match(guide.markdown, /capability-association\.yaml[^\n]*不解析也不展示/);
  assert.match(guide.markdown, /delta\.yaml[^\n]*不渲染/);

  for (const reference of new Set(references.map((match) => match[2]))) {
    const file = reference.slice('assets/'.length);
    const target = path.join(ASSETS_DIR, file);
    const info = await stat(target).catch(() => null);
    assert.ok(info?.isFile(), `${file} must exist under docs/workflow-assets`);
    const svg = await readFile(target, 'utf8');
    assert.match(svg, /<svg[\s>]/, `${file} must be a self-contained SVG`);
    assert.match(svg, /viewBox="0 0 (960 540|1200 720)"/, `${file} needs a supported viewBox`);

    const served = await fetch(`${base}/api/projects/acme/workflow/assets/${encodeURIComponent(file)}`);
    assert.equal(served.status, 200, `${file} must be served by the asset route`);
    assert.match(served.headers.get('content-type') || '', /^image\/svg\+xml/);
    assert.match(await served.text(), /<svg[\s>]/);
  }
});

test('workflow detail never exposes state content or parsed state values', async (t) => {
  const root = await nativeFixture(t);
  const base = await startApp(t, root);
  const catalog = await fetch(`${base}/api/projects/acme/workflow`).then((response) => response.json());
  const { id } = catalog.catalog.changes[0];
  const detail = await fetch(`${base}/api/projects/acme/workflow/change?id=${encodeURIComponent(id)}`).then((response) => response.json());

  const stateArtifact = detail.artifacts.find((item) => item.key === 'state');
  assert.ok(stateArtifact, 'state metadata stays available');
  assert.equal(stateArtifact.content, null);
  assert.equal(Object.hasOwn(detail, 'values'), false);
  assert.equal(detail.values, undefined);
  assert.ok(!JSON.stringify(detail).includes('super secret checkpoint body'));
  assert.ok(!JSON.stringify(detail).includes('secret notes body'));
  for (const artifact of detail.artifacts) {
    if (artifact.path.endsWith('comet-state.yaml')) assert.equal(artifact.content, null);
  }
});

test('workflow detail truncates previews over 256KB', async (t) => {
  const root = await nativeFixture(t, { brief: `# Outcome\n\n${'x'.repeat(256 * 1024 + 100)}` });
  const base = await startApp(t, root);
  const catalog = await fetch(`${base}/api/projects/acme/workflow`).then((response) => response.json());
  const { id } = catalog.catalog.changes[0];
  const detail = await fetch(`${base}/api/projects/acme/workflow/change?id=${encodeURIComponent(id)}`).then((response) => response.json());
  const brief = detail.artifacts.find((item) => item.key === 'brief');
  assert.equal(brief.truncated, true);
  assert.equal(brief.content.length, 256 * 1024);
});

test('workflow catalog is cached and refresh=1 bypasses the cache', async (t) => {
  const root = await nativeFixture(t);
  const base = await startApp(t, root);
  const first = await fetch(`${base}/api/projects/acme/workflow`).then((response) => response.json());
  assert.equal(first.catalog.changes[0].title, 'Ship checkout.');

  await writeFile(path.join(root, 'docs/comet/changes/order/brief.md'), '# Outcome\n\nRefund checkout.\n');
  const cached = await fetch(`${base}/api/projects/acme/workflow`).then((response) => response.json());
  assert.equal(cached.catalog.changes[0].title, 'Ship checkout.');

  const refreshed = await fetch(`${base}/api/projects/acme/workflow?refresh=1`).then((response) => response.json());
  assert.equal(refreshed.catalog.changes[0].title, 'Refund checkout.');
});

test('workflow asset route only serves allowlisted files inside the assets directory', async (t) => {
  const root = await nativeFixture(t);
  const base = await startApp(t, root);
  await mkdir(ASSETS_DIR, { recursive: true });

  const traversal = await fetch(`${base}/api/projects/acme/workflow/assets/..%2f..%2fpackage.json`);
  assert.equal(traversal.status, 404);
  const wrongExtension = await fetch(`${base}/api/projects/acme/workflow/assets/notes.txt`);
  assert.equal(wrongExtension.status, 404);

  const outside = path.join(os.tmpdir(), `arcvista-asset-outside-${process.pid}.txt`);
  const link = path.join(ASSETS_DIR, 'escape.svg');
  await writeFile(outside, 'outside');
  await symlink(outside, link);
  t.after(async () => {
    await unlink(link).catch(() => {});
    await rm(outside, { force: true });
  });
  const escaped = await fetch(`${base}/api/projects/acme/workflow/assets/escape.svg`);
  assert.equal(escaped.status, 404);

  const asset = path.join(ASSETS_DIR, 'workflow-api-test.svg');
  await writeFile(asset, '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  t.after(() => rm(asset, { force: true }));
  const served = await fetch(`${base}/api/projects/acme/workflow/assets/workflow-api-test.svg`);
  assert.equal(served.status, 200);
  assert.match(served.headers.get('content-type'), /^image\/svg\+xml/);
  assert.match(await served.text(), /<svg/);
});

test('sync sends the live workflow summary without document contents', async (t) => {
  const root = await nativeFixture(t);
  await mkdir(path.join(root, '.arcvista/snapshots'), { recursive: true });
  await writeFile(
    path.join(root, '.arcvista/snapshots/v001.json'),
    JSON.stringify({ version: '#1', createdAt: '2026-12-03T00:00:00.000Z', payload: { requirements: [] } }),
  );
  const base = await startApp(t, root);

  let received = null;
  const platform = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      received = JSON.parse(body);
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise((resolve) => platform.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => platform.close(resolve)));

  const response = await fetch(`${base}/api/projects/acme/sync`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ platformUrl: `http://127.0.0.1:${platform.address().port}` }),
  });
  assert.equal(response.status, 200);
  assert.match(received.workflow.generatedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.ok(received.workflow.metrics);
  const change = received.workflow.changes[0];
  assert.deepEqual(Object.keys(change).sort(), [
    'acceptance',
    'archivedAt',
    'blockedReason',
    'capabilities',
    'completedAt',
    'estimatedFinishAt',
    'key',
    'lastActivityAt',
    'name',
    'owner',
    'phase',
    'progress',
    'progressSource',
    'requirementId',
    'startedAt',
    'status',
    'summary',
    'targetAt',
    'tasks',
    'title',
    'workflow',
  ].sort());
  assert.match(change.key, /^wf_[0-9a-f]{24}$/);
  assert.match(change.requirementId, /^WF-[0-9a-f]{29}$/);
  assert.equal(change.name, 'order');
  assert.equal(change.title, 'Ship checkout.');
  assert.equal(change.summary, 'Ship checkout.');
  assert.equal(change.workflow, 'native');
  assert.equal(change.status, 'active');
  assert.equal(change.phase, 'verify');
  assert.equal(change.owner, 'chen');
  assert.equal(change.startedAt, '2026-12-01T02:00:00.000Z');
  assert.ok(change.lastActivityAt);
  assert.equal(change.progress, 100);
  assert.equal(change.progressSource, 'acceptance');
  assert.deepEqual(change.acceptance, { total: 1, passed: 1, failed: 0, blocked: 0, pending: 0 });
  assert.equal(change.tasks, null);
  assert.deepEqual(change.capabilities, ['order']);
  for (const key of ['artifacts', 'sourcePath', 'sourceRoot', 'specs', 'warnings', 'workspace', 'children', 'verification', 'blockers']) {
    assert.equal(change[key], undefined, `${key} must not be synced`);
  }
  assert.ok(!JSON.stringify(received.workflow).includes('docs/comet'));
  assert.ok(!JSON.stringify(received.workflow).includes('Checkout SHALL work'));
});

test('sync snapshot payload carries only the sanitized workflow summary', async (t) => {
  const root = await nativeFixture(t);
  await mkdir(path.join(root, '.arcvista/snapshots'), { recursive: true });
  const fullWorkflow = {
    version: 1,
    detected: true,
    sources: ['native'],
    counts: { active: 1, archived: 0 },
    phases: {},
    warnings: ['local warning'],
    generatedAt: '2026-12-03T00:00:00.000Z',
    changes: [{
      key: 'wf_secret',
      requirementId: 'WF-secret',
      name: 'order',
      title: 'Order',
      summary: 'Ship checkout.',
      workflow: 'native',
      status: 'active',
      phase: 'build',
      owner: 'chen',
      progress: 50,
      acceptance: { total: 2, passed: 1, failed: 0, blocked: 0, pending: 1 },
      artifacts: [{ key: 'brief', path: 'docs/comet/changes/order/brief.md' }],
      sourcePath: 'docs/comet/changes/order',
      sourceRoot: 'docs/comet',
      warnings: ['broken state'],
      workspace: '.worktrees/order',
      children: [{ name: 'child' }],
      verification: { result: 'pass' },
      specs: [{ capability: 'order', path: 'docs/comet/changes/order/specs/order/spec.md' }],
    }],
    metrics: { active: 1 },
  };
  await writeFile(
    path.join(root, '.arcvista/snapshots/v001.json'),
    JSON.stringify({
      version: '#1',
      createdAt: '2026-12-03T00:00:00.000Z',
      payload: {
        requirements: [],
        workflow: fullWorkflow,
        comet: {
          detected: true,
          location: 'docs/comet/changes',
          locations: ['docs/comet/changes'],
          specs: 1,
          counts: { total: 1, active: 1, archived: 0 },
          changes: [{ name: 'order', docs: ['brief.md'] }],
          phases: { build: 1 },
          tasks: { total: 1 },
        },
      },
    }),
  );
  const base = await startApp(t, root);

  let received = null;
  const platform = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      received = JSON.parse(body);
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise((resolve) => platform.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => platform.close(resolve)));

  const response = await fetch(`${base}/api/projects/acme/sync`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ platformUrl: `http://127.0.0.1:${platform.address().port}` }),
  });
  assert.equal(response.status, 200);

  const snapshotWorkflow = received.snapshot.payload.workflow;
  assert.ok(snapshotWorkflow, 'the snapshot payload keeps a workflow summary');
  assert.equal(snapshotWorkflow.generatedAt, fullWorkflow.generatedAt);
  assert.equal(snapshotWorkflow.metrics.active, 1);
  const change = snapshotWorkflow.changes[0];
  assert.equal(change.key, 'wf_secret');
  assert.deepEqual(change.capabilities, ['order']);
  for (const key of ['artifacts', 'sourcePath', 'sourceRoot', 'specs', 'warnings', 'workspace', 'children', 'verification', 'blockers']) {
    assert.equal(Object.hasOwn(change, key), false, `${key} must not reach snapshot.payload.workflow`);
  }
  assert.ok(!JSON.stringify(received.snapshot.payload.workflow).includes('docs/comet'));
  assert.ok(!JSON.stringify(received.snapshot.payload.workflow).includes('.worktrees'));

  // The legacy comet snapshot now ships only detection and counts; artifact
  // paths and change docs stay local.
  const snapshotComet = received.snapshot.payload.comet;
  assert.deepEqual(snapshotComet, {
    detected: true,
    counts: { total: 1, active: 1, archived: 0 },
  });
  for (const key of ['changes', 'docs', 'location', 'locations', 'specs', 'phases', 'tasks']) {
    assert.equal(Object.hasOwn(snapshotComet, key), false, `${key} must not reach snapshot.payload.comet`);
  }
  assert.ok(!JSON.stringify(snapshotComet).includes('docs/comet'));
});
