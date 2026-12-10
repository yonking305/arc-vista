import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EDGE_KINDS,
  PROCESS_STAGES,
  emptyGraph,
  layoutGraph,
  normalizeGraph,
  normalizeOrphans,
  remapRequirements,
  safeRelativePath,
  validateGraph,
} from '../lib/process/flow.js';

const sample = () => ({
  nodes: [
    { id: 'a', type: 'start', stage: 'trigger', title: '客户提交订单' },
    { id: 'b', type: 'step', stage: 'validate', title: '校验库存', requirements: [{ id: 'r1', text: '库存不足应提示可预约', kind: 'rule' }] },
    { id: 'c', type: 'decision', stage: 'process', title: '库存是否充足' },
    { id: 'd', type: 'step', stage: 'persist', title: '生成订单' },
    { id: 'e', type: 'end', stage: 'respond', title: '返回下单结果' },
  ],
  edges: [
    { id: 'e1', from: 'a', to: 'b' },
    { id: 'e2', from: 'b', to: 'c' },
    { id: 'e3', from: 'c', to: 'd', label: '充足' },
    { id: 'e4', from: 'c', to: 'b', label: '不足', kind: 'failure' },
    { id: 'e5', from: 'd', to: 'e' },
  ],
});

test('stages and enums are the documented fixed catalog', () => {
  assert.deepEqual(PROCESS_STAGES.map((stage) => stage.id), ['trigger', 'validate', 'process', 'persist', 'notify', 'respond']);
  assert.deepEqual(EDGE_KINDS, ['normal', 'failure', 'async']);
});

test('normalize coerces enums, drops dangling edges and self loops', () => {
  const graph = normalizeGraph({
    nodes: [
      { id: 'a', type: 'nope', stage: 'nope', title: '  读取参数  ' },
      { id: 'b', type: 'step', stage: 'validate', title: '校验' },
    ],
    edges: [
      { from: 'a', to: 'b' },
      { from: 'a', to: 'missing' },
      { from: 'b', to: 'b' },
      { from: 'a', to: 'b' },
    ],
  });
  // No start node in the input, so normalization prepends one.
  assert.equal(graph.nodes.length, 3);
  assert.equal(graph.nodes[0].type, 'start');
  assert.equal(graph.nodes[1].type, 'step');
  assert.equal(graph.nodes[1].stage, 'process');
  assert.equal(graph.nodes[1].title, '读取参数');
  // a -> b survives (deduped), plus the implicit start edge.
  assert.equal(graph.edges.length, 2);
  assert.ok(graph.edges.some((edge) => edge.from === graph.nodes[0].id && edge.to === 'a'));
  assert.ok(graph.warnings.some((warning) => warning.includes('连线')));
});

test('normalize adds a start node when the model omitted one', () => {
  const graph = normalizeGraph({ nodes: [{ id: 'b', type: 'step', stage: 'validate', title: '校验参数' }], edges: [] });
  assert.equal(graph.nodes[0].type, 'start');
  assert.equal(graph.nodes[0].stage, 'trigger');
  assert.equal(graph.edges.length, 1);
  assert.equal(graph.edges[0].to, graph.nodes[1].id);
});

test('normalize caps node and requirement counts', () => {
  const nodes = Array.from({ length: 80 }, (_, index) => ({ id: `n${index}`, type: 'step', stage: 'process', title: `步骤 ${index}` }));
  const graph = normalizeGraph({
    nodes,
    edges: [],
  });
  assert.equal(graph.nodes.length, 60);
  const manyRequirements = normalizeGraph({
    nodes: [{ title: '步骤', type: 'step', requirements: Array.from({ length: 40 }, (_, index) => ({ text: `需求 ${index}` })) }],
    edges: [],
  });
  assert.equal(manyRequirements.nodes[1].requirements.length, 20);
});

test('validate reports missing start and unreachable nodes', () => {
  assert.equal(validateGraph(emptyGraph()).ok, false);
  const graph = normalizeGraph({ nodes: [{ id: 'a', type: 'start', stage: 'trigger', title: '开始' }, { id: 'b', type: 'step', stage: 'process', title: '孤立步骤' }], edges: [] });
  const result = validateGraph(graph);
  assert.equal(result.ok, true);
  assert.ok(result.warnings.some((warning) => warning.includes('无法从开始节点到达')));
});

test('layout places one column per stage and keeps every node', () => {
  const graph = normalizeGraph(sample());
  const layout = layoutGraph(graph);
  assert.equal(layout.nodes.length, graph.nodes.length);
  assert.equal(layout.columns.length, 6);
  const start = layout.nodes.find((node) => node.stage === 'trigger');
  const end = layout.nodes.find((node) => node.stage === 'respond');
  assert.ok(end.x > start.x);
  assert.ok(layout.width > end.x);
  assert.ok(layout.height > end.y);
  for (const edge of layout.edges) {
    assert.ok(edge.d.startsWith('M '));
    assert.ok(Number.isFinite(edge.labelX));
  }
});

test('layout routes every edge orthogonally and keeps backward wires in the canvas', () => {
  const graph = normalizeGraph(sample());
  const layout = layoutGraph(graph);
  for (const edge of layout.edges) {
    assert.ok(!edge.d.includes('C'), `edge ${edge.id} must not use a bezier`);
    assert.ok(edge.d.startsWith('M '));
    // orthogonal polylines only: straight lines and rounded corners
    assert.ok(/^[MLQ\d\s.,-]+$/.test(edge.d), `edge ${edge.id} must stay orthogonal: ${edge.d}`);
    assert.ok(edge.labelY > 0 && edge.labelY < layout.height);
  }
  const back = layout.edges.find((edge) => edge.id === 'e4');
  assert.ok(back);
  assert.ok(back.d.length > 10, 'backward wires still carry a route');
});

test('empty graph still produces a usable canvas size', () => {
  const layout = layoutGraph(emptyGraph());
  assert.ok(layout.width > 0 && layout.height > 0);
  assert.deepEqual(layout.nodes, []);
});

test('remap keeps requirements by exact title and orphans anything else', () => {
  const previous = normalizeGraph(sample());
  const next = {
    nodes: [
      { id: 'b', type: 'step', stage: 'validate', title: '校验库存' },
      { id: 'z', type: 'step', stage: 'process', title: '库存是否充足' },
      { id: 'e', type: 'end', stage: 'respond', title: '结束' },
    ],
    edges: [{ from: 'b', to: 'z' }, { from: 'z', to: 'e' }],
  };
  const remapped = remapRequirements(previous, next);
  const inventory = remapped.graph.nodes.find((node) => node.title === '校验库存');
  assert.equal(inventory.requirements.length, 1);
  assert.equal(remapped.orphanRequirements.length, 0);

  // Reusing the same node id with a different title must NOT re-attach the
  // requirement to an unrelated step.
  const renamed = remapRequirements(previous, {
    nodes: [
      { id: 'b', type: 'step', stage: 'validate', title: '校验购物车' },
      { id: 'z', type: 'end', stage: 'respond', title: '结束' },
    ],
    edges: [{ from: 'b', to: 'z' }],
  });
  assert.equal(renamed.graph.nodes.find((node) => node.title === '校验购物车').requirements.length, 0);
  assert.equal(renamed.orphanRequirements.length, 1);
  assert.equal(renamed.orphanRequirements[0].text, '库存不足应提示可预约');

  const dropped = remapRequirements(previous, {
    nodes: [{ id: 'a', type: 'start', stage: 'trigger', title: '开始' }, { id: 'e', type: 'end', stage: 'respond', title: '结束' }],
    edges: [{ from: 'a', to: 'e' }],
  });
  assert.equal(dropped.orphanRequirements.length, 1);
  assert.equal(dropped.orphanRequirements[0].text, '库存不足应提示可预约');
});

test('normalizeOrphans dedupes and defaults kind', () => {
  const orphans = normalizeOrphans([
    { text: '  同一需求  ' },
    { text: '同一需求', kind: 'nope' },
    { text: '' },
    { text: '另一条', kind: 'question' },
  ]);
  assert.equal(orphans.length, 2);
  assert.equal(orphans[0].kind, 'rule');
  assert.equal(orphans[1].kind, 'question');
});

test('safeRelativePath rejects absolute paths and traversal', () => {
  assert.equal(safeRelativePath('src/main/java'), 'src/main/java');
  assert.equal(safeRelativePath('/etc/passwd'), '');
  assert.equal(safeRelativePath('../../etc/passwd'), '');
  assert.equal(safeRelativePath('C:/windows'), '');
  assert.equal(safeRelativePath('src\\main'), 'src/main');
});


test('overlapping edge labels are dodged instead of spinning forever', () => {
  // Two edges in the same column pair land on the same labelX; their channel
  // offset differs by 9px (< the 14px collision window), so the old dodge loop
  // never changed its collision input and blocked the host thread.
  const graph = normalizeGraph({
    nodes: [
      { id: 'a', type: 'start', stage: 'trigger', title: 'A', col: 0 },
      { id: 'b', type: 'step', stage: 'trigger', title: 'B', col: 0 },
      { id: 'x', type: 'step', stage: 'validate', title: 'X', col: 2 },
      { id: 'y', type: 'step', stage: 'validate', title: 'Y', col: 2 },
    ],
    edges: [
      { id: 'e1', from: 'a', to: 'x', label: '完成', kind: 'normal' },
      { id: 'e2', from: 'b', to: 'y', label: '完成', kind: 'failure' },
    ],
  });
  const layout = layoutGraph(graph);
  const labels = layout.edges.filter((edge) => edge.label).map((edge) => edge.labelY);
  assert.equal(labels.length, 2);
  assert.notEqual(labels[0], labels[1], 'colliding labels must be stacked apart');
});
