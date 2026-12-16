import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ProjectRegistry } from '../lib/registry.js';
import { createLlmBridge } from '../lib/llm.js';
import { createArcVistaHandler } from '../lib/http.js';
import { cleanDescriptionText } from '../lib/manifest.js';

import { createDshBridge } from '../lib/dsh.js';
import { diffSnapshots } from '../lib/diff.js';
import { scanProject } from '../lib/scanner.js';
import { buildArchitectureContext } from '../lib/archify-context.js';
import { detectProject } from '../lib/manifest.js';
import { sanitizeCandidate } from '../lib/portrait.js';
import { scanComet } from '../lib/comet.js';
import { probePlatformHealth } from '../lib/platform-health.js';

function fakeArchitectureLlm() {
  const candidate = {
    schema_version: 1,
    diagram_type: 'architecture',
    meta: { title: 'Acme', subtitle: '', quality_profile: 'showcase', output: 'architecture.html', locale: 'zh-CN' },
    components: [
      { id: 'web', type: 'frontend', label: 'Web', sublabel: 'React', pos: [80, 60], size: [180, 60] },
      { id: 'api', type: 'backend', label: 'API', sublabel: 'Spring Boot', pos: [80, 220], size: [180, 60] },
    ],
    boundaries: [],
    connections: [{ id: 'edge', from: 'web', to: 'api', variant: 'emphasis' }],
    cards: [{ dot: 'cyan', title: '入口', items: ['浏览器'] }],
  };
  return {
    selection: () => ({ provider: 'test', model: 'fake-model' }),
    async *stream() {
      yield { type: 'text-delta', text: JSON.stringify({ candidate }) };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
    async listProviders() { return [{ id: 'test', name: 'Test' }]; },
    async listModels() { return [{ id: 'fake-model', name: 'Fake Model' }]; },
    react() {
      return {
        agents: {
          async create(options) {
            const tools = {
              definition: null,
              register(definition) { this.definition = definition; return () => {}; },
              restrict() {},
              guard() {},
              schemas() { return []; },
            };
            const agentCtx = { tools, systemPrompt: { section() {} } };
            await options.setup?.(agentCtx);
            return {
              agent: {
                async followup() {
                  const result = await tools.definition.execute({ candidate, command: 'deliver' }, {});
                  if (!result.ok) throw new Error(result.error);
                },
                async whenIdle() {},
                async cancel() {},
              },
              async dispose() {},
            };
          },
        },
      };
    },
  };
}

function fakeDescriptionLlm() {
  return {
    selection: () => ({ provider: 'test', model: 'fake-description' }),
    async resolveSelection() { return { provider: 'test', model: 'fake-description' }; },
    async *stream() {
      yield { type: 'text-delta', text: JSON.stringify({ description: '一个用于测试 README 模型摘要的项目。' }) };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };
}

async function fixtureProject() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-project-'));
  const write = async (rel, content) => {
    const file = path.join(root, rel);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  };
  await write('README.md', '# Acme\n\nA small commerce project used by ArcVista tests.\n');
  await write('package.json', JSON.stringify({ name: 'acme-workspace', private: true, workspaces: ['apps/*'] }, null, 2));
  await write('apps/web/package.json', JSON.stringify({ name: '@acme/web', dependencies: { react: '^19.0.0', vite: '^6.0.0' } }, null, 2));
  await write('apps/mini/package.json', JSON.stringify({ name: '@acme/mini', dependencies: { '@tarojs/taro': '^4.0.0' } }, null, 2));
  await write('server/pom.xml', '<project><artifactId>acme-api</artifactId><dependencies><dependency><artifactId>spring-boot-starter-web</artifactId></dependency></dependencies></project>');
  await write('apps/wechat/project.config.json', JSON.stringify({ projectname: 'wechat-mini' }));
  await write('apps/wechat/app.json', JSON.stringify({ pages: ['pages/index/index'] }));
  await write('apps/wechat/app.wxss', '');
  await write('apps/wechat/pages/index/index.js', 'Page({});');
  await write('new-bie/requirements.txt', 'fastapi\n');
  await write('new-bie/main.py', 'print("ok")\n');
  await write('server/src/main/java/com/acme/order/OrderController.java', [
    'package com.acme.order;',
    'import org.springframework.web.bind.annotation.*;',
    '@RestController',
    '@RequestMapping("/api/orders")',
    'public class OrderController {',
    '  @GetMapping("/{id}")',
    '  public String get() { return "ok"; }',
    '  @PostMapping',
    '  public String create() { return "ok"; }',
    '}',
  ].join('\n'));
  await write('server/src/test/java/com/acme/order/OrderControllerTest.java', 'class OrderControllerTest {}');
  await write('docs/comet/changes/order/brief.md', '# Outcome\n\nShip order checkout for guest buyers.\n');
  await write('docs/comet/changes/order/specs/order/spec.md', '# Order\n\n## Requirements\n\n### Requirement: Checkout\n\nCheckout SHALL work for guests.\n');
  await write('docs/comet/changes/order/comet-state.yaml', [
    'schema: comet.native.v4',
    'name: order',
    'phase: build',
    'status: active',
    'created_at: 2026-12-01T02:00:00.000Z',
    'owner: chen',
    'target_at: 2026-12-20T00:00:00.000Z',
    'acceptance:',
    '  - id: A1',
    '    text: Checkout works for guests.',
    '    result: passed',
    '  - id: A2',
    '    text: Confirmation shows delivery estimates.',
    '    result: pending',
    '',
  ].join('\n'));
  await write('pnpm-lock.yaml', 'lockfileVersion: 9\n');
  await write('docker-compose.yml', 'services:\n  mysql:\n    image: mysql:8\n  redis:\n    image: redis:7\n  kafka:\n    image: kafka\n');
  return root;
}

test('description cleaning removes README badges and dangling HTML', () => {
  const raw = '<div> <a href="https://gitee.com/jianmu-dev/jianmu"> <img src="https://gitee.com/badge.svg" alt="gitee star"/> </a> </div>\n\n> 一个用于编排 DevOps 流程的开源工具。';
  assert.equal(cleanDescriptionText(raw), '一个用于编排 DevOps 流程的开源工具。');
  assert.equal(cleanDescriptionText("<img src='https://img.shields.io/badge/x.svg'"), '');
});

test('README description endpoint summarizes through the DSH model', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-readme-'));
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-readme-data-'));
  await writeFile(path.join(root, 'README.md'), '# Demo\n\nThis project helps teams observe services and dependencies safely.\n');
  const registry = new ProjectRegistry(dataDir);
  const handler = createArcVistaHandler({ registry, llm: fakeDescriptionLlm(), dataDir, picker: null });
  const server = createServer((req, res) => { handler(req, res); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/arcvista`;
  try {
    const response = await fetch(`${base}/api/directory/describe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: root, name: 'demo' }),
    });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.description, '一个用于测试 README 模型摘要的项目。');
    assert.equal(data.source, 'readme-llm');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('README description returns the model suggested type and catalog tags', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-readme-type-'));
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-readme-type-data-'));
  await writeFile(path.join(root, 'README.md'), '# Demo\n\nThis project helps teams observe services and dependencies safely.\n');
  const registry = new ProjectRegistry(dataDir);
  const llm = {
    async resolveSelection() { return { provider: 'test', model: 'fake-config' }; },
    async *stream() {
      yield { type: 'text-delta', text: JSON.stringify({ description: '一个前端观测项目。', projectType: 'frontend', tags: ['React', 'Vite', 'Unknown'] }) };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };
  const handler = createArcVistaHandler({ registry, llm, dataDir, picker: null });
  const server = createServer((req, res) => { handler(req, res); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/arcvista`;
  try {
    const response = await fetch(`${base}/api/directory/describe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: root, name: 'demo' }),
    });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.projectType, 'frontend');
    assert.deepEqual(data.tags, ['React', 'Vite']);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('serves the Graphify graph and report artifacts', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-graphify-api-'));
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-graphify-api-data-'));
  await mkdir(path.join(root, 'graphify-out'), { recursive: true });
  await writeFile(path.join(root, 'graphify-out', 'graph.json'), JSON.stringify({
    nodes: [
      { key: 'a', attributes: { label: 'a.js', sourceFile: 'a.js', sourceLocation: 'L1', community: 1, communityLabel: 'one' } },
      { key: 'b', attributes: { label: 'b.js', sourceFile: 'b.js', sourceLocation: 'L1', community: 2, communityLabel: 'two' } },
    ],
    edges: [{ key: 'a->b', source: 'a', target: 'b', attributes: { relation: 'imports' } }],
  }));
  await writeFile(path.join(root, 'graphify-out', 'GRAPH_REPORT.md'), '# Report\n\n## Summary\n\n- Nodes: 2\n');
  await writeFile(path.join(root, 'graphify-out', 'graph.html'), '<!doctype html><title>graph</title>');
  const registry = new ProjectRegistry(dataDir);
  const opened = [];
  const handler = createArcVistaHandler({ registry, llm: null, dataDir, picker: null, openExternal: async (url) => { opened.push(url); return true; } });
  const server = createServer((req, res) => { handler(req, res); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/arcvista`;
  try {
    await registry.add({ projectPath: root, name: 'graph' });
    const graph = await fetch(`${base}/api/projects/graph/graphify/graph?maxNodes=100`).then((response) => response.json());
    assert.equal(graph.nodes.length, 2);
    assert.equal(graph.edges.length, 1);
    assert.equal(graph.truncated, false);
    const report = await fetch(`${base}/api/projects/graph/graphify/report`).then((response) => response.json());
    assert.match(report.text, /Summary/);
    const openedGraph = await fetch(`${base}/api/projects/graph/graphify/open`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(openedGraph.status, 200);
    assert.match(opened.at(-1), /graphify-out[\\/]graph\.html$/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('scanner identifies units, endpoints and comet without source upload', async () => {
  const root = await fixtureProject();
  try {
    const scan = await scanProject(root, { projectId: 'acme' });
    assert.equal(scan.kind, '多项目组合');
    assert.equal(scan.units.filter((unit) => unit.type === 'backend').length, 2);
    assert.equal(scan.units.filter((unit) => unit.type === 'frontend').length, 1);
    assert.equal(scan.units.filter((unit) => unit.type === 'mini').length, 2);
    assert.ok(scan.endpoints.some((endpoint) => endpoint.path === '/api/orders/{id}'));
    assert.ok(scan.endpoints.some((endpoint) => endpoint.path === '/api/orders'));
    const orderEndpoint = scan.endpoints.find((endpoint) => endpoint.path === '/api/orders/{id}');
    assert.equal(orderEndpoint.module, 'OrderController');
    assert.equal(orderEndpoint.moduleLabel, '订单');
    assert.ok(orderEndpoint.name);
    assert.ok(orderEndpoint.file.endsWith('OrderController.java'));
    assert.equal(scan.comet.detected, true);
    const ids = scan.units.map((unit) => unit.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(scan.map.clients.length, 3);
    assert.equal(scan.map.services.length, 2);
    assert.equal(scan.map.data.length, 3);
    assert.equal(scan.requirements.length, 1);
    assert.equal(scan.requirements[0].source, 'comet');
    assert.match(scan.requirements[0].id, /^WF-[0-9a-f]{29}$/);
    assert.equal(scan.requirements[0].id, scan.workflow.changes[0].requirementId);
    assert.equal(scan.requirements[0].stage, '开发');
    assert.equal(scan.requirements[0].progress, 50);
    assert.equal(scan.workflow.detected, true);
    assert.equal(scan.workflow.changes[0].workflow, 'native');
    assert.ok(scan.map.edges.length >= 1);
    assert.ok(scan.health > 0 && scan.health <= 96);
    assert.ok(scan.counts.files >= 8);
    const context = await buildArchitectureContext({
      project: { name: 'acme', path: root, kind: '多项目组合', stack: [] },
      snapshot: { version: '#1', coverage: scan.coverage, health: scan.health, payload: scan },
    });
    assert.equal(context.stats.reference, undefined);
    assert.doesNotMatch(context.text, /已有 Archify|Reference Web/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

async function waitForArchitecture(base, projectId, version, timeoutMs = 15_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const data = await fetch(`${base}/api/projects/${projectId}/archify?version=${encodeURIComponent(version)}`).then((response) => response.json());
    if (data.available || data.status === 'failed' || data.status === 'interrupted') {
      await new Promise((resolve) => setTimeout(resolve, 300));
      return data;
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error('architecture job did not finish');
}

test('analyzer writes .arcvista snapshot and registry entry', async () => {
  const root = await fixtureProject();
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-data-'));
  try {
    const registry = new ProjectRegistry(dataDir);
    const { project } = await registry.add({ projectPath: root, name: 'acme' });
    const { analyzeProject } = await import('../lib/analyzer.js');
    const result = await analyzeProject({ project, registry, llm: fakeArchitectureLlm(), useModel: false, commit: false });
    assert.equal(result.snapshot.version, '#1');
    assert.equal(result.snapshot.kind, '多项目组合');
    assert.equal(result.artifactCommit.committed, false);
    assert.equal(result.architecture.status, 'queued');
    assert.equal(result.architecture.version, '#1');
    await result.architectureJob?.promise;
    const artifact = JSON.parse(await readFile(path.join(root, '.arcvista', 'snapshots', 'v001.json'), 'utf8'));
    assert.equal(artifact.version, '#1');
    assert.match(artifact.payload.readme, /Acme/);
    assert.equal(artifact.payload.architecture.status, 'ready');
    assert.ok(artifact.payload.architecture.artifact.endsWith('.arcvista/archify/v001/architecture.html'));
    assert.ok(artifact.payload.wiki.articles.length >= 4);
    assert.equal(artifact.payload.workflow.changes[0].workflow, 'native');
    assert.match(artifact.payload.workflow.changes[0].requirementId, /^WF-[0-9a-f]{29}$/);
    assert.ok(result.wiki.articles.some((article) => article.id === 'overview'));
    const overview = await readFile(path.join(root, '.arcvista', 'wiki', 'overview.md'), 'utf8');
    assert.match(overview, /系统概览/);
    const updated = await registry.get(project.id);
    assert.equal(updated.latestVersion, '#1');
    assert.equal(updated.kind, '多项目组合');
    const second = await analyzeProject({ project, registry, llm: fakeArchitectureLlm(), useModel: false, commit: false });
    assert.equal(second.snapshot.version, '#2');
    await second.architectureJob?.promise;
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('sanitizeCandidate drops sources and repository metadata for an unsupported provider', async () => {
  const root = await fixtureProject();
  try {
    await writeFile(path.join(root, 'source.txt'), '1\n2\n3\n');
    const candidate = {
      diagram_type: 'architecture',
      components: [{ id: 'a', type: 'backend', label: 'A', sources: [{ path: 'source.txt', line: 1 }] }],
      connections: [],
    };
    const clean = sanitizeCandidate(candidate, { path: root }, { url: 'https://example.com/repo.git', provider: 'git', revision: 'a'.repeat(40) });
    assert.equal(clean.components[0].sources, undefined);
    assert.equal(clean.meta.repository, undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('architecture context ignores existing diagram candidates', async () => {
  const root = await fixtureProject();
  try {
    await mkdir(path.join(root, 'docs', 'architecture', 'modules'), { recursive: true });
    await writeFile(path.join(root, 'docs', 'architecture', 'modules', 'candidate.json'), JSON.stringify({
      diagram_type: 'architecture',
      components: [
        { id: 'web', type: 'frontend', label: 'Docs Web', pos: [40, 60], size: [140, 56] },
        { id: 'api', type: 'backend', label: 'Docs API', pos: [40, 180], size: [140, 56] },
      ],
      connections: [{ id: 'docs-edge', from: 'web', to: 'api', fromSide: 'bottom', toSide: 'top' }],
    }));
    const scan = await scanProject(root);
    const context = await buildArchitectureContext({
      project: { name: 'acme', path: root, kind: '多项目组合', stack: [] },
      snapshot: { version: '#1', payload: scan },
    });
    assert.equal(context.stats.reference, undefined);
    assert.doesNotMatch(context.text, /Docs Web|已有 Archify/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('analysis forwards the global model maxTokens and timeout to summary and Wiki calls', async () => {
  const root = await fixtureProject();
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-model-options-'));
  try {
    const registry = new ProjectRegistry(dataDir);
    const { project } = await registry.add({ projectPath: root, name: 'acme' });
    const calls = [];
    const llm = {
      selection: () => ({ provider: 'test', model: 'fake-model' }),
      async enrich(scan, options) {
        calls.push(['enrich', options]);
        return { skipped: false, meta: { status: 'ok' }, summary: '模型摘要', kind: '多项目组合', confidence: 80, dddLevel: '部分落地', risks: [] };
      },
      async enrichWiki(wiki, scan, options) {
        calls.push(['wiki', options]);
        return { changed: false, meta: { status: 'ok' } };
      },
    };
    const { analyzeProject } = await import('../lib/analyzer.js');
    await analyzeProject({ project, registry, llm, useModel: true, architecture: false, modelMaxTokens: 65536, modelTimeoutMs: 120000 });
    assert.equal(calls.length, 2);
    assert.equal(calls[0][1].maxTokens, 65536);
    assert.equal(calls[0][1].timeoutMs, 120000);
    assert.equal(calls[1][1].maxTokens, 65536);
    assert.equal(calls[1][1].timeoutMs, 120000);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('sanitizeCandidate clamps or drops source lines past EOF', async () => {
  const root = await fixtureProject();
  try {
    await writeFile(path.join(root, 'five-lines.txt'), '1\n2\n3\n4\n5\n');
    const candidate = {
      diagram_type: 'architecture',
      components: [
        { id: 'a', type: 'backend', label: 'A', sources: [{ path: 'five-lines.txt', line: 1, end_line: 99 }] },
        { id: 'b', type: 'backend', label: 'B', sources: [{ path: 'five-lines.txt', line: 99, end_line: 120 }] },
      ],
      connections: [],
    };
    const clean = sanitizeCandidate(candidate, { path: root }, { url: 'https://gitee.com/example/repo.git', provider: 'gitee', revision: 'a'.repeat(40) });
    assert.equal(clean.components[0].sources[0].end_line, 5);
    assert.equal(clean.components[1].sources[0].line, undefined);
    assert.equal(clean.components[1].sources[0].end_line, undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('llm bridge resolves services lazily and falls back to the first catalog model', async () => {
  let llm = null;
  let modelService = null;
  const ctx = {
    get(name) {
      if (name === 'llm') return llm;
      if (name === 'agentDefaultModel') return modelService;
      return undefined;
    },
  };
  const bridge = createLlmBridge(ctx);
  assert.equal(bridge.selection(), null);
  llm = {
    async listProviders() { return [{ id: 'deepseek', name: 'DeepSeek' }]; },
    async listModels() { return [{ id: 'deepseek-chat', name: 'DeepSeek Chat' }]; },
  };
  assert.deepEqual(await bridge.resolveSelection(null), { provider: 'deepseek', model: 'deepseek-chat' });
  modelService = { currentSelection: () => ({ provider: 'deepseek', model: 'deepseek-flash', reasoningEffort: 'high' }) };
  assert.deepEqual(await bridge.resolveSelection(null), { provider: 'deepseek', model: 'deepseek-flash', reasoningEffort: 'high' });
});

test('llm bridge sends DSH GenerateOptions with messages instead of a prompt field', async () => {
  let captured = null;
  const fakeCtx = {
    get(name) {
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'deepseek', model: 'deepseek-flash' }) };
      if (name === 'llm') {
        return {
          async *stream(options) {
            captured = options;
            yield { type: 'text-delta', text: '{"summary":"一个有订单域的商城","kind":"多项目组合","confidence":91,"dddLevel":"部分落地","risks":["需要补充接口契约"]}' };
            yield { type: 'finish', reason: { kind: 'stop' } };
          },
        };
      }
      return undefined;
    },
  };
  const bridge = createLlmBridge(fakeCtx);
  const result = await bridge.enrich({ name: 'acme', kind: '多项目组合', frameworks: [], units: [], endpoints: [], risks: [], readme: '' });
  assert.equal(result.meta.status, 'ok');
  assert.equal(result.summary, '一个有订单域的商城');
  assert.equal(result.confidence, 91);
  assert.equal(captured.provider, 'deepseek');
  assert.equal(captured.model, 'deepseek-flash');
  assert.equal(captured.prompt, undefined);
  assert.ok(Array.isArray(captured.messages));
  assert.equal(captured.messages[0].role, 'user');
  assert.equal(captured.messages[0].content[0].type, 'text');
  assert.ok(captured.messages[0].content[0].text.includes('acme'));

  const chunks = [];
  for await (const chunk of bridge.stream({ provider: 'deepseek', model: 'deepseek-flash', messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }] })) chunks.push(chunk);
  assert.equal(chunks[0].type, 'text-delta');
  assert.equal(chunks.at(-1).type, 'finish');
});

test('plugin HTTP API imports, analyzes and lists snapshots', async () => {
  const root = await fixtureProject();
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-api-'));
  const registry = new ProjectRegistry(dataDir);
  const opened = [];
  const fakeWeb = { urlFor: ({ projectId, tab, theme }) => `http://127.0.0.1:9999/?token=test&project=${projectId || ''}&tab=${tab || ''}&theme=${theme || ''}` };
  const handler = createArcVistaHandler({ registry, llm: fakeArchitectureLlm(), dataDir, picker: null, openExternal: async (url) => { opened.push(url); return true; }, getWeb: () => fakeWeb });
  const server = createServer((req, res) => { handler(req, res); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/arcvista`;
  try {
    const health = await fetch(`${base}/health`).then((response) => response.json());
    assert.equal(health.ok, true);

    const openedResponse = await fetch(`${base}/api/open-web`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectId: 'acme', tab: 'modules', theme: 'day' }),
    });
    assert.equal(openedResponse.status, 200);
    const openedBody = await openedResponse.json();
    assert.equal(openedBody.url, fakeWeb.urlFor({ projectId: 'acme', tab: 'modules', theme: 'day' }));
    assert.equal(opened.at(-1), openedBody.url);

    const created = await fetch(`${base}/api/projects`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: root, name: 'acme' }),
    });
    assert.equal(created.status, 201);
    const createdBody = await created.json();
    assert.equal(createdBody.project.id, 'acme');

    const analyzed = await fetch(`${base}/api/projects/acme/analyze`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ useModel: false }),
    });
    assert.equal(analyzed.status, 200);
    const analyzedBody = await analyzed.json();
    assert.equal(analyzedBody.snapshot.version, '#1');
    assert.equal(analyzedBody.model, null);

    const architecture = await waitForArchitecture(base, 'acme', '#1');
    assert.equal(architecture.available, true);
    assert.equal(architecture.status, 'ready');

    const snapshots = await fetch(`${base}/api/projects/acme/snapshots`).then((response) => response.json());
    assert.equal(snapshots.items.length, 1);
    assert.equal(snapshots.items[0].version, '#1');

    const detail = await fetch(`${base}/api/projects/acme/snapshots/%231`).then((response) => response.json());
    assert.equal(detail.version, '#1');
    assert.equal(detail.payload.readme.length > 0, true);
    assert.equal(detail.payload.architecture.status, 'ready');

    const archify = await fetch(`${base}/api/projects/acme/archify?version=%231`).then((response) => response.json());
    assert.equal(archify.available, true);
    assert.equal(archify.version, '#1');
    assert.equal(archify.status, 'ready');
    assert.match(archify.svg, /<svg/);

    const projects = await fetch(`${base}/api/projects`).then((response) => response.json());
    assert.equal(projects.items[0].latestSnapshot.version, '#1');

    const removedProject = await fetch(`${base}/api/projects/acme`, { method: 'DELETE' });
    assert.equal(removedProject.status, 200);
    assert.equal((await removedProject.json()).artifactsRemoved, true);
    assert.equal(existsSync(path.join(root, '.arcvista')), false);
    assert.equal(existsSync(path.join(root, 'README.md')), true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('project config API creates, patches and reports modules needing analysis', async () => {
  const root = await fixtureProject();
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-config-'));
  const registry = new ProjectRegistry(dataDir);
  const handler = createArcVistaHandler({ registry, llm: null, dataDir, picker: null });
  const server = createServer((req, res) => { handler(req, res); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/arcvista`;
  try {
    const config = await fetch(`${base}/api/config`).then((response) => response.json());
    assert.equal(config.projectTypes.length, 3);
    assert.equal(config.modules.length, 9);
    assert.deepEqual(config.defaults.frontend, ['overview', 'portrait', 'codegraph', 'conventions', 'wiki', 'process', 'impact', 'workflow']);

    const created = await fetch(`${base}/api/projects`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: root, name: 'acme', projectType: 'mixed', tags: ['React', 'Vite'], configSource: 'model' }),
    });
    assert.equal(created.status, 201);
    const createdBody = await created.json();
    assert.equal(createdBody.project.projectType, 'mixed');
    assert.deepEqual(createdBody.project.enabledModules, config.defaults.mixed);

    await mkdir(path.join(root, '.arcvista', 'snapshots'), { recursive: true });
    await writeFile(path.join(root, '.arcvista', 'snapshots', 'v001.json'), JSON.stringify({
      version: '#1',
      payload: {
        config: { enabledModules: config.defaults.frontend },
        units: [],
        modules: [],
        endpoints: [],
        map: { clients: [], services: [], gateway: null, libraries: [], data: [], edges: [] },
        risks: [],
        conventions: null,
        workflow: null,
        codeGraph: null,
        requirements: [],
        wiki: null,
        architecture: null,
      },
    }));

    const patched = await fetch(`${base}/api/projects/acme/config`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectType: 'frontend' }),
    });
    assert.equal(patched.status, 200);
    const patchBody = await patched.json();
    assert.equal(patchBody.project.projectType, 'frontend');
    assert.deepEqual(patchBody.project.enabledModules, config.defaults.frontend);
    assert.equal(patchBody.resetModules, true);
    assert.deepEqual(patchBody.needsReanalysis, []);

    const added = await fetch(`${base}/api/projects/acme/config`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabledModules: ['overview', 'endpoints'] }),
    });
    const addedBody = await added.json();
    assert.deepEqual(addedBody.project.enabledModules, ['overview', 'endpoints']);
    assert.deepEqual(addedBody.needsReanalysis, ['endpoints']);

    const invalidType = await fetch(`${base}/api/projects/acme/config`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectType: 'nope' }),
    });
    assert.equal(invalidType.status, 400);
    assert.equal((await invalidType.json()).error, 'invalid_project_type');

    const unknownModule = await fetch(`${base}/api/projects/acme/config`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabledModules: ['nope'] }),
    });
    assert.equal(unknownModule.status, 400);
    assert.equal((await unknownModule.json()).error, 'unknown_module');

    const codegraph = await fetch(`${base}/api/projects/acme/codegraph`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(codegraph.status, 409);
    assert.equal((await codegraph.json()).error, 'module_disabled');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('project removal deletes only the selected artifact directories', async () => {
  const root = await fixtureProject();
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-remove-'));
  const registry = new ProjectRegistry(dataDir);
  const handler = createArcVistaHandler({ registry, llm: null, dataDir, picker: null });
  const server = createServer((req, res) => { handler(req, res); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/arcvista`;
  try {
    const created = await fetch(`${base}/api/projects`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: root, name: 'acme' }),
    });
    assert.equal(created.status, 201);
    await mkdir(path.join(root, '.arcvista'), { recursive: true });
    await mkdir(path.join(root, '.comet'), { recursive: true });
    await mkdir(path.join(root, 'graphify-out'), { recursive: true });
    await writeFile(path.join(root, 'graphify-out', 'graph.json'), '{"nodes":[]}\n');

    const invalid = await fetch(`${base}/api/projects/acme`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ remove: ['../outside'] }),
    });
    assert.equal(invalid.status, 400);
    assert.equal(existsSync(path.join(root, '.comet')), true);

    const removed = await fetch(`${base}/api/projects/acme`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ remove: ['.comet', 'graphify-out'] }),
    });
    assert.equal(removed.status, 200);
    const body = await removed.json();
    assert.equal(body.artifactsRemoved, true);
    assert.deepEqual(body.removedArtifacts.sort(), ['.comet', 'graphify-out']);
    assert.deepEqual(body.missingArtifacts, []);
    assert.equal(existsSync(path.join(root, '.arcvista')), true);
    assert.equal(existsSync(path.join(root, '.comet')), false);
    assert.equal(existsSync(path.join(root, 'graphify-out')), false);
    assert.equal(existsSync(path.join(root, 'README.md')), true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('project removal keeps artifacts when the selection is empty', async () => {
  const root = await fixtureProject();
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-remove-none-'));
  const registry = new ProjectRegistry(dataDir);
  const handler = createArcVistaHandler({ registry, llm: null, dataDir, picker: null });
  const server = createServer((req, res) => { handler(req, res); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/arcvista`;
  try {
    const created = await fetch(`${base}/api/projects`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: root, name: 'acme' }),
    });
    assert.equal(created.status, 201);
    await mkdir(path.join(root, '.arcvista'), { recursive: true });
    const removed = await fetch(`${base}/api/projects/acme`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ remove: [] }),
    });
    assert.equal(removed.status, 200);
    const body = await removed.json();
    assert.equal(body.artifactsRemoved, false);
    assert.deepEqual(body.removedArtifacts, []);
    assert.deepEqual(body.missingArtifacts, []);
    assert.equal(existsSync(path.join(root, '.arcvista')), true);
    assert.equal(existsSync(path.join(root, 'README.md')), true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('sync sends metadata without local paths or README content', async () => {
  const root = await fixtureProject();
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-sync-'));
  const registry = new ProjectRegistry(dataDir);
  const handler = createArcVistaHandler({ registry, llm: fakeArchitectureLlm(), dataDir, picker: null });
  const server = createServer((req, res) => { handler(req, res); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/arcvista`;
  let received = null;
  const platform = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      received = JSON.parse(body);
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise((resolve) => platform.listen(0, '127.0.0.1', resolve));
  try {
    await fetch(`${base}/api/projects`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: root, name: 'acme' }),
    });
    await fetch(`${base}/api/projects/acme/analyze`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ useModel: false }),
    });
    await waitForArchitecture(base, 'acme', '#1');
    const response = await fetch(`${base}/api/projects/acme/sync`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ platformUrl: `http://127.0.0.1:${platform.address().port}` }),
    });
    assert.equal(response.status, 200);
    assert.equal(received.project.slug, 'acme');
    assert.equal(received.project.path, undefined);
    assert.equal(received.project.projectType, 'mixed');
    assert.ok(received.project.enabledModules.includes('overview'));
    assert.ok(Array.isArray(received.project.tags));
    assert.equal(received.snapshot.payload.readme, null);
    assert.equal(received.snapshot.payload.git, null);
    assert.equal(received.requirements.length, 1);
    assert.match(received.requirements[0].id, /^WF-[0-9a-f]{29}$/);
  } finally {
    await new Promise((resolve) => platform.close(resolve));
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});


test('DSH bridge normalizes profile bundles', async () => {
  const manager = {
    async listBundles() {
      return [
        { name: 'dsh-arcvista', version: '1.0.0', installed: true, enabled: true, removable: true, official: false, availability: 'profile', meta: { description: { zh: '观界插件', en: 'ArcVista' } }, rows: [] },
        { name: '@deepseek-ai/dsh-base', version: '0.2.0', installed: false, enabled: true, removable: false, official: true, availability: 'installation', rows: [] },
      ];
    },
    async setBundleEnabled(name, enabled) { return { target: name, enabled }; },
  };
  const ctx = { get: (name) => (name === 'pluginManager' ? manager : null) };
  const bridge = createDshBridge(ctx);
  assert.equal(bridge.available(), true);
  const items = await bridge.listBundles();
  assert.equal(items.length, 2);
  assert.equal(items[0].name, 'dsh-arcvista');
  assert.equal(items[0].description, '观界插件');
  assert.equal(items[0].installed, true);
});


test('local snapshot diff reports endpoint and module changes', () => {
  const from = { version: '#1', health: 70, endpointCount: 1, moduleCount: 1, riskCount: 0, coverage: 0, payload: { endpoints: [{ method: 'GET', path: '/api/a', service: 'api', auth: '登录' }], modules: [{ name: 'api', files: 1 }], risks: [] } };
  const to = { version: '#2', health: 74, endpointCount: 2, moduleCount: 2, riskCount: 0, coverage: 0, payload: { endpoints: [{ method: 'GET', path: '/api/a', service: 'api', auth: '公开' }, { method: 'POST', path: '/api/b', service: 'api', auth: '登录' }], modules: [{ name: 'api', files: 2 }, { name: 'web', files: 1 }], risks: [{ title: 'risk' }] } };
  const result = diffSnapshots(from, to);
  assert.equal(result.delta.endpointsAdded, 1);
  assert.equal(result.delta.endpointsChanged, 1);
  assert.equal(result.delta.modulesAdded, 1);
  assert.equal(result.delta.risksAdded, 1);
  assert.equal(result.changes.endpoints.changed[0].fields[0], 'auth');
});


test('manifest detection reads package.json name and stack', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-manifest-'));
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'atlas-web', version: '2.1.0', description: 'Customer-facing web console', dependencies: { react: '^19.0.0', vite: '^6.0.0', express: '^4.0.0' } }));
  const detected = await detectProject(root);
  await rm(root, { recursive: true, force: true });
  assert.equal(detected.name, 'atlas-web');
  assert.equal(detected.version, '2.1.0');
  assert.equal(detected.description, 'Customer-facing web console');
  assert.equal(detected.kind, '全栈应用');
  assert.ok(detected.stack.includes('React'));
  assert.deepEqual(detected.manifests, ['package.json']);
});

test('manifest detection reads pom.xml artifactId', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-manifest-'));
  await writeFile(path.join(root, 'pom.xml'), '<project><artifactId>acme-api</artifactId><version>1.4.0</version><dependency><artifactId>spring-boot-starter-web</artifactId></dependency></project>');
  const detected = await detectProject(root);
  await rm(root, { recursive: true, force: true });
  assert.equal(detected.name, 'acme-api');
  assert.equal(detected.kind, 'Java 服务');
  assert.ok(detected.stack.includes('Spring Boot'));
});


test('manifest detection reads csproj assembly name', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-manifest-'));
  await writeFile(path.join(root, 'Acme.Api.csproj'), '<Project><PropertyGroup><AssemblyName>Acme.Api</AssemblyName></PropertyGroup></Project>');
  const detected = await detectProject(root);
  await rm(root, { recursive: true, force: true });
  assert.equal(detected.name, 'Acme.Api');
  assert.equal(detected.kind, '.NET 项目');
  assert.ok(detected.stack.includes('.NET'));
});


test('platform health probe reads /api/health', async () => {
  const server = createServer((req, res) => {
    res.writeHead(req.url === '/api/health' ? 200 : 404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, name: 'arcvista-platform', version: '1.0.0' }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const result = await probePlatformHealth(`http://127.0.0.1:${address.port}`);
  await new Promise((resolve) => server.close(resolve));
  assert.equal(result.ok, true);
  assert.equal(result.status, 'online');
  assert.equal(result.version, '1.0.0');
  assert.ok(result.latencyMs >= 0);
});


test('comet dashboard reads OpenSpec change artifacts', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-comet-'));
  const change = path.join(root, 'openspec', 'changes', 'order');
  await mkdir(change, { recursive: true });
  await writeFile(path.join(change, 'proposal.md'), '# Order checkout\n\nImplement checkout.\n');
  await writeFile(path.join(change, 'design.md'), '# Design\n\nUse a queue.\n');
  await writeFile(path.join(change, 'tasks.md'), '# Tasks\n\n- [x] API\n- [ ] UI\n');
  await writeFile(path.join(change, '.openspec.yaml'), 'phase: build\nowner: chen\n');
  const dashboard = await scanComet(root);
  await rm(root, { recursive: true, force: true });
  assert.equal(dashboard.detected, true);
  assert.equal(dashboard.counts.total, 1);
  assert.equal(dashboard.changes[0].title, 'Order checkout');
  assert.equal(dashboard.changes[0].phase, 'build');
  assert.equal(dashboard.changes[0].tasks.done, 1);
  assert.equal(dashboard.changes[0].tasks.total, 2);
});
