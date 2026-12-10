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
const diagramStart = source.indexOf('    function ProcessDiagram(');
if (start < 0 || end < 0 || diagramStart < 0) throw new Error('ProcessPanel source not found in client.js');
const panelSource = source.slice(start, end);
const diagramSource = source.slice(diagramStart, start);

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
  const inner = node.props?.dangerouslySetInnerHTML?.__html ?? renderToString(node.children);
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
  const ChromeMark = () => null;
  const windowStub = {
    localStorage: { getItem: () => null, setItem: () => {} },
    sessionStorage: { getItem: () => null, setItem: () => {} },
    innerHeight: 900,
    addEventListener: () => {},
    removeEventListener: () => {},
    matchMedia: () => ({ matches: false }),
  };
  const factory = new Function(
    'React', 'h', 'useState', 'useEffect', 'useMemo', 'useRef', 'tr', 'ConfirmDialog', 'ChromeMark', 'ProcessDiagram', 'fetch', 'window', 'document',
    `${diagramSource}\n${panelSource}\nreturn ProcessPanel;`,
  );
  return factory(
    { createElement }, createElement, useState, useEffect, useMemo, useRef, tr, ConfirmDialog, ChromeMark, () => null,
    async () => { throw new Error('fetch must not run during render'); }, windowStub,
    { addEventListener: () => {}, removeEventListener: () => {} },
  );
}

function makeDiagramHarness() {
  const useState = (initial) => [typeof initial === 'function' ? initial() : initial, () => {}];
  const useEffect = () => {};
  const useMemo = (factory) => factory();
  const useRef = (initial) => ({ current: initial === undefined ? null : initial });
  const tr = (zh) => zh;
  const ChromeMark = () => null;
  const factory = new Function(
    'React', 'h', 'useState', 'useEffect', 'useMemo', 'useRef', 'tr', 'ChromeMark',
    `${diagramSource}\nreturn ProcessDiagram;`,
  );
  return factory({ createElement }, createElement, useState, useEffect, useMemo, useRef, tr, ChromeMark);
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
    width: 1500,
    height: 700,
    lanes: stages.map((stage, index) => ({ id: stage.id, label: stage.label, labelEn: stage.labelEn, number: `0${index + 1}`, x: 26, y: 26 + index * 108, w: 1448, h: 92 })),
    columns: stages.map((stage) => ({ id: stage.id, label: stage.label, labelEn: stage.labelEn, x: 26, w: 1448 })),
    nodes: [
      { id: 'n1', x: 26, y: 86, w: 236, h: 88, column: 0, row: 0, lane: 0, stage: 'trigger' },
      { id: 'n2', x: 326, y: 194, w: 236, h: 88, column: 1, row: 0, lane: 1, stage: 'validate' },
      { id: 'n3', x: 1226, y: 626, w: 236, h: 88, column: 4, row: 0, lane: 5, stage: 'respond' },
    ],
    edges: [
      { id: 'e1', from: 'n1', to: 'n2', kind: 'normal', label: '', d: 'M 262 130 H 326', labelX: 294, labelY: 120, labelW: 0 },
      { id: 'e2', from: 'n2', to: 'n3', kind: 'failure', label: '失败', d: 'M 562 238 V 626', labelX: 582, labelY: 432, labelW: 44 },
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
    false, // confirmRegen
    null, // deleteTarget
    false, // deleteBusy
    1, // diagramZoom
    extra.diagram || null, // diagram
    extra.diagramState || 'idle', // diagramState
    0, // diagramToken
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
  assert.match(html, /av-pc-card-del/);
});

test('detail page is view-only: no editor, no generator switch, no canvas controls', () => {
  const Panel = makeHarness(states({ view: 'flow' }));
  const html = renderToString(createElement(Panel, { project: { id: 'demo' }, modelSelection: null, options: {} }));
  assert.match(html, /重新生成/);
  assert.match(html, /适应画面/);
  assert.doesNotMatch(html, /生成方式/);
  assert.doesNotMatch(html, /av-pc-gen/);
  assert.doesNotMatch(html, /原生视图/);
  assert.doesNotMatch(html, /\+ 节点/);
  assert.doesNotMatch(html, /av-pc-panel/);
  assert.doesNotMatch(html, /av-pc-edge/);
  // the harness cannot fetch, so the diagram stays empty and the CTA shows
  assert.match(html, /还没有可用的原生图/);
  assert.match(html, /生成流程图/);
});

test('a running generation shows progress and disables regeneration', () => {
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
  assert.match(html, /av-pc-zoom/);
  assert.match(html, /Archify 生成/);
  assert.match(html, /未找到 Archify 子插件/);
  assert.match(html, /适应画面/);
  assert.doesNotMatch(html, /生成方式/);
  assert.match(html, /av-pc-empty/);
});

test('native diagram renders the authored SVG, legend and zoom controls', () => {
  const Diagram = makeDiagramHarness();
  const diagram = {
    available: true,
    width: 600,
    height: 320,
    svg: '<svg viewBox="0 0 600 320"><g data-node-id="a" data-node-kind="backend"><rect/></g></svg>',
    nodes: [{ id: 'a', kind: 'backend', label: '校验库存', sublabel: '核对可售库存', tag: 'decision' }],
    edges: [{ id: 'e1', from: 'a', to: 'b', label: '提交' }],
    legend: [{ kind: 'backend', label: '后端服务', count: 1 }],
  };
  const html = renderToString(createElement(Diagram, { diagram, artifact: '.arcvista/process/archify/order/flow.html', onOpenArtifact: () => {} }));
  assert.match(html, /av-pd-svg-host/);
  assert.match(html, /data-diagram="ready"/);
  assert.match(html, /data-nodes="1"/);
  assert.match(html, /av-pd-legend-item/);
  assert.match(html, /后端服务 1/);
  assert.match(html, /av-pd-foot/);
  assert.match(html, /av-pc-artifact-inline/);
  assert.match(html, /av-pc-artifact-open/);
});


test('diagram reader errors are shown to the user with a retry action', () => {
  const Panel = makeHarness(states({ view: 'flow', extra: { diagramState: 'artifact_too_large' } }));
  const html = renderToString(createElement(Panel, { project: { id: 'demo' }, modelSelection: null, options: {} }));
  assert.match(html, /原生图读取失败/);
  assert.match(html, /产物过大/);
  assert.match(html, /重试读取/);
});

test('oversized native diagrams are not mounted into the shadow root', () => {
  const Diagram = makeDiagramHarness();
  const diagram = {
    available: true,
    width: 600,
    height: 320,
    svg: '<svg viewBox="0 0 600 320"></svg>',
    nodes: Array.from({ length: 401 }, (_, index) => ({ id: `n${index}`, kind: 'backend', label: `n${index}` })),
    edges: [],
    legend: [],
  };
  const html = renderToString(createElement(Diagram, { diagram, artifact: '', onOpenArtifact: () => {} }));
  assert.match(html, /超出可渲染范围/);
  assert.doesNotMatch(html, /av-pd-svg-host/);
});


test('the portrait component keeps its local kindOf helper', () => {
  // The process module's cleanup once deleted this helper by accident; the
  // portrait then crashed at runtime with "kindOf is not defined".
  const source = readFileSync(CLIENT_FILE, 'utf8');
  const start = source.indexOf('function ArchifyArtifactView(');
  const end = source.indexOf('\n    function ', start + 10);
  assert.ok(start > 0 && end > start);
  const block = source.slice(start, end);
  assert.match(block, /const kindOf = \(id\) =>/);
  assert.match(block, /host\.querySelectorAll\('\[data-edge-from\]'\)/);
});
