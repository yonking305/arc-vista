import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ProcessError, ProcessStore, businessSummary } from '../lib/process/store.js';

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-process-'));
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'demo' }), 'utf8');
  return { root, store: new ProcessStore(root) };
}

const graph = () => ({
  nodes: [
    { id: 'n1', type: 'start', stage: 'trigger', title: '客户下单' },
    { id: 'n2', type: 'step', stage: 'validate', title: '校验库存', requirements: [{ text: '库存不足提示可预约', kind: 'rule' }] },
    { id: 'n3', type: 'end', stage: 'respond', title: '返回结果' },
  ],
  edges: [
    { id: 'e1', from: 'n1', to: 'n2' },
    { id: 'e2', from: 'n2', to: 'n3' },
  ],
});

test('add, list, read, update and remove a business', async () => {
  const { root, store } = await fixture();
  try {
    const created = await store.add({ name: '订单', summary: '从下单到发货', domainPaths: ['src/order'] });
    assert.match(created.id, /^[a-z0-9][a-z0-9-]*$/);
    assert.equal(created.flow.status, 'idle');
    assert.equal(created.graph.nodes.length, 0);

    const index = await store.list();
    assert.equal(index.businesses.length, 1);
    assert.equal(index.businesses[0].name, '订单');
    assert.equal(index.businesses[0].flowStatus, 'idle');
    assert.equal(index.businesses[0].nodeCount, 0);

    const renamed = await store.update(created.id, { name: '订单中心', summary: '新说明' });
    assert.equal(renamed.name, '订单中心');
    assert.equal((await store.list()).businesses[0].name, '订单中心');

    const read = await store.read(created.id);
    assert.equal(read.summary, '新说明');

    assert.equal(await store.remove(created.id), true);
    assert.equal(await store.read(created.id), null);
    assert.equal((await store.list()).businesses.length, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('ids are unique and Chinese names fall back to a hash id', async () => {
  const { root, store } = await fixture();
  try {
    const first = await store.add({ name: '订单' });
    const second = await store.add({ name: '订单' });
    assert.notEqual(first.id, second.id);
    assert.match(second.id, /-2$/);

    const chinese = await store.add({ name: '售后工单' });
    assert.match(chinese.id, /^biz-[0-9a-f]{8}$/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('empty name is rejected', async () => {
  const { root, store } = await fixture();
  try {
    await assert.rejects(() => store.add({ name: '   ' }), (error) => error instanceof ProcessError && error.code === 'name_required');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('saveGraph validates, bumps revision and keeps layout derivable', async () => {
  const { root, store } = await fixture();
  try {
    const created = await store.add({ name: '订单' });
    const saved = await store.saveGraph(created.id, graph());
    assert.equal(saved.flow.status, 'ready');
    assert.equal(saved.flow.revision, 1);
    assert.equal(saved.flow.generator, 'manual');
    assert.ok(saved.flow.editedAt);
    assert.equal(saved.graph.nodes.length, 3);

    await assert.rejects(
      () => store.saveGraph(created.id, { nodes: [], edges: [] }),
      (error) => error instanceof ProcessError && error.code === 'invalid_graph',
    );
    const stillThree = await store.read(created.id);
    assert.equal(stillThree.graph.nodes.length, 3);
    assert.equal(stillThree.flow.revision, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('generated graph keeps user requirements by title and orphans the rest', async () => {
  const { root, store } = await fixture();
  try {
    const created = await store.add({ name: '订单' });
    await store.saveGraph(created.id, graph());

    // Same title, different id: the requirement follows the title.
    const generated = await store.applyGeneratedGraph(created.id, {
      nodes: [
        { id: 'x1', type: 'start', stage: 'trigger', title: '客户下单' },
        { id: 'x2', type: 'step', stage: 'validate', title: '校验库存' },
        { id: 'x3', type: 'end', stage: 'respond', title: '返回结果' },
      ],
      edges: [
        { from: 'x1', to: 'x2' },
        { from: 'x2', to: 'x3' },
      ],
    }, { model: { provider: 'test', model: 'fake' } });
    const carried = generated.graph.nodes.find((node) => node.title === '校验库存');
    assert.equal(carried.requirements.length, 1);
    assert.equal(generated.orphanRequirements.length, 0);
    assert.equal(generated.flow.generator, 'model');
    assert.equal(generated.flow.revision, 2);
    assert.deepEqual(generated.flow.model, { provider: 'test', model: 'fake' });

    // The title disappears: the requirement becomes an orphan instead of vanishing.
    const withoutTitle = await store.applyGeneratedGraph(created.id, {
      nodes: [
        { id: 'y1', type: 'start', stage: 'trigger', title: '客户下单' },
        { id: 'y2', type: 'step', stage: 'process', title: '创建订单' },
        { id: 'y3', type: 'end', stage: 'respond', title: '返回结果' },
      ],
      edges: [
        { from: 'y1', to: 'y2' },
        { from: 'y2', to: 'y3' },
      ],
    }, {});
    assert.equal(withoutTitle.orphanRequirements.length, 1);
    assert.equal(withoutTitle.orphanRequirements[0].text, '库存不足提示可预约');
    assert.equal(withoutTitle.orphanRequirements[0].fromNodeTitle, '校验库存');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('candidates merge keeps adopted and dismissed state', async () => {
  const { root, store } = await fixture();
  try {
    await store.applyIdentified([
      { key: 'order', name: '订单', summary: 'A', domainPaths: ['src/order'], evidence: [{ path: 'src/order/Order.java', label: '入口' }], confidence: 0.8 },
      { key: 'pay', name: '支付', summary: 'B', domainPaths: [], evidence: [], confidence: 0.6 },
    ], { status: 'ready' });
    let index = await store.list();
    assert.equal(index.candidates.length, 2);
    assert.ok(index.candidates.every((item) => item.state === 'new'));

    const adopted = await store.adoptCandidate('order');
    assert.equal(adopted.name, '订单');
    assert.equal(adopted.evidence.length, 1);
    index = await store.list();
    const orderCandidate = index.candidates.find((item) => item.key === 'order');
    assert.equal(orderCandidate.state, 'adopted');
    assert.equal(orderCandidate.businessId, adopted.id);

    await store.dismissCandidate('pay');

    // A second identification run must not resurrect the decisions.
    await store.applyIdentified([
      { key: 'order', name: '订单', summary: 'A2', domainPaths: [], evidence: [], confidence: 0.9 },
      { key: 'pay', name: '支付', summary: 'B2', domainPaths: [], evidence: [], confidence: 0.9 },
      { key: 'stock', name: '库存', summary: 'C', domainPaths: [], evidence: [], confidence: 0.7 },
    ], { status: 'ready' });
    index = await store.list();
    assert.equal(index.candidates.find((item) => item.key === 'order').state, 'adopted');
    assert.equal(index.candidates.find((item) => item.key === 'pay').state, 'dismissed');
    assert.equal(index.candidates.find((item) => item.key === 'stock').state, 'new');
    assert.equal(index.identify.candidateCount, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('payload exposes summaries with graphs for the platform', async () => {
  const { root, store } = await fixture();
  try {
    const created = await store.add({ name: '订单', domainPaths: ['src/order'] });
    await store.saveGraph(created.id, graph());
    const payload = await store.payload();
    assert.equal(payload.businessCount, 1);
    assert.equal(payload.businesses.length, 1);
    assert.equal(payload.businesses[0].id, created.id);
    assert.equal(payload.businesses[0].nodeCount, 3);
    assert.equal(payload.businesses[0].requirementCount, 1);
    assert.equal(payload.businesses[0].graph.nodes.length, 3);
    assert.deepEqual(payload.businesses[0].domainPaths, ['src/order']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('artifactFiles lists index and business files for the manifest', async () => {
  const { root, store } = await fixture();
  try {
    const created = await store.add({ name: '订单' });
    const files = await store.artifactFiles();
    assert.ok(files.includes('.arcvista/process/index.json'));
    assert.ok(files.includes(`.arcvista/process/businesses/${created.id}.json`));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('a corrupt business file reads as missing instead of throwing', async () => {
  const { root, store } = await fixture();
  try {
    const created = await store.add({ name: '订单' });
    const file = path.join(root, '.arcvista', 'process', 'businesses', `${created.id}.json`);
    await writeFile(file, '{ not json', 'utf8');
    assert.equal(await store.read(created.id), null);
    const listed = await store.list();
    assert.equal(listed.businesses.length, 0);
    const raw = JSON.parse(await readFile(path.join(root, '.arcvista', 'process', 'index.json'), 'utf8'));
    assert.equal(raw.schema, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('businessSummary counts graph content', async () => {
  const summary = businessSummary({
    id: 'order', name: '订单', summary: '', source: 'manual',
    flow: { status: 'ready', revision: 2, model: null },
    graph: { nodes: [{ requirements: [{ text: 'a' }, { text: 'b' }] }, {}], edges: [{}] },
    orphanRequirements: [{ text: 'x' }],
  });
  assert.equal(summary.nodeCount, 2);
  assert.equal(summary.edgeCount, 1);
  assert.equal(summary.requirementCount, 2);
  assert.equal(summary.orphanCount, 1);
  assert.equal(summary.flowStatus, 'ready');
});
