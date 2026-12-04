import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ProjectRegistry } from '../lib/registry.js';
import { createArcVistaHandler } from '../lib/http.js';
import { drilldownArtifactPaths, listDrilldownStatuses, readArchifyArtifact } from '../lib/archify.js';
import { buildArchifyAuthoringPrompt } from '../lib/archify-prompt.js';
import { sanitizeCandidate } from '../lib/portrait.js';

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

function artifactCandidate() {
  return {
    schema_version: 1,
    diagram_type: 'architecture',
    meta: { title: 'Acme 系统架构', quality_profile: 'showcase', output: 'architecture.html', locale: 'zh-CN' },
    components: [
      { id: 'web', type: 'frontend', label: 'Web', pos: [80, 60], size: [180, 60] },
      { id: 'api', type: 'backend', label: 'Order API', pos: [80, 180], size: [180, 60] },
      { id: 'db', type: 'database', label: 'Orders DB', pos: [80, 300], size: [180, 60] },
    ],
    boundaries: [],
    connections: [{ id: 'edge', from: 'web', to: 'api', variant: 'emphasis' }],
    cards: [
      { dot: 'cyan', title: '项目', items: ['后端服务'] },
      { dot: 'emerald', title: '规模', items: ['1 接口'] },
      { dot: 'amber', title: '依赖', items: ['结构关系 1 条'] },
      { dot: 'rose', title: '风险', items: ['测试覆盖偏低'] },
    ],
  };
}

async function writeReadyArtifact(root, version = '#1') {
  const folder = `v${String(Number(version.replace(/^#/, ''))).padStart(3, '0')}`;
  const dir = path.join(root, '.arcvista', 'archify', folder);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'candidate.json'), JSON.stringify(artifactCandidate(), null, 2));
  await writeFile(path.join(dir, 'architecture.html'), artifactHtml(), 'utf8');
  await writeFile(path.join(dir, 'status.json'), JSON.stringify({
    version,
    status: 'ready',
    stage: 'ready',
    stageLabel: '完成',
    progress: 100,
    startedAt: '2026-12-01T06:00:00.000Z',
    generatedAt: '2026-12-01T06:00:05.000Z',
    finishedAt: '2026-12-01T06:00:05.000Z',
    componentCount: 3,
    connectionCount: 1,
    source: 'archify+agent',
  }, null, 2));
  return dir;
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

test('includes the Archify skill, schema and tool contract in the agent prompt', async () => {
  const prompt = await buildArchifyAuthoringPrompt({
    project: { name: 'demo' },
    context: { text: '# facts' },
    kind: 'architecture',
  });
  assert.match(prompt.system, /Archify/);
  assert.match(prompt.system, /Architecture schema/);
  assert.match(prompt.system, /cyan/);
  assert.match(prompt.user, /# facts/);
  assert.match(prompt.user, /archify/);
  assert.match(prompt.user, /validate/);
  assert.match(prompt.user, /finalize/);
});

test('sanitizes model-authored candidates before they reach the Archify CLI', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-source-label-'));
  try {
    await writeFile(path.join(root, 'index.js'), 'export const value = 1;\n');
    const candidate = {
      schema_version: 1,
      diagram_type: 'architecture',
      components: [
        {
          id: 'app',
          type: 'backend',
          label: 'App',
          icon: 'rocket',
          pos: ['10', '20'],
          size: ['180', '60'],
          roww: 2,
          sources: [{ path: '../outside.js', label: 'outside' }, { path: 'index.js', label: 'x'.repeat(80) }],
        },
        { id: 'api', type: 'backend2', label: 'API', fromSide: 'middle' },
      ],
      boundaries: [
        { kind: 'zone', label: 'nope', wraps: ['app'] },
        { kind: 'region', label: 'ok', wraps: ['app', 'api'], pad: 12 },
      ],
      connections: [
        { from: 'app', to: 'api', label: 'GET /api/internal/users/{userId}/addresses/{addressId}', fromSide: 'middle', route: 'diagonal', extra: true },
      ],
      meta: { title: 'App', output: 'architecture.html', owner: 'someone', internalNote: 'drop me', viewBox: [0, 0, 1200, 800, 10] },
      cards: [
        { dot: 'blue', title: '入口', items: ['a'], unexpected: true },
        { dot: 'red', title: '风险', items: ['b'] },
      ],
    };
    const sanitized = sanitizeCandidate(candidate, { path: root }, { provider: 'github', revision: 'a'.repeat(40), url: 'https://github.com/a/b' });
    assert.equal(sanitized.components[0].icon, undefined);
    assert.equal(sanitized.components[0].roww, undefined);
    assert.equal(sanitized.components[0].fromSide, undefined);
    assert.deepEqual(sanitized.components[0].pos, [10, 20]);
    assert.deepEqual(sanitized.components[0].size, [180, 60]);
    assert.equal(sanitized.components[0].sources.length, 1);
    assert.equal(sanitized.components[0].sources[0].label.length, 48);
    assert.equal(sanitized.components[1].type, 'external');
    assert.equal(sanitized.components[1].fromSide, undefined);
    assert.equal(sanitized.boundaries.length, 1);
    assert.equal(sanitized.boundaries[0].kind, 'region');
    assert.equal(sanitized.connections.length, 1);
    assert.equal(sanitized.connections[0].fromSide, undefined);
    assert.equal(sanitized.connections[0].route, undefined);
    assert.equal(sanitized.connections[0].extra, undefined);
    assert.ok(sanitized.connections[0].label.length <= 15);
    assert.equal(sanitized.cards[0].dot, 'cyan');
    assert.equal(sanitized.cards[1].dot, 'rose');
    assert.deepEqual(Object.keys(sanitized.cards[0]).sort(), ['dot', 'items', 'title']);
    assert.equal(sanitized.meta.owner, undefined);
    assert.equal(sanitized.meta.internalNote, undefined);
    assert.equal(sanitized.meta.viewBox, undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('reads the authored svg, semantics and metadata for a version', async () => {
  const { root } = await fixtureProject();
  try {
    await writeReadyArtifact(root, '#1');
    const project = { id: 'acme', name: 'acme', path: root };
    const artifact = await readArchifyArtifact(project, { version: '#1' });
    assert.equal(artifact.available, true);
    assert.equal(artifact.version, '#1');
    assert.equal(artifact.status, 'ready');
    assert.equal(artifact.title, 'Acme 系统架构');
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
    await writeReadyArtifact(root, '#1');
    const second = { ...snapshot, version: '#2', payload: { ...snapshot.payload } };
    await writeFile(path.join(root, '.arcvista', 'snapshots', 'v002.json'), JSON.stringify(second, null, 2));

    const handler = createArcVistaHandler({ registry, llm: null, dataDir, picker: null });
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
    assert.equal(byKey.gateway.status, 'interrupted');
    assert.equal(byKey.gateway.progress, 42);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
