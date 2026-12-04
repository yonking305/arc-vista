import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ProjectRegistry } from '../lib/registry.js';
import { createArcVistaHandler } from '../lib/http.js';
import { drilldownArtifactPaths, listDrilldownStatuses, readArchifyArtifact } from '../lib/archify.js';
import { buildArchitecturePrompt } from '../lib/archify-prompt.js';
import { applyLayeredLayout, generateArchitectureArtifact, sanitizeCandidate } from '../lib/portrait.js';

async function waitForArchitecture(base, projectId, version, timeoutMs = 15_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const data = await fetch(`${base}/api/projects/${projectId}/archify?version=${encodeURIComponent(version)}`).then((response) => response.json());
    if (data.available || data.status === 'failed' || data.status === 'interrupted') return data;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error('architecture job did not finish');
}

const SVG = [
  '<svg viewBox="0 0 120 80" data-node-ui>',
  '<style>svg [data-node-id] > rect { stroke-width: 1.25px; }</style>',
  '<g id="node-api" data-node-id="api" data-node-label="Order API" data-node-kind="backend" data-node-sublabel="NestJS" data-node-tag=":8080" data-node-context="架构组件">',
  '<rect x="1" y="1" width="40" height="20" class="c-backend"/></g>',
  '<g data-detail="context" data-edge-from="api" data-edge-to="db" data-edge-label="SQL" data-edge-id="api-db"><text>SQL</text></g>',
  '<g data-node-id="db" data-node-label="Orders DB" data-node-kind="database"><rect class="c-database"/></g>',
  '<g data-legend=""><g data-legend-kind="backend" data-legend-label="后端"><text y="70">后端</text></g></g>',
  '<script>alert(1)</script>',
  '</svg>',
].join('');

function artifactHtml() {
  return `<!doctype html><html><body><h1>Acme 系统架构</h1>${SVG}</body></html>`;
}

async function fakeDeliver(dir) {
  await writeFile(path.join(dir, 'architecture.html'), artifactHtml(), 'utf8');
  return { error: null, stdout: '{"ok":true}', stderr: '' };
}

function snapshotFixture() {
  return {
    version: '#1',
    coverage: 42,
    kind: '后端服务',
    payload: {
      kind: '后端服务',
      frameworks: ['Spring Boot'],
      modules: [
        { name: 'Web', files: 4, type: 'React', desc: 'web' },
        { name: 'Order API', files: 9, type: 'Spring Boot', desc: 'server' },
        { name: 'Orders DB', files: 1, type: 'MySQL', desc: 'db' },
      ],
      endpoints: [{ method: 'GET', path: '/orders', service: 'Order API' }],
      risks: [{ title: '测试覆盖偏低', detail: '缺少用例' }],
      map: {
        clients: [{ id: 'web', name: 'Web', tech: 'React' }],
        gateway: null,
        services: [{ id: 'api', name: 'Order API', tech: 'Spring Boot', apis: 1 }],
        libraries: [],
        data: [{ id: 'db', name: 'Orders DB', tech: 'MySQL' }],
        edges: [{ from: 'web', to: 'api', kind: 'client' }],
      },
    },
  };
}

function fakeArchitectureLlm() {
  const candidate = {
    schema_version: 1,
    diagram_type: 'architecture',
    meta: { title: 'Acme', subtitle: '', quality_profile: 'showcase', output: 'architecture.html', locale: 'zh-CN' },
    components: [
      { id: 'web', type: 'frontend', label: 'Web', pos: [80, 60], size: [180, 60] },
      { id: 'api', type: 'backend', label: 'Order API', pos: [80, 220], size: [180, 60] },
    ],
    boundaries: [],
    connections: [{ id: 'edge', from: 'web', to: 'api', variant: 'emphasis' }],
    cards: [],
  };
  return {
    selection: () => ({ provider: 'test', model: 'fake-model' }),
    async *stream() {
      yield { type: 'text-delta', text: JSON.stringify({ candidate }) };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
    async listProviders() { return [{ id: 'test', name: 'Test' }]; },
    async listModels() { return [{ id: 'fake-model', name: 'Fake Model' }]; },
  };
}

async function fixtureProject() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-archify-'));
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'acme', private: true }));
  const dir = path.join(root, '.arcvista', 'snapshots');
  await mkdir(dir, { recursive: true });
  const snapshot = snapshotFixture();
  await writeFile(path.join(dir, 'v001.json'), JSON.stringify(snapshot, null, 2));
  return { root, snapshot };
}

test('nested drilldown artifacts get a stable parent-qualified path', () => {
  const top = drilldownArtifactPaths({ path: '/tmp/project' }, '#3', 'nginx');
  const nested = drilldownArtifactPaths({ path: '/tmp/project' }, '#3', 'undertow', ['nginx']);
  const deeper = drilldownArtifactPaths({ path: '/tmp/project' }, '#3', 'security', ['nginx', 'undertow']);
  assert.match(top.nodeDir, /nodes\/nginx$/);
  assert.equal(top.nodeKey, 'nginx');
  assert.match(nested.nodeDir, /nodes\/nginx--undertow$/);
  assert.deepEqual(nested.nodePath, ['nginx']);
  assert.match(deeper.nodeDir, /nodes\/nginx--undertow--security$/);
  assert.deepEqual(deeper.nodePath, ['nginx', 'undertow']);
});

test('generates a versioned architecture artifact with status and candidate', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'acme', name: 'acme', path: root };
    const result = await generateArchitectureArtifact(project, snapshot, { version: '#1', deliver: fakeDeliver });
    assert.equal(result.status, 'ready');
    assert.equal(result.version, '#1');
    assert.equal(result.folder, 'v001');
    assert.equal(result.componentCount, 3);
    assert.ok(result.htmlPath.endsWith(path.join('.arcvista', 'archify', 'v001', 'architecture.html')));
    const status = JSON.parse(await readFile(path.join(root, '.arcvista', 'archify', 'v001', 'status.json'), 'utf8'));
    assert.equal(status.status, 'ready');
    assert.equal(status.generator, 'archify');
    const snapshotFile = JSON.parse(await readFile(path.join(root, '.arcvista', 'snapshots', 'v001.json'), 'utf8'));
    assert.equal(snapshotFile.payload.architecture.status, 'ready');
    assert.equal(snapshotFile.payload.architecture.artifact, '.arcvista/archify/v001/architecture.html');
    const candidate = JSON.parse(await readFile(path.join(root, '.arcvista', 'archify', 'v001', 'candidate.json'), 'utf8'));
    assert.equal(candidate.components.length, 3);
    assert.deepEqual(candidate.cards.map((card) => card.title), ['项目', '规模', '依赖', '风险']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('layered fallback leaves enough horizontal room for route labels', () => {
  const components = Array.from({ length: 4 }, (_, index) => ({ id: `service-${index}`, type: 'backend', label: `service-${index}`, size: [180, 60] }));
  applyLayeredLayout(components);
  assert.ok(components[1].pos[0] - components[0].pos[0] >= 180 + 84);
  assert.equal(components[0].pos[1], components[1].pos[1]);
});

test('includes the Archify schema in the model prompt', async () => {
  const prompt = await buildArchitecturePrompt({ project: { name: 'demo' }, context: { text: '# facts' } });
  assert.match(prompt.system, /Architecture schema/);
  assert.match(prompt.system, /cyan/);
  assert.match(prompt.user, /# facts/);
});

test('truncates long source labels before Archify validation', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-source-label-'));
  try {
    await writeFile(path.join(root, 'index.js'), 'export const value = 1;\n');
    const candidate = {
      schema_version: 1,
      diagram_type: 'architecture',
      components: [
        { id: 'app', type: 'backend', label: 'App', sources: [{ path: '../outside.js', label: 'outside' }, { path: 'index.js', label: 'x'.repeat(80) }] },
        { id: 'api', type: 'backend', label: 'API' },
      ],
      connections: [{ from: 'app', to: 'api', label: 'GET /api/internal/users/{userId}/addresses/{addressId}' }],
      meta: { title: 'App', output: 'architecture.html', owner: 'someone', internalNote: 'drop me' },
      cards: [
        { dot: 'blue', title: '入口', items: ['a'], unexpected: true },
        { dot: 'red', title: '风险', items: ['b'] },
      ],
    };
    const sanitized = sanitizeCandidate(candidate, { path: root }, { provider: 'github', revision: 'a'.repeat(40), url: 'https://github.com/a/b' });
    assert.equal(sanitized.components[0].sources.length, 1);
    assert.equal(sanitized.components[0].sources[0].label.length, 48);
    assert.equal(sanitized.cards[0].dot, 'cyan');
    assert.equal(sanitized.cards[1].dot, 'rose');
    assert.deepEqual(Object.keys(sanitized.cards[0]).sort(), ['dot', 'items', 'title']);
    assert.equal(sanitized.meta.owner, undefined);
    assert.equal(sanitized.meta.internalNote, undefined);
    assert.ok(sanitized.connections[0].label.length <= 16);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('records a failed status when archify does not emit a diagram', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'acme', name: 'acme', path: root };
    const deliver = async () => ({ error: new Error('Command failed'), stdout: JSON.stringify({ error: 'Renderer failed' }), stderr: '' });
    const result = await generateArchitectureArtifact(project, snapshot, { version: '#1', deliver });
    assert.equal(result.status, 'failed');
    assert.match(result.error, /Renderer failed/);
    const artifact = await readArchifyArtifact(project, { version: '#1' });
    assert.equal(artifact.available, false);
    assert.equal(artifact.status, 'failed');
    assert.match(artifact.error, /Renderer failed/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('reads the authored svg, semantics and metadata for a version', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'acme', name: 'acme', path: root };
    await generateArchitectureArtifact(project, snapshot, { version: '#1', deliver: fakeDeliver });
    const artifact = await readArchifyArtifact(project, { version: '#1' });
    assert.equal(artifact.available, true);
    assert.equal(artifact.version, '#1');
    assert.equal(artifact.status, 'ready');
    assert.equal(artifact.title, 'acme · 系统总体架构');
    assert.equal(artifact.nodes.length, 3);
    assert.equal(artifact.connections.length, 1);
    assert.equal(artifact.cards.length, 4);
    assert.deepEqual(artifact.counts, { frontend: 1, backend: 1, database: 1 });
    assert.equal(artifact.directory, path.join('.arcvista', 'archify', 'v001'));
    assert.ok(artifact.path.endsWith(path.join('.arcvista', 'archify', 'v001', 'architecture.html')));
    assert.match(artifact.svg, /viewBox="0 0 120 58"/);
    assert.doesNotMatch(artifact.svg, /<script/i);
    assert.doesNotMatch(artifact.svg, /<style/i);
    assert.doesNotMatch(artifact.svg, /data-legend/);
    assert.equal(artifact.statusInfo.componentCount, 3);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('reports a missing artifact for an old snapshot', async () => {
  const { root } = await fixtureProject();
  try {
    const artifact = await readArchifyArtifact({ path: root }, { version: '#3' });
    assert.equal(artifact.available, false);
    assert.equal(artifact.status, 'missing');
    assert.equal(artifact.version, '#3');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('HTTP API reads the artifact bound to a snapshot version', async () => {
  const { root, snapshot } = await fixtureProject();
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-archify-api-'));
  const registry = new ProjectRegistry(dataDir);
  try {
    await registry.add({ projectPath: root, name: 'acme' });
    const project = await registry.get('acme');
    await generateArchitectureArtifact(project, snapshot, { version: '#1', deliver: fakeDeliver });
    const second = { ...snapshot, version: '#2', payload: { ...snapshot.payload } };
    await writeFile(path.join(root, '.arcvista', 'snapshots', 'v002.json'), JSON.stringify(second, null, 2));

    const handler = createArcVistaHandler({ registry, llm: fakeArchitectureLlm(), dataDir, picker: null });
    const server = createServer((req, res) => { handler(req, res); });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}/arcvista`;
    try {
      const ready = await fetch(`${base}/api/projects/acme/archify?version=%231`);
      assert.equal(ready.status, 200);
      const readyBody = await ready.json();
      assert.equal(readyBody.available, true);
      assert.equal(readyBody.version, '#1');
      assert.equal(readyBody.status, 'ready');

      const emptyDrills = await fetch(`${base}/api/projects/acme/archify/drilldowns?version=%231`);
      assert.equal(emptyDrills.status, 200);
      assert.deepEqual((await emptyDrills.json()).items, []);

      const latest = await fetch(`${base}/api/projects/acme/archify`);
      const latestBody = await latest.json();
      assert.equal(latestBody.version, '#2');
      assert.equal(latestBody.available, false);
      assert.equal(latestBody.status, 'missing');

      const missingSnapshot = await fetch(`${base}/api/projects/acme/archify?version=%239`);
      assert.equal(missingSnapshot.status, 404);

      const generated = await fetch(`${base}/api/projects/acme/archify?version=%232`, { method: 'POST' });
      assert.equal(generated.status, 200);
      const generatedBody = await generated.json();
      assert.equal(generatedBody.version, '#2');
      const generatedReady = await waitForArchitecture(base, 'acme', '#2');
      assert.equal(generatedReady.available, true);
      assert.equal(generatedReady.status, 'ready');
      assert.ok(generatedReady.stages.some((stage) => stage.key === 'context' && stage.details?.input && stage.details?.output));
      assert.ok(generatedReady.stages.some((stage) => stage.key === 'model' && /candidate/.test(stage.details?.output || '')));
      assert.ok(generatedReady.stages.some((stage) => stage.key === 'render' && /architecture\.html/.test(stage.details?.output || '')));
      const secondSnapshot = JSON.parse(await readFile(path.join(root, '.arcvista', 'snapshots', 'v002.json'), 'utf8'));
      assert.equal(secondSnapshot.payload.architecture.status, 'ready');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('lists drilldown statuses for the architecture nodes', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-drills-'));
  try {
    const nodes = path.join(root, '.arcvista', 'archify', 'v001', 'nodes');
    await mkdir(path.join(nodes, 'ui-shop'), { recursive: true });
    await writeFile(path.join(nodes, 'ui-shop', 'status.json'), JSON.stringify({
      nodeId: 'ui-shop', status: 'ready', progress: 100, componentCount: 4, updatedAt: '2026-12-01T06:00:00.000Z',
    }));
    await mkdir(path.join(nodes, 'gateway'), { recursive: true });
    await writeFile(path.join(nodes, 'gateway', 'status.json'), JSON.stringify({
      nodeId: 'gateway', status: 'running', progress: 42,
    }));
    const items = await listDrilldownStatuses({ id: 'acme', path: root }, '#1');
    const byKey = Object.fromEntries(items.map((item) => [item.key, item]));
    assert.equal(items.length, 2);
    assert.equal(byKey['ui-shop'].status, 'ready');
    assert.equal(byKey['ui-shop'].progress, 100);
    assert.equal(byKey['ui-shop'].componentCount, 4);
    // No live job exists in this process, so a stale running status reports interrupted.
    assert.equal(byKey.gateway.status, 'interrupted');
    assert.equal(byKey.gateway.progress, 42);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
