import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ProjectRegistry } from '../lib/registry.js';
import { createArcVistaHandler } from '../lib/http.js';
import { candidateFromGraph, clipChars, graphFromCandidate, normalizeCandidate, renderArtifactFromGraph } from '../lib/process/archify-flow.js';

const CANDIDATE = {
  schema_version: 2,
  diagram_type: 'workflow',
  meta: { title: '订单交易', output: 'flow.html' },
  lanes: [{ id: 'ignored', label: 'ignored' }],
  nodes: [
    { id: 'n1', lane: 'trigger', col: 0, type: 'frontend', label: '客户提交订单', sublabel: '结算页提交', tag: 'start' },
    { id: 'n2', lane: 'validate', col: 1, type: 'backend', label: '校验库存', sublabel: '检查可售库存', tag: 'step' },
    { id: 'n3', lane: 'validate', col: 2, type: 'security', label: '库存是否充足', sublabel: '不足则拒绝', tag: 'decision' },
    { id: 'n4', lane: 'process', col: 3, type: 'backend', label: '生成订单', sublabel: '写入订单与明细', tag: 'step' },
    { id: 'n5', lane: 'respond', col: 5, type: 'backend', label: '返回下单结果', sublabel: '', tag: 'end' },
    { id: 'n6', lane: 'respond', col: 3, type: 'security', label: '返回库存不足', sublabel: '提示可预约', tag: 'end' },
  ],
  edges: [
    { id: 'e1', from: 'n1', to: 'n2', variant: 'default' },
    { id: 'e2', from: 'n2', to: 'n3' },
    { id: 'e3', from: 'n3', to: 'n4', label: '充足' },
    { id: 'e4', from: 'n3', to: 'n6', label: '不足', variant: 'security' },
    { id: 'e5', from: 'n4', to: 'n5', variant: 'dashed' },
  ],
};

test('candidate envelope is forced to our fixed lanes and valid fields', () => {
  const { candidate, warnings } = normalizeCandidate({
    nodes: [
      { id: 'n1', lane: 'nope', col: 9, type: 'weird', label: '  步骤一  ', sublabel: 'x', tag: 'nope' },
      { id: 'n2', lane: 'validate', col: 1, label: '步骤二' },
      { id: 'n3', lane: 'validate', col: 1, label: '同列重复' },
      { id: 'n4', lane: 'validate', col: 0, label: '列 0' },
      { id: 'n5', lane: 'validate', col: 1, label: '另一列' },
    ],
    edges: [
      { from: 'n1', to: 'n2' },
      { from: 'n2', to: 'missing' },
      { from: 'n2', to: 'n2' },
    ],
  }, { business: { name: '订单交易' } });

  assert.deepEqual(candidate.lanes.map((lane) => lane.id), ['trigger', 'validate', 'process', 'persist', 'notify', 'respond']);
  assert.equal(candidate.diagram_type, 'workflow');
  assert.equal(candidate.schema_version, 2);
  assert.equal(candidate.meta.output, 'flow.html');
  assert.equal(candidate.meta.title, '订单交易');
  const first = candidate.nodes.find((node) => node.label === '步骤一');
  assert.equal(first.lane, 'process');
  assert.equal(first.type, 'backend');
  assert.ok(first.col >= 0 && first.col <= 5);
  assert.equal(first.tag, undefined);
  // duplicate (lane, col) pairs are re-seated or dropped, never emitted twice
  const seen = new Set();
  for (const node of candidate.nodes) {
    const key = `${node.lane}:${node.col}`;
    assert.ok(!seen.has(key), `duplicate seat ${key}`);
    seen.add(key);
  }
  assert.ok(candidate.edges.length >= 1);
  assert.equal(candidate.edges.filter((edge) => edge.to === 'missing').length, 0);
  assert.ok(candidate.nodes.length <= 40);
});

test('validated candidate maps back to the process DSL', () => {
  const { candidate } = normalizeCandidate(CANDIDATE, { business: { name: '订单交易' } });
  const graph = graphFromCandidate(candidate);
  const byTitle = new Map(graph.nodes.map((node) => [node.title, node]));
  assert.equal(byTitle.get('客户提交订单').type, 'start');
  assert.equal(byTitle.get('校验库存').stage, 'validate');
  assert.equal(byTitle.get('库存是否充足').type, 'decision');
  assert.equal(byTitle.get('返回下单结果').type, 'end');
  assert.equal(byTitle.get('返回库存不足').type, 'end');
  assert.equal(byTitle.get('生成订单').stage, 'process');
  const failure = graph.edges.find((edge) => edge.label === '不足');
  assert.equal(failure.kind, 'failure');
  const asyncEdge = graph.edges.find((edge) => edge.from === 'n4' && edge.to === 'n5');
  assert.equal(asyncEdge.kind, 'async');
  // normalizeGraph guarantees a start and caps the graph
  assert.ok(graph.nodes.some((node) => node.type === 'start'));
});

test('missing tag falls back to graph shape for node types', () => {
  const { candidate } = normalizeCandidate({
    nodes: [
      { id: 'a', lane: 'trigger', col: 0, label: '开始' },
      { id: 'b', lane: 'validate', col: 1, label: '分支' },
      { id: 'c', lane: 'process', col: 2, label: '左路' },
      { id: 'd', lane: 'process', col: 3, label: '右路' },
    ],
    edges: [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
      { from: 'b', to: 'd' },
    ],
  }, { business: { name: 'x' } });
  const graph = graphFromCandidate(candidate);
  const byTitle = new Map(graph.nodes.map((node) => [node.title, node]));
  assert.equal(byTitle.get('开始').type, 'start');
  assert.equal(byTitle.get('分支').type, 'decision');
  assert.equal(byTitle.get('左路').type, 'end');
});

/* ------------------------------------------------------------------ */
/* Job integration                                                      */
/* ------------------------------------------------------------------ */

const FLOW_PAYLOAD = {
  nodes: [
    { id: 'n1', type: 'start', stage: 'trigger', title: '提交订单' },
    { id: 'n2', type: 'end', stage: 'respond', title: '返回结果' },
  ],
  edges: [{ from: 'n1', to: 'n2', label: '成功' }],
};

function fakeLlm() {
  const calls = [];
  return {
    calls,
    selection: () => ({ provider: 'test', model: 'fake-model' }),
    async callJson({ prompt }) {
      calls.push(prompt);
      const isArchify = prompt.includes('Archify workflow candidate');
      return {
        ok: true,
        parsed: isArchify ? CANDIDATE : FLOW_PAYLOAD,
        meta: { used: true, provider: 'test', model: 'fake-model', status: 'ok', durationMs: 3 },
      };
    },
  };
}

async function fixtureProject() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-archify-'));
  await mkdir(path.join(root, 'src', 'order'), { recursive: true });
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'demo' }), 'utf8');
  await writeFile(path.join(root, 'src', 'order', 'OrderController.java'), 'class OrderController {}\n', 'utf8');
  const snapshot = {
    version: '#1', projectId: 'demo', slug: 'demo', name: 'demo', kind: '后端服务',
    file: '.arcvista/snapshots/v001.json', health: 80, endpointCount: 1, moduleCount: 1, riskCount: 0, coverage: 0,
    createdAt: new Date().toISOString(), summary: 'demo',
    analysis: { model: { used: false, status: 'deterministic' }, confidence: 80, deterministic: true },
    payload: {
      units: [{ id: 'order-1', type: 'backend', name: 'order', path: 'src/order', tech: 'Spring Boot' }],
      kindCounts: { backend: 1, frontend: 0, mini: 0, data: 0, library: 0 },
      modules: [{ name: 'order', unit: '后端', type: 'Spring Boot', files: 2, loc: 40, deps: 0, coverage: 0, risk: '低', desc: 'src/order' }],
      endpoints: [{ method: 'POST', path: '/orders', service: 'order' }],
      frameworks: ['Spring Boot'], risks: [],
      config: { projectType: 'backend', tags: [], enabledModules: ['overview', 'process'] },
    },
  };
  await mkdir(path.join(root, '.arcvista', 'snapshots'), { recursive: true });
  await writeFile(path.join(root, '.arcvista', 'snapshots', 'v001.json'), `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
  return root;
}

async function startServer({ root, llm }) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-archify-data-'));
  const registry = new ProjectRegistry(dataDir);
  const project = await registry.add({ projectPath: root, name: 'demo', projectType: 'backend' });
  const handler = createArcVistaHandler({ registry, llm, dataDir, picker: null });
  const server = (await import('node:http')).createServer((req, res) => { handler(req, res); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    base: `http://127.0.0.1:${server.address().port}/arcvista`,
    id: project.project?.id || project.id,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      await rm(dataDir, { recursive: true, force: true });
    },
  };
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

test('POST generate defaults to Archify and stores the candidate and artifact', async () => {
  const root = await fixtureProject();
  const llm = fakeLlm();
  const server = await startServer({ root, llm });
  const { startFlowJob } = await import('../lib/process/jobs.js');
  const { ProcessStore } = await import('../lib/process/store.js');
  try {
    const created = await fetch(`${server.base}/api/projects/${server.id}/process/businesses`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: '订单交易', generate: false }),
    });
    const body = await created.json();
    const businessId = body.business.id;

    const project = { id: server.id, name: 'demo', path: root };
    const store = new ProcessStore(root);
    const started = startFlowJob({
      project,
      store,
      businessId,
      llm,
      options: {},
      deps: {
        archifyAvailable: () => true,
        runArchify: async ({ cwd }) => {
          await writeFile(join(cwd, 'flow.html'), '<html>flow</html>', 'utf8');
          return { stdout: JSON.stringify({ ok: true, checks: { validate: 'pass', deliver: 'pass' } }), stderr: '' };
        },
      },
    });
    assert.equal(started.started, true);
    const job = await waitForStatus(async () => {
      const response = await fetch(`${server.base}/api/projects/${server.id}/process/businesses/${businessId}/generate`);
      return (await response.json()).job;
    }, ['ready', 'failed']);
    assert.equal(job.status, 'ready', job.error || '');
    assert.equal(job.generator, 'archify');

    const record = await store.read(businessId);
    assert.equal(record.flow.generator, 'archify');
    assert.equal(record.flow.artifact, `.arcvista/process/archify/${businessId}/flow.html`);
    assert.equal(record.graph.nodes.length, CANDIDATE.nodes.length);
    const decision = record.graph.nodes.find((node) => node.title === '库存是否充足');
    assert.equal(decision.type, 'decision');
    assert.equal(decision.stage, 'validate');

    const candidateFile = path.join(root, '.arcvista', 'process', 'archify', businessId, 'candidate.json');
    const written = JSON.parse(await readFile(candidateFile, 'utf8'));
    assert.equal(written.diagram_type, 'workflow');
    assert.deepEqual(written.lanes.map((lane) => lane.id), ['trigger', 'validate', 'process', 'persist', 'notify', 'respond']);
    assert.ok(llm.calls.some((prompt) => prompt.includes('Archify workflow candidate')));
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('ends the flow with an error when Archify is not installed', async () => {
  const root = await fixtureProject();
  const llm = fakeLlm();
  const server = await startServer({ root, llm });
  const { startFlowJob } = await import('../lib/process/jobs.js');
  const { ProcessStore } = await import('../lib/process/store.js');
  try {
    const store = new ProcessStore(root);
    const business = await store.add({ name: '订单交易' });
    startFlowJob({
      project: { id: server.id, name: 'demo', path: root },
      store,
      businessId: business.id,
      llm,
      options: { generator: 'archify' },
      deps: { archifyAvailable: () => false },
    });
    const job = await waitForStatus(async () => {
      const response = await fetch(`${server.base}/api/projects/${server.id}/process/businesses/${business.id}/generate`);
      return (await response.json()).job;
    }, ['ready', 'failed']);
    assert.equal(job.status, 'failed');
    assert.match(job.error, /Archify/i);
    const record = await store.read(business.id);
    assert.equal(record.flow.status, 'failed');
    assert.match(record.flow.error || '', /Archify/i);
    assert.equal(record.graph.nodes.length, 0, 'no fallback flow is produced');
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('graph edits rebuild a workflow candidate for the native artifact', () => {
  const candidate = candidateFromGraph({
    name: '订单交易',
    graph: {
      nodes: [
        { id: 'n1', type: 'start', stage: 'trigger', title: '提交订单', detail: '结算页提交', requirements: [], evidence: [] },
        { id: 'n2', type: 'decision', stage: 'validate', title: '校验库存', detail: '', requirements: [], evidence: [] },
        { id: 'n3', type: 'end', stage: 'respond', title: '返回结果', detail: '', requirements: [], evidence: [] },
      ],
      edges: [
        { id: 'e1', from: 'n1', to: 'n2', label: '提交', kind: 'normal' },
        { id: 'e2', from: 'n2', to: 'n3', label: '不足', kind: 'failure' },
      ],
    },
  });
  assert.equal(candidate.diagram_type, 'workflow');
  assert.deepEqual(candidate.lanes.map((lane) => lane.id), ['trigger', 'validate', 'process', 'persist', 'notify', 'respond']);
  assert.equal(candidate.nodes.find((node) => node.id === 'n2').tag, 'decision');
  assert.equal(candidate.nodes.find((node) => node.id === 'n1').type, 'frontend');
  assert.equal(candidate.edges.find((edge) => edge.id === 'e2').variant, 'security');
  const seats = new Set(candidate.nodes.map((node) => `${node.lane}:${node.col}`));
  assert.equal(seats.size, candidate.nodes.length);
});

test('renderArtifactFromGraph writes the candidate and reports the artifact path', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-render-'));
  try {
    const calls = [];
    const result = await renderArtifactFromGraph({
      project: { path: root },
      business: {
        id: 'order',
        name: '订单交易',
        graph: {
          nodes: [
            { id: 'n1', type: 'start', stage: 'trigger', title: '提交订单', detail: '', requirements: [], evidence: [] },
            { id: 'n2', type: 'end', stage: 'respond', title: '结束', detail: '', requirements: [], evidence: [] },
          ],
          edges: [{ id: 'e1', from: 'n1', to: 'n2', label: '', kind: 'normal' }],
        },
      },
      run: async ({ cwd, args }) => {
        calls.push(args);
        await writeFile(join(cwd, 'flow.html'), '<html>native</html>', 'utf8');
        return { stdout: JSON.stringify({ ok: true }), stderr: '' };
      },
    });
    assert.equal(result.ok, true);
    assert.equal(result.artifact, '.arcvista/process/archify/order/flow.html');
    assert.deepEqual(calls[0].slice(0, 3), ['render', 'workflow', 'candidate.json']);
    const candidate = JSON.parse(await readFile(join(root, '.arcvista', 'process', 'archify', 'order', 'candidate.json'), 'utf8'));
    assert.equal(candidate.diagram_type, 'workflow');
    assert.equal(candidate.nodes.length, 2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});


test('long labels are clipped so the Archify layout gate cannot fail', () => {
  assert.equal(clipChars('按月汇总，接口为 /cli/stat/quotation/top-commodity-month', 24), '按月汇总，接口为 /cli/stat/quot…');
  assert.equal(clipChars('短标题', 12), '短标题');
  const { candidate } = normalizeCandidate({
    nodes: [
      { id: 'n1', lane: 'trigger', col: 0, type: 'frontend', label: '提交订单并校验用户身份与门店范围', sublabel: '按月汇总，接口为 /cli/stat/quotation/top-commodity-month', tag: 'start' },
      { id: 'n2', lane: 'respond', col: 3, type: 'backend', label: '返回订单结果', tag: 'end' },
    ],
    edges: [{ id: 'e1', from: 'n1', to: 'n2', label: '完成', variant: 'default' }],
  }, { business: { id: 'order', name: '订单交易' } });
  assert.equal([...candidate.nodes[0].label].length, 12);
  assert.equal([...candidate.nodes[0].sublabel].length, 24);
  assert.ok(candidate.nodes[0].label.endsWith('…'));
  assert.ok(candidate.nodes[0].sublabel.endsWith('…'));
});


test('finalize clears stale review evidence before calling Archify', async () => {
  const { mkdtemp, mkdir, writeFile, stat } = await import('node:fs/promises');
  const os = await import('node:os');
  const pathMod = await import('node:path');
  const dir = await mkdtemp(pathMod.join(os.tmpdir(), 'arcvista-finalize-'));
  try {
    await mkdir(pathMod.join(dir, 'review'), { recursive: true });
    await writeFile(pathMod.join(dir, 'review', 'flow.browser-check.json'), '{}', 'utf8');
    let reviewExisted = true;
    const { finalizeCandidate } = await import('../lib/process/archify-flow.js');
    const result = await finalizeCandidate({
      dir,
      run: async ({ cwd }) => {
        reviewExisted = await stat(pathMod.join(cwd, 'review')).then(() => true).catch(() => false);
        await writeFile(pathMod.join(cwd, 'flow.html'), '<html></html>', 'utf8');
        return { stdout: JSON.stringify({ ok: true }), stderr: '' };
      },
    });
    assert.equal(reviewExisted, false);
    assert.equal(result.ok, true);
  } finally {
    const { rm } = await import('node:fs/promises');
    await rm(dir, { recursive: true, force: true });
  }
});


test('flow generation keeps repairing up to the portrait budget (8 rounds)', async () => {
  const { generateWithArchify } = await import('../lib/process/archify-flow.js');
  let modelCalls = 0;
  let finalizeCalls = 0;
  await assert.rejects(
    generateWithArchify({
      project: { path: '/tmp' },
      business: { id: 'order', name: '订单' },
      facts: { business: { name: '订单' } },
      llm: {},
      options: {},
      runModel: async () => {
        modelCalls += 1;
        return {
          ok: true,
          parsed: {
            nodes: [
              { id: 'n1', lane: 'trigger', col: 0, type: 'frontend', label: '提交订单', sublabel: '', tag: 'start' },
              { id: 'n2', lane: 'respond', col: 3, type: 'backend', label: '返回结果', tag: 'end' },
            ],
            edges: [{ id: 'e1', from: 'n1', to: 'n2', label: '完成', variant: 'default' }],
          },
          meta: { model: { provider: 't', model: 'm' } },
        };
      },
      run: async () => {
        finalizeCalls += 1;
        return { stdout: JSON.stringify({ ok: false, diagnostics: ['label overlaps node'] }), stderr: '' };
      },
    }),
    /Archify 校验未通过/,
  );
  assert.equal(modelCalls, 9, 'one initial attempt plus eight repairs');
  assert.equal(finalizeCalls, 9);
});


test('rebuilding a candidate cannot spin on crowded stages', () => {
  const nodes = Array.from({ length: 60 }, (_, index) => ({
    id: `n${index + 1}`,
    type: 'step',
    stage: 'process',
    title: `节点 ${index + 1}`,
    detail: '',
    requirements: [],
    evidence: [],
  }));
  const candidate = candidateFromGraph({ name: '挤爆的业务', graph: { nodes, edges: [] } });
  assert.equal(candidate.nodes.length, 60);
  assert.equal(new Set(candidate.nodes.map((node) => `${node.lane}:${node.col}`)).size, 60);
});
