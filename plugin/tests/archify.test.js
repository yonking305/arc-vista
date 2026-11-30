import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ProjectRegistry } from '../lib/registry.js';
import { createArcVistaHandler } from '../lib/http.js';
import { readArchifyArtifact } from '../lib/archify.js';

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

async function fixtureArtifact() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-archify-'));
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'atlas', private: true }));
  const dir = path.join(root, '.archify', 'architecture-demo-20260101-120000');
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'atlas-architecture.html'), [
    '<!doctype html><html><body>',
    '<h1>Demo Atlas</h1>',
    SVG,
    '<script id="archify-source-evidence-data" type="application/json">',
    JSON.stringify({
      schemaVersion: 1,
      verified: true,
      referenceCount: 3,
      repository: { url: 'https://example.test/atlas', label: 'example/atlas', revision: 'abc123' },
      nodes: {
        api: [{ path: 'src/api.ts', line: 4, endLine: 12, label: 'handler', href: 'https://example.test/atlas/src/api.ts#L4-12' }],
      },
    }),
    '</script>',
    '</body></html>',
  ].join(''));
  await writeFile(path.join(dir, 'candidate.json'), JSON.stringify({
    schema_version: 1,
    diagram_type: 'architecture',
    meta: { title: 'Demo Atlas', quality_profile: 'showcase', repository: { url: 'https://example.test/atlas', label: 'example/atlas' } },
    components: [
      { id: 'api', type: 'backend', label: 'Order API', sublabel: 'NestJS', tag: ':8080', pos: [1, 1], size: [40, 20], sources: [{ path: 'src/api.ts', line: 4, end_line: 12, label: 'handler' }] },
      { id: 'db', type: 'database', label: 'Orders DB', pos: [1, 40], size: [40, 20], sources: [] },
    ],
    connections: [{ id: 'api-db', from: 'api', to: 'db', label: 'SQL' }],
    cards: [{ dot: 'cyan', title: '入口', items: ['单一入口', 'Nacos 注册'] }],
  }));
  await writeFile(path.join(dir, 'atlas-architecture.delivery.json'), JSON.stringify({ status: 'current', output: path.join(dir, 'atlas-architecture.html') }));
  return root;
}

test('reads authored Archify svg, semantics, sources and notes', async () => {
  const root = await fixtureArtifact();
  try {
    const artifact = await readArchifyArtifact({ path: root });
    assert.equal(artifact.available, true);
    assert.equal(artifact.title, 'Demo Atlas');
    assert.equal(artifact.directory, 'architecture-demo-20260101-120000');
    assert.ok(artifact.path.endsWith(path.join('.archify', 'architecture-demo-20260101-120000', 'atlas-architecture.html')));
    assert.equal(artifact.quality, 'showcase');
    assert.equal(artifact.nodes.length, 2);
    assert.equal(artifact.connections.length, 1);
    assert.equal(artifact.cards.length, 1);
    assert.deepEqual(artifact.counts, { backend: 1, database: 1 });
    assert.deepEqual(artifact.legend, [{ kind: 'backend', label: '后端', count: 1 }, { kind: 'database', label: '', count: 1 }]);
    assert.equal(artifact.nodes[0].context, '架构组件');
    assert.equal(artifact.nodes[0].sources[0].href, 'https://example.test/atlas/src/api.ts#L4-12');
    assert.equal(artifact.evidence.referenceCount, 3);
    assert.match(artifact.svg, /<svg viewBox="0 0 120 58"/);
    assert.doesNotMatch(artifact.svg, /data-legend/);
    assert.doesNotMatch(artifact.svg, /<script/i);
    assert.doesNotMatch(artifact.svg, /<style/i);
    assert.doesNotMatch(artifact.svg, /alert\(1\)/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('falls back to svg semantics when candidate.json is absent', async () => {
  const root = await fixtureArtifact();
  try {
    await rm(path.join(root, '.archify', 'architecture-demo-20260101-120000', 'candidate.json'));
    const artifact = await readArchifyArtifact({ path: root });
    assert.equal(artifact.available, true);
    assert.equal(artifact.title, 'Demo Atlas');
    assert.equal(artifact.nodes.length, 2);
    assert.equal(artifact.connections.length, 1);
    assert.equal(artifact.connections[0].label, 'SQL');
    assert.equal(artifact.cards.length, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('HTTP API returns 404 without an artifact and 200 with one', async () => {
  const root = await fixtureArtifact();
  const plain = await mkdtemp(path.join(os.tmpdir(), 'arcvista-plain-'));
  await writeFile(path.join(plain, 'package.json'), JSON.stringify({ name: 'plain', private: true }));
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-archify-api-'));
  const registry = new ProjectRegistry(dataDir);
  await registry.add({ projectPath: root, name: 'atlas' });
  await registry.add({ projectPath: plain, name: 'plain' });
  const handler = createArcVistaHandler({ registry, llm: null, dataDir, picker: null });
  const server = createServer((req, res) => { handler(req, res); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/arcvista`;
  try {
    const found = await fetch(`${base}/api/projects/atlas/archify`);
    assert.equal(found.status, 200);
    const body = await found.json();
    assert.equal(body.available, true);
    assert.equal(body.title, 'Demo Atlas');

    const missing = await fetch(`${base}/api/projects/plain/archify`);
    assert.equal(missing.status, 404);
    const missingBody = await missing.json();
    assert.equal(missingBody.error, 'archify_artifact_missing');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
    await rm(plain, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});
