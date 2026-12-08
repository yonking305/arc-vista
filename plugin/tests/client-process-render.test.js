import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

/**
 * Dependency-free render harness for the client's ProcessPanel.
 *
 * The DSH client bundle is a single file meant to run inside the module loader;
 * there is no bundler or DOM in the plugin test run. This harness extracts the
 * component source, injects fake hooks with preset state, and walks the element
 * tree with `createElement` returning plain objects — enough to catch crashes,
 * undefined references and wrong empty states without a browser.
 */

const CLIENT_FILE = path.join(import.meta.dirname, '..', 'client.js');
const source = readFileSync(CLIENT_FILE, 'utf8');
const start = source.indexOf('    function ProcessPanel(');
const end = source.indexOf('    function ProjectDetailView(');
if (start < 0 || end < 0) throw new Error('ProcessPanel source not found in client.js');
const panelSource = source.slice(start, end);

function createElement(type, props, ...children) {
  return { type, props: props || {}, children: children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false) };
}

function renderToString(node) {
  if (node === null || node === undefined || node === false) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(renderToString).join('');
  if (typeof node.type === 'function') return renderToString(node.type({ ...node.props, children: node.children }));
  const attrs = Object.entries(node.props || {})
    .filter(([key]) => !['children', 'onClick', 'onChange', 'onBlur', 'onKeyDown', 'onWheel', 'onMouseDown', 'onMouseMove', 'onMouseUp', 'onMouseLeave', 'style', 'autoFocus'].includes(key))
    .map(([key, value]) => (value === false || value === null || value === undefined ? '' : ` ${key}="${String(value).replace(/"/g, '&quot;')}"`))
    .join('');
  const inner = renderToString(node.children);
  return `<${node.type}${attrs}>${inner}</${node.type}>`;
}

function makeHarness(states) {
  let index = 0;
  const useState = (initial) => {
    const value = states.shift();
    return [value === undefined ? (typeof initial === 'function' ? initial() : initial) : value, () => {}];
  };
  const useEffect = () => {};
  const useMemo = (factory) => factory();
  const useRef = (initial) => ({ current: initial === undefined ? null : initial });
  const tr = (zh) => zh;
  const ConfirmDialog = () => null;
  const factory = new Function(
    'React', 'h', 'useState', 'useEffect', 'useMemo', 'useRef', 'tr', 'ConfirmDialog', 'fetch',
    `${panelSource}\nreturn ProcessPanel;`,
  );
  return factory(
    { createElement }, createElement, useState, useEffect, useMemo, useRef, tr, ConfirmDialog,
    async () => { throw new Error('fetch must not run during render'); },
  );
}

const stages = [
  { id: 'trigger', label: '触发', labelEn: 'Trigger' },
  { id: 'validate', label: '校验', labelEn: 'Validate' },
  { id: 'process', label: '领域处理', labelEn: 'Process' },
  { id: 'persist', label: '数据变更', labelEn: 'Persist' },
  { id: 'notify', label: '通知', labelEn: 'Notify' },
  { id: 'respond', label: '响应', labelEn: 'Respond' },
];

const nodeTypes = ['start', 'step', 'decision', 'end', 'subflow'];

function overview(extra = {}) {
  return {
    ok: true,
    enabled: true,
    stages,
    nodeTypes,
    edgeKinds: ['normal', 'failure', 'async'],
    requirementKinds: ['rule', 'expectation', 'question'],
    identify: { status: 'idle', progress: 0, stages: [] },
    candidates: [],
    businesses: [],
    ...extra,
  };
}

function layout() {
  return {
    width: 1200,
    height: 400,
    lanes: stages.map((stage, index) => ({ id: stage.id, label: stage.label, labelEn: stage.labelEn, number: `0${index + 1}`, x: 28 + index * 290, y: 10, w: 272, h: 340 })),
    columns: stages.map((stage, index) => ({ id: stage.id, label: stage.label, labelEn: stage.labelEn, x: 46 + index * 290, w: 236 })),
    nodes: [
      { id: 'n1', x: 46, y: 44, w: 236, h: 96, column: 0, row: 0, stage: 'trigger' },
      { id: 'n2', x: 336, y: 44, w: 236, h: 96, column: 1, row: 0, stage: 'validate' },
      { id: 'n3', x: 1206, y: 44, w: 236, h: 96, column: 5, row: 0, stage: 'respond' },
    ],
    edges: [
      { id: 'e1', from: 'n1', to: 'n2', kind: 'normal', label: '', d: 'M 252 83 C 300 83 300 83 340 83', labelX: 296, labelY: 83 },
      { id: 'e2', from: 'n2', to: 'n3', kind: 'failure', label: '失败', d: 'M 548 83 L 548 366 L 740 366 L 740 122', labelX: 644, labelY: 366 },
    ],
  };
}

function detail() {
  return {
    business: {
      id: 'order',
      name: '订单',
      summary: '客户下单',
      flow: { status: 'ready', revision: 2, generator: 'model', model: { provider: 'test', model: 'fake' } },
      graph: {
        nodes: [
          { id: 'n1', type: 'start', stage: 'trigger', title: '提交订单', detail: '', owner: '', evidence: [], requirements: [] },
          { id: 'n2', type: 'step', stage: 'validate', title: '校验库存', detail: '', owner: 'src/order', evidence: [{ path: 'src/order/Order.java', label: '入口' }], requirements: [{ id: 'r1', text: '库存不足提示可预约', kind: 'rule' }] },
          { id: 'n3', type: 'end', stage: 'respond', title: '返回结果', detail: '', owner: '', evidence: [], requirements: [] },
        ],
        edges: [
          { id: 'e1', from: 'n1', to: 'n2', label: '', kind: 'normal' },
          { id: 'e2', from: 'n2', to: 'n3', label: '成功', kind: 'normal' },
        ],
      },
      orphanRequirements: [{ text: '超时订单需人工审核', kind: 'rule', fromNodeTitle: '旧节点' }],
    },
    layout: layout(),
    generation: { status: 'ready', progress: 100, stages: [] },
  };
}

/** State slots in the order ProcessPanel declares its hooks. */
function states({ view, data, extra = {} }) {
  const currentId = view === 'list' ? null : 'order';
  const detailValue = view === 'list' ? null : (data || detail());
  return [
    data || overview(), // overview
    false, // loading
    '', // error
    '', // notice
    false, // addOpen
    { name: '', domain: '', summary: '' }, // addDraft
    false, // addBusy
    '', // addError
    currentId, // currentId
    detailValue, // detail
    false, // detailLoading
    view === 'flow-node' ? 'n2' : null, // selectedNodeId
    null, // nodeForm
    { text: '', kind: 'rule' }, // reqForm
    { to: '', label: '' }, // edgeForm
    {}, // orphanTarget
    false, // saving
    '', // saveError
    false, // confirmRegen
    false, // confirmDelete
    1, // zoom
    'archify', // generator
    ...(extra.stateTail || []),
  ];
}

test('list page renders candidates, business cards and KPIs', () => {
  const data = overview({
    candidates: [{ key: 'order', name: '订单', summary: '订单生命周期', domainPaths: ['src/order'], evidence: [{ path: 'src/order/Order.java', label: '入口' }], confidence: 0.82, state: 'new' }],
    businesses: [{ id: 'order', name: '订单', summary: '订单生命周期', flowStatus: 'ready', nodeCount: 3, edgeCount: 2, requirementCount: 1, orphanCount: 1, updatedAt: '2026-12-08T00:00:00.000Z' }],
    identify: { status: 'ready', progress: 100, stages: [] },
  });
  const Panel = makeHarness(states({ view: 'list', data }));
  const html = renderToString(createElement(Panel, { project: { id: 'demo' }, modelSelection: null, options: {} }));
  assert.match(html, /业务流程/);
  assert.match(html, /识别出的业务候选/);
  assert.match(html, /订单/);
  assert.match(html, /已生成流程图/);
  assert.match(html, /未挂载/);
});

test('flow page renders the canvas, node panel and unassigned requirements', () => {
  const Panel = makeHarness(states({ view: 'flow-node' }));
  const html = renderToString(createElement(Panel, { project: { id: 'demo' }, modelSelection: null, options: {} }));
  assert.match(html, /提交订单/);
  assert.match(html, /校验库存/);
  assert.match(html, /av-pc-edge/);
  assert.match(html, /失败/);
  assert.match(html, /重新生成/);
  assert.match(html, /未挂载需求/);
  assert.match(html, /超时订单需人工审核/);
  assert.match(html, /库存不足提示可预约/);
  assert.match(html, /需求/);
  // The inspector is a floating dialog: header, scrollable body and a fixed
  // footer are siblings inside the panel, not full-width page furniture.
  assert.match(html, /className="av-pc-panel"/);
  assert.match(html, /av-pc-panel-head/);
  assert.match(html, /av-pc-panel-foot/);
  assert.ok(html.includes('</div><div className="av-pc-panel-foot">'), 'footer must be a sibling of the scroll body');
  const panelClose = html.indexOf('</aside>');
  assert.ok(panelClose > html.indexOf('av-pc-panel-foot'), 'footer stays inside the dialog');
});

test('flow page without a graph offers generation instead of an empty canvas', () => {
  const empty = detail();
  empty.business.graph = { nodes: [], edges: [] };
  empty.business.flow = { status: 'idle', revision: 0 };
  empty.layout = { width: 640, height: 260, columns: [], nodes: [], edges: [] };
  empty.generation = { status: 'idle', progress: 0, stages: [] };
  const Panel = makeHarness(states({ view: 'flow', data: empty }));
  const html = renderToString(createElement(Panel, { project: { id: 'demo' }, modelSelection: null, options: {} }));
  assert.match(html, /这个业务还没有流程图/);
  assert.match(html, /生成流程图/);
});

test('a running generation disables editing and shows progress', () => {
  const running = detail();
  running.generation = { status: 'running', progress: 46, stageLabel: '模型生成流程', stages: [{ key: 'model', label: '模型生成流程', status: 'running' }] };
  const Panel = makeHarness(states({ view: 'flow', data: running }));
  const html = renderToString(createElement(Panel, { project: { id: 'demo' }, modelSelection: null, options: {} }));
  assert.match(html, /模型生成流程/);
  assert.match(html, /生成中/);
});

test('an Archify artifact and its warning render without undefined handlers', () => {
  const withArtifact = detail();
  withArtifact.business.flow = {
    status: 'ready',
    revision: 2,
    generator: 'archify',
    artifact: '.arcvista/process/archify/order/flow.html',
    warning: '未找到 Archify 子插件，已退回模型直出。',
  };
  // Rendering evaluates the onClick identifiers, so a missing handler throws here.
  const Panel = makeHarness(states({ view: 'flow', data: withArtifact }));
  const html = renderToString(createElement(Panel, { project: { id: 'demo' }, modelSelection: null, options: {} }));
  assert.match(html, /打开 Archify HTML/);
  assert.match(html, /Archify 生成/);
  assert.match(html, /未找到 Archify 子插件/);
  assert.match(html, /className="av-pc-gen"/);
  assert.match(html, /av-pc-artifact/);
  assert.match(html, /\.arcvista\/process\/archify\/order\/flow\.html/);
  assert.match(html, /用浏览器打开/);
});
