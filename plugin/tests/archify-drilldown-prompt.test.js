import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createArcVistaHandler } from '../lib/http.js';
import { ProjectRegistry } from '../lib/registry.js';

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-drill-prompt-'));
  const dir = path.join(root, '.arcvista');
  await mkdir(path.join(dir, 'snapshots'), { recursive: true });
  await mkdir(path.join(dir, 'archify', 'v001'), { recursive: true });
  await writeFile(path.join(root, 'README.md'), '# Demo\n\nA demo project.\n');
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', dependencies: { react: '19' } }));
  await writeFile(path.join(dir, 'snapshots', 'v001.json'), JSON.stringify({
    version: '#1',
    payload: {
      modules: [],
      endpoints: [],
      map: { clients: [], services: [], gateway: null, libraries: [], data: [], edges: [] },
      frameworks: ['React'],
      summary: 'Demo',
    },
  }, null, 2));
  await writeFile(path.join(dir, 'archify', 'v001', 'status.json'), JSON.stringify({ status: 'ready', generatedAt: '2026-12-08T00:00:00.000Z' }));
  await writeFile(path.join(dir, 'archify', 'v001', 'candidate.json'), JSON.stringify({
    schema_version: 1,
    diagram_type: 'architecture',
    meta: { title: 'Demo', subtitle: '', quality_profile: 'showcase', output: 'architecture.html', locale: 'zh-CN' },
    components: [
      { id: 'amap', type: 'external', label: '高德地图 SDK', sublabel: 'amap-wx', pos: [40, 40], size: [160, 60] },
      { id: 'api', type: 'backend', label: 'API', pos: [40, 160], size: [160, 60] },
    ],
    boundaries: [],
    connections: [{ id: 'edge', from: 'amap', to: 'api', label: '定位' }],
    cards: [],
  }, null, 2));
  await writeFile(path.join(dir, 'archify', 'v001', 'architecture.html'), [
    '<!doctype html><html><body>',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">',
    '<g data-node-id="amap" data-node-label="高德地图 SDK" data-node-kind="external" data-node-sublabel="amap-wx"><rect x="40" y="40" width="160" height="60"/></g>',
    '<g data-node-id="api" data-node-label="API" data-node-kind="backend"><rect x="40" y="160" width="160" height="60"/></g>',
    '<path data-edge-from="amap" data-edge-to="api" data-edge-label="定位" class="a-default" d="M 120 100 L 120 160"/>',
    '</svg></body></html>',
  ].join('\n'));
  return root;
}

async function serverFor(root) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-drill-prompt-data-'));
  const registry = new ProjectRegistry(dataDir);
  await registry.add({ projectPath: root, name: 'demo' });
  const handler = createArcVistaHandler({ registry, llm: null, dataDir, picker: null });
  const server = createServer((req, res) => { handler(req, res); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    base: `http://127.0.0.1:${server.address().port}/arcvista`,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      await rm(dataDir, { recursive: true, force: true });
    },
  };
}

test('drilldown prompt endpoint returns the generated prompt and stored custom prompt', async () => {
  const root = await fixture();
  const server = await serverFor(root);
  try {
    const response = await fetch(`${server.base}/api/projects/demo/archify/drilldown/prompt?version=%231&node=amap`);
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.node.id, 'amap');
    assert.match(data.user, /高德地图 SDK/);
    assert.match(data.user, /外部系统约束/);
    assert.match(data.user, /没有本地源码/);
    assert.equal(data.customPrompt, '');
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('external drilldown requires a custom prompt before starting', async () => {
  const root = await fixture();
  const server = await serverFor(root);
  try {
    const response = await fetch(`${server.base}/api/projects/demo/archify/drilldown`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ version: '#1', nodeId: 'amap' }),
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, 'external_context_required');
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});
