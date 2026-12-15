import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ProjectRegistry } from '../lib/registry.js';
import { createArcVistaHandler } from '../lib/http.js';
import { writeSnapshot } from '../lib/artifacts.js';

const IDENTIFY_PAYLOAD = {
  businesses: [
    {
      name: '订单',
      summary: '客户下单到发货的订单生命周期',
      domainPaths: ['src/order'],
      evidence: [{ path: 'src/order/OrderController.java', label: '创建订单入口' }],
      confidence: 0.82,
    },
    {
      name: '支付',
      summary: '支付与退款',
      domainPaths: ['src/order'],
      evidence: [],
      confidence: 0.55,
    },
  ],
};

const FLOW_PAYLOAD = {
  nodes: [
    { id: 'n1', type: 'start', stage: 'trigger', title: '提交订单', detail: '客户在结算页提交' },
    { id: 'n2', type: 'step', stage: 'validate', title: '校验库存', detail: '校验可售库存' },
    { id: 'n3', type: 'end', stage: 'respond', title: '返回下单结果' },
  ],
  edges: [
    { id: 'e1', from: 'n1', to: 'n2' },
    { id: 'e2', from: 'n2', to: 'n3', label: '成功' },
  ],
};

function fakeLlm() {
  return {
    selection: () => ({ provider: 'test', model: 'fake-model' }),
    async callJson({ prompt }) {
      const isIdentify = prompt.includes('找出这个系统里可以画成业务流程图的');
      return {
        ok: true,
        parsed: isIdentify ? IDENTIFY_PAYLOAD : FLOW_PAYLOAD,
        meta: { used: true, provider: 'test', model: 'fake-model', status: 'ok', durationMs: 7 },
      };
    },
  };
}

async function fixtureProject() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-process-api-'));
  await mkdir(path.join(root, 'src', 'order'), { recursive: true });
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'demo' }), 'utf8');
  await writeFile(path.join(root, 'src', 'order', 'OrderController.java'), 'class OrderController {}\n', 'utf8');
  await writeFile(path.join(root, 'src', 'order', 'OrderService.java'), 'class OrderService {}\n', 'utf8');
  const snapshot = {
    version: '#1',
    projectId: 'demo',
    slug: 'demo',
    name: 'demo',
    kind: '后端服务',
    file: '.arcvista/snapshots/v001.json',
    health: 80,
    endpointCount: 1,
    moduleCount: 1,
    riskCount: 0,
    coverage: 0,
    createdAt: new Date().toISOString(),
    summary: 'demo',
    analysis: { model: { used: false, status: 'deterministic' }, confidence: 80, deterministic: true },
    payload: {
      units: [{ id: 'order-1', type: 'backend', name: 'order', path: 'src/order', tech: 'Spring Boot' }],
      kindCounts: { backend: 1, frontend: 0, mini: 0, data: 0, library: 0 },
      modules: [{ name: 'order', unit: '后端', type: 'Spring Boot', files: 2, loc: 40, deps: 0, coverage: 0, risk: '低', desc: 'src/order' }],
      endpoints: [{ method: 'POST', path: '/orders', service: 'order', auth: 'none' }],
      frameworks: ['Spring Boot'],
      risks: [],
      config: { projectType: 'backend', tags: [], enabledModules: ['overview', 'process'] },
    },
  };
  await mkdir(path.join(root, '.arcvista', 'snapshots'), { recursive: true });
  await writeFile(path.join(root, '.arcvista', 'snapshots', 'v001.json'), `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
  return root;
}

async function startServer({ root, llm }) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-process-data-'));
  const registry = new ProjectRegistry(dataDir);
  const project = await registry.add({ projectPath: root, name: 'demo', projectType: 'backend' });
  const handler = createArcVistaHandler({ registry, llm, dataDir, picker: null });
  const server = createServer((req, res) => { handler(req, res); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/arcvista`;
  const id = project.project?.id || project.id;
  const close = async () => {
    await new Promise((resolve) => server.close(resolve));
    await rm(dataDir, { recursive: true, force: true });
  };
  return { base, id, close };
}

async function waitForStatus(read, statuses, timeoutMs = 8000) {
  const started = Date.now();
  let last = null;
  while (Date.now() - started < timeoutMs) {
    last = await read();
    if (statuses.includes(last?.status)) return last;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`job did not reach ${statuses.join('/')}: ${JSON.stringify(last)}`);
}

test('process overview is empty but complete before any identification', async () => {
  const root = await fixtureProject();
  const server = await startServer({ root, llm: fakeLlm() });
  try {
    const response = await fetch(`${server.base}/api/projects/${server.id}/process`);
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.ok, true);
    assert.equal(data.stages.length, 6);
    assert.equal(data.businesses.length, 0);
    assert.equal(data.candidates.length, 0);
    assert.equal(data.identify.status, 'idle');
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('identify runs as a job and lands candidates, then adopt and generate produce a flow', async () => {
  const root = await fixtureProject();
  const server = await startServer({ root, llm: fakeLlm() });
  try {
    const started = await fetch(`${server.base}/api/projects/${server.id}/process/identify`, { method: 'POST' });
    assert.equal(started.status, 202);
    const job = await waitForStatus(async () => {
      const response = await fetch(`${server.base}/api/projects/${server.id}/process/identify`);
      return (await response.json()).job;
    }, ['ready', 'failed']);
    assert.equal(job.status, 'ready');
    assert.equal(job.candidateCount, 2);

    const overview = await (await fetch(`${server.base}/api/projects/${server.id}/process`)).json();
    assert.equal(overview.candidates.length, 2);
    assert.ok(overview.candidates.every((item) => item.state === 'new'));
    const order = overview.candidates.find((item) => item.name === '订单');
    assert.equal(order.key, '订单');
    assert.deepEqual(order.domainPaths, ['src/order']);

    const adopted = await fetch(`${server.base}/api/projects/${server.id}/process/candidates/${encodeURIComponent(order.key)}/adopt`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ generate: false }),
    });
    assert.equal(adopted.status, 201);
    const adoptBody = await adopted.json();
    assert.equal(adoptBody.business.name, '订单');
    assert.equal(adoptBody.business.evidence.length, 1);
    assert.equal(adoptBody.job, null);
    const businessId = adoptBody.business.id;

    const generate = await fetch(`${server.base}/api/projects/${server.id}/process/businesses/${businessId}/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ generator: 'model', contextMode: 'facts' }),
    });
    assert.equal(generate.status, 202);
    const flowJob = await waitForStatus(async () => {
      const response = await fetch(`${server.base}/api/projects/${server.id}/process/businesses/${businessId}/generate`);
      return (await response.json()).job;
    }, ['ready', 'failed']);
    assert.equal(flowJob.status, 'ready');

    const detailResponse = await fetch(`${server.base}/api/projects/${server.id}/process/businesses/${businessId}`);
    assert.equal(detailResponse.status, 200);
    const detail = await detailResponse.json();
    assert.equal(detail.business.flow.status, 'ready');
    assert.equal(detail.business.flow.generator, 'model');
    assert.equal(detail.business.flow.revision, 1);
    assert.equal(detail.business.graph.nodes.length, 3);
    assert.equal(detail.business.graph.edges.length, 2);
    assert.equal(detail.layout.nodes.length, 3);
    assert.ok(detail.layout.columns.length === 6);
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('manual business creation, graph editing and deletion', async () => {
  const root = await fixtureProject();
  const server = await startServer({ root, llm: fakeLlm() });
  try {
    const created = await fetch(`${server.base}/api/projects/${server.id}/process/businesses`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: '售后', domainPaths: ['src/order'], generate: false }),
    });
    assert.equal(created.status, 201);
    const body = await created.json();
    const businessId = body.business.id;
    assert.equal(body.business.source, 'manual');

    const saved = await fetch(`${server.base}/api/projects/${server.id}/process/businesses/${businessId}/graph`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        nodes: [
          { id: 'n1', type: 'start', stage: 'trigger', title: '客户申请售后' },
          { id: 'n2', type: 'decision', stage: 'validate', title: '是否符合售后规则' },
          { id: 'n3', type: 'end', stage: 'respond', title: '返回处理结果' },
        ],
        edges: [
          { from: 'n1', to: 'n2' },
          { from: 'n2', to: 'n3', label: '符合' },
        ],
        orphanRequirements: [{ text: '超时订单需人工审核', kind: 'rule' }],
      }),
    });
    assert.equal(saved.status, 200);
    const savedBody = await saved.json();
    assert.equal(savedBody.business.flow.revision, 1);
    assert.equal(savedBody.business.graph.nodes.length, 3);
    assert.equal(savedBody.business.orphanRequirements.length, 1);
    assert.equal(savedBody.layout.nodes.length, 3);

    const invalid = await fetch(`${server.base}/api/projects/${server.id}/process/businesses/${businessId}/graph`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nodes: [], edges: [] }),
    });
    assert.equal(invalid.status, 400);
    const invalidBody = await invalid.json();
    assert.equal(invalidBody.error, 'invalid_graph');

    const removed = await fetch(`${server.base}/api/projects/${server.id}/process/businesses/${businessId}`, { method: 'DELETE' });
    assert.equal(removed.status, 200);
    const gone = await fetch(`${server.base}/api/projects/${server.id}/process/businesses/${businessId}`);
    assert.equal(gone.status, 404);
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('snapshot carries the process payload and manifest lists its files', async () => {
  const root = await fixtureProject();
  try {
    const process = {
      schema: 1,
      identifiedAt: new Date().toISOString(),
      businessCount: 1,
      candidateCount: 0,
      businesses: [{ id: 'order', name: '订单', flowStatus: 'ready', graph: FLOW_PAYLOAD }],
    };
    const result = await writeSnapshot({
      root,
      project: { id: 'demo', name: 'demo', path: root },
      scan: {
        kind: '后端服务',
        summary: 'demo',
        health: 80,
        counts: { endpoints: 1, modules: 1, risks: 0 },
        coverage: 0,
        modules: [],
        endpoints: [],
        map: {},
        units: [],
        conventions: {},
        ddd: {},
        comet: {},
        workflow: null,
        risks: [],
        signals: [],
        frameworks: [],
        readme: null,
        git: null,
        scan: {},
      },
      model: null,
      wiki: null,
      version: '#2',
      process,
      processFiles: ['.arcvista/process/index.json'],
    });
    assert.equal(result.snapshot.payload.process.businessCount, 1);
    assert.ok(result.manifest.files.includes('.arcvista/process/index.json'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('identify retries with a larger budget when the model output is truncated', async () => {
  const root = await fixtureProject();
  const budgets = [];
  const llm = {
    selection: () => ({ provider: 'test', model: 'fake-model' }),
    async callJson({ maxTokens }) {
      budgets.push(maxTokens);
      if (budgets.length === 1) {
        return {
          ok: false,
          parsed: null,
          meta: { used: false, provider: 'test', model: 'fake-model', status: 'fallback', error: 'model finished with max-tokens' },
        };
      }
      return {
        ok: true,
        parsed: IDENTIFY_PAYLOAD,
        meta: { used: true, provider: 'test', model: 'fake-model', status: 'ok', durationMs: 4 },
      };
    },
  };
  const server = await startServer({ root, llm });
  try {
    const started = await fetch(`${server.base}/api/projects/${server.id}/process/identify`, { method: 'POST' });
    assert.equal(started.status, 202);
    const job = await waitForStatus(async () => {
      const response = await fetch(`${server.base}/api/projects/${server.id}/process/identify`);
      return (await response.json()).job;
    }, ['ready', 'failed']);
    assert.equal(job.status, 'ready');
    assert.equal(budgets.length, 2);
    assert.ok(budgets[1] > budgets[0], 'second attempt must raise the budget');
    const modelStage = job.stages.find((stage) => stage.key === 'model');
    assert.match(modelStage.detail, /2 次尝试/);
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('diagram endpoint returns the authored SVG with parsed nodes and legend', async () => {
  const root = await fixtureProject();
  const server = await startServer({ root, llm: fakeLlm() });
  try {
    const { ProcessStore } = await import('../lib/process/store.js');
    const store = new ProcessStore(root);
    const record = await store.add({ name: '订单交易', summary: '下单链路' });
    const dir = path.join(root, '.arcvista', 'process', 'archify', record.id);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'flow.html'), `<!doctype html><html><body>
      <svg viewBox="0 0 600 300">
        <style>[data-node-id] rect { fill: var(--backend-fill); }</style>
        <g data-node-id="n1" data-node-kind="frontend" data-node-label="提交订单"><rect/></g>
        <g data-node-id="n2" data-node-kind="backend" data-node-label="校验库存"><rect/></g>
        <path data-edge-id="e1" data-edge-from="n1" data-edge-to="n2"></path>
        <g data-legend-kind="backend" data-legend-label="后端服务" y="120"></g>
      </svg></body></html>`, 'utf8');
    const stored = await store.read(record.id);
    stored.flow = { ...(stored.flow || {}), artifact: `.arcvista/process/archify/${record.id}/flow.html`, revision: 1 };
    await store.save(stored);

    const response = await fetch(`${server.base}/api/projects/${server.id}/process/businesses/${record.id}/diagram`);
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.ok, true);
    assert.equal(data.diagram.available, true);
    assert.equal(data.diagram.width, 600);
    // the legend is removed but the viewBox stays whole, otherwise edges drawn
    // below the legend's top edge would be clipped
    assert.equal(data.diagram.height, 300);
    assert.deepEqual(data.diagram.nodes.map((node) => node.id), ['n1', 'n2']);
    assert.equal(data.diagram.edges[0].from, 'n1');
    assert.ok(data.diagram.svg.includes('<style>'), 'authored styles are kept for native colours');
    assert.equal(data.diagram.svg.includes('<script'), false);
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});


test('diagram endpoint reports a missing SVG instead of throwing', async () => {
  const root = await fixtureProject();
  const server = await startServer({ root, llm: fakeLlm() });
  try {
    const { ProcessStore } = await import('../lib/process/store.js');
    const store = new ProcessStore(root);
    const record = await store.add({ name: '坏产物', summary: '无 svg' });
    const dir = path.join(root, '.arcvista', 'process', 'archify', record.id);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'flow.html'), '<!doctype html><html><body><p>no svg here</p></body></html>', 'utf8');
    const stored = await store.read(record.id);
    stored.flow = { ...(stored.flow || {}), artifact: `.arcvista/process/archify/${record.id}/flow.html`, revision: 1 };
    await store.save(stored);

    const response = await fetch(`${server.base}/api/projects/${server.id}/process/businesses/${record.id}/diagram`);
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.diagram.available, false);
    assert.equal(data.diagram.error, 'svg_missing');
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});


test('deleting a business removes its Archify artifact directory', async () => {
  const root = await fixtureProject();
  const server = await startServer({ root, llm: fakeLlm() });
  try {
    const { ProcessStore } = await import('../lib/process/store.js');
    const { existsSync } = await import('node:fs');
    const store = new ProcessStore(root);
    const record = await store.add({ name: '带产物的业务', summary: '' });
    const dir = path.join(root, '.arcvista', 'process', 'archify', record.id);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'flow.html'), '<html></html>', 'utf8');

    const response = await fetch(`${server.base}/api/projects/${server.id}/process/businesses/${record.id}`, { method: 'DELETE' });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.removed, true);
    assert.equal(data.artifactRemoved, true);
    assert.equal(existsSync(dir), false);
    assert.equal(await store.read(record.id), null);
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});


test('diagram endpoint refuses oversized or malformed artifacts', async () => {
  const root = await fixtureProject();
  const server = await startServer({ root, llm: fakeLlm() });
  try {
    const { ProcessStore } = await import('../lib/process/store.js');
    const store = new ProcessStore(root);
    const record = await store.add({ name: '坏图', summary: '' });
    const dir = path.join(root, '.arcvista', 'process', 'archify', record.id);
    await mkdir(dir, { recursive: true });
    const stored = await store.read(record.id);
    stored.flow = { ...(stored.flow || {}), artifact: `.arcvista/process/archify/${record.id}/flow.html`, revision: 1 };
    await store.save(stored);

    await writeFile(path.join(dir, 'flow.html'), '<svg viewBox="0 0 0 0"><g data-node-id="a"></g></svg>', 'utf8');
    let response = await fetch(`${server.base}/api/projects/${server.id}/process/businesses/${record.id}/diagram`);
    assert.equal(response.status, 200);
    let data = await response.json();
    assert.equal(data.diagram.available, false);
    assert.equal(data.diagram.error, 'artifact_invalid_viewbox');

    const manyNodes = Array.from({ length: 700 }, (_, index) => `<g data-node-id="n${index}"></g>`).join('');
    await writeFile(path.join(dir, 'flow.html'), `<svg viewBox="0 0 600 300">${manyNodes}</svg>`, 'utf8');
    response = await fetch(`${server.base}/api/projects/${server.id}/process/businesses/${record.id}/diagram`);
    data = await response.json();
    assert.equal(data.diagram.available, false);
    assert.equal(data.diagram.error, 'artifact_too_many_nodes');
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});


test('generate stops immediately with an error when Archify is missing', async () => {
  const root = await fixtureProject();
  const server = await startServer({ root, llm: fakeLlm() });
  const previous = process.env.ARCVISTA_ARCHIFY_BIN;
  process.env.ARCVISTA_ARCHIFY_BIN = '/nonexistent/archify.mjs';
  try {
    const { ProcessStore } = await import('../lib/process/store.js');
    const store = new ProcessStore(root);
    const business = await store.add({ name: '订单交易' });
    const response = await fetch(`${server.base}/api/projects/${server.id}/process/businesses/${business.id}/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(response.status, 412);
    const data = await response.json();
    assert.equal(data.error, 'archify_missing');
    assert.match(data.message, /archify/i);
  } finally {
    if (previous === undefined) delete process.env.ARCVISTA_ARCHIFY_BIN;
    else process.env.ARCVISTA_ARCHIFY_BIN = previous;
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});
