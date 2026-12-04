import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readArchifyArtifact, readDrilldownArtifact } from '../lib/archify.js';
import { startArchitectureJob, startDrilldownJob } from '../lib/archify-jobs.js';
import { createLlmBridge } from '../lib/llm.js';

function candidateFixture() {
  return {
    schema_version: 1,
    diagram_type: 'architecture',
    meta: { title: 'x', subtitle: 'y', quality_profile: 'showcase', output: 'architecture.html', locale: 'zh-CN' },
    components: [
      { id: 'web', type: 'frontend', label: 'Web', sublabel: 'React', pos: [80, 60], size: [180, 60] },
      { id: 'api', type: 'backend', label: 'API', sublabel: 'Spring Boot', pos: [80, 220], size: [180, 60] },
    ],
    boundaries: [],
    connections: [{ id: 'edge-web-api', from: 'web', to: 'api', variant: 'emphasis' }],
    cards: [{ dot: 'cyan', title: '入口', items: ['浏览器访问'] }],
  };
}

function fakeLlm(payload) {
  return {
    selection: () => ({ provider: 'test', model: 'fake-model' }),
    async *stream() {
      yield { type: 'text-delta', text: typeof payload === 'string' ? payload : JSON.stringify(payload) };
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };
}

function snapshotFixture() {
  return {
    version: '#1',
    coverage: 40,
    kind: '全栈应用',
    payload: {
      kind: '全栈应用',
      frameworks: ['React', 'Spring Boot'],
      modules: [
        { name: 'Web', unit: '前端', files: 3, type: 'React', desc: 'web' },
        { name: 'API', unit: '后端', files: 5, type: 'Spring Boot', desc: 'api' },
      ],
      endpoints: [{ method: 'GET', path: '/api/ping', service: 'API', auth: '公开' }],
      risks: [],
      map: {
        clients: [{ id: 'web', name: 'Web', tech: 'React' }],
        gateway: null,
        services: [{ id: 'api', name: 'API', tech: 'Spring Boot', apis: 1 }],
        libraries: [],
        data: [],
        edges: [{ from: 'web', to: 'api', kind: 'client' }],
      },
    },
  };
}

async function fixtureProject() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-job-'));
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'acme', private: true }));
  await mkdir(path.join(root, 'web'), { recursive: true });
  await writeFile(path.join(root, 'web', 'package.json'), JSON.stringify({ name: 'web' }));
  await mkdir(path.join(root, 'api'), { recursive: true });
  await writeFile(path.join(root, 'api', 'pom.xml'), '<project><artifactId>api</artifactId></project>');
  const snapshot = snapshotFixture();
  await mkdir(path.join(root, '.arcvista', 'snapshots'), { recursive: true });
  await writeFile(path.join(root, '.arcvista', 'snapshots', 'v001.json'), JSON.stringify(snapshot, null, 2));
  return { root, snapshot };
}

test('runs the architecture job through a DSH ReAct agent and tools', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'job-react', name: 'acme', path: root, stack: [] };
    let toolDefinition = null;
    const agents = {
      async create({ setup }) {
        const agentCtx = { tools: { register: (definition) => { toolDefinition = definition; return () => {}; }, restrict: () => {} } };
        await setup(agentCtx, {});
        return {
          agent: {
            async followup() {
              const result = await toolDefinition.execute({ candidate: candidateFixture() }, {});
              assert.equal(result.ok, true);
            },
            async whenIdle() {},
            async cancel() {},
          },
          async dispose() {},
        };
      },
    };
    const llm = { ...fakeLlm({ candidate: candidateFixture() }), react: () => ({ agents, tools: { register() {} } }) };
    const job = await startArchitectureJob({
      project,
      snapshot,
      llm,
      modelSelection: { provider: 'test', model: 'fake-model' },
      options: { version: '#1' },
    });
    await job.promise;
    const artifact = await readArchifyArtifact(project, '#1');
    assert.equal(artifact.available, true);
    assert.equal(artifact.status, 'ready');
    assert.equal(artifact.source, 'archify+react');
    assert.ok(artifact.stages.some((stage) => stage.key === 'react-1' && stage.details?.output));
    assert.ok(artifact.stages.some((stage) => stage.key === 'react-done'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('runs the model architecture job with stage timing and status', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'job-acme', name: 'acme', path: root, stack: [] };
    const job = await startArchitectureJob({
      project,
      snapshot,
      llm: fakeLlm({ candidate: candidateFixture() }),
      modelSelection: { provider: 'test', model: 'fake-model' },
      options: { version: '#1' },
    });
    assert.equal(job.started, true);
    await job.promise;
    const artifact = await readArchifyArtifact(project, { version: '#1' });
    assert.equal(artifact.available, true);
    assert.equal(artifact.status, 'ready');
    assert.equal(artifact.source, 'archify+model');
    assert.equal(artifact.nodes.length, 2);
    assert.equal(artifact.connections.length, 1);
    assert.ok(artifact.durationMs >= 0);
    assert.equal(artifact.model?.model, 'fake-model');
    assert.ok(artifact.stages.some((stage) => stage.key === 'model'));
    assert.ok(artifact.stages.some((stage) => stage.key === 'render'));
    const status = JSON.parse(await readFile(path.join(root, '.arcvista', 'archify', 'v001', 'status.json'), 'utf8'));
    assert.equal(status.status, 'ready');
    assert.equal(status.attempts, 1);
    assert.ok(Array.isArray(status.stages) && status.stages.length >= 3);
    const persisted = JSON.parse(await readFile(path.join(root, '.arcvista', 'snapshots', 'v001.json'), 'utf8'));
    assert.equal(persisted.payload.architecture.status, 'ready');
    assert.equal(persisted.payload.architecture.source, 'archify+model');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('architecture job reaches the model through the Host LLM bridge', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'job-bridge', name: 'acme', path: root, stack: [] };
    const raw = fakeLlm({ candidate: candidateFixture() });
    const ctx = {
      get(name) {
        if (name === 'llm') return raw;
        if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'deepseek', model: 'deepseek-flash' }) };
        return undefined;
      },
    };
    const bridge = createLlmBridge(ctx);
    const job = await startArchitectureJob({
      project,
      snapshot,
      llm: bridge,
      modelSelection: null,
      options: { version: snapshot.version },
    });
    await job.promise;
    const artifact = await readArchifyArtifact(project, { version: snapshot.version });
    assert.equal(artifact.available, true);
    assert.equal(artifact.source, 'archify+model');
    assert.equal(artifact.status, 'ready');
    assert.equal(artifact.model.model, 'deepseek-flash');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('fails directly when the model hits max tokens', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'job-compact', name: 'acme', path: root, stack: [] };
    let calls = 0;
    const llm = {
      selection: () => ({ provider: 'test', model: 'fake-model' }),
      async *stream() {
        calls += 1;
        yield { type: 'text-delta', text: '{"candidate":{"diagram_type":"architecture","components":[' };
        yield { type: 'finish', reason: { kind: 'length' } };
      },
    };
    const job = await startArchitectureJob({
      project,
      snapshot,
      llm,
      modelSelection: { provider: 'test', model: 'fake-model' },
      options: { version: snapshot.version },
    });
    await job.promise;
    const artifact = await readArchifyArtifact(project, { version: snapshot.version });
    assert.equal(artifact.available, false);
    assert.equal(artifact.status, 'failed');
    assert.match(artifact.error, /模型调用失败/);
    assert.match(artifact.error, /max-tokens|length/);
    assert.equal(calls, 1);
    assert.ok(!artifact.stages?.some((stage) => stage.key === 'model-compact'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('fails directly when the model is unavailable', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'job-reference', name: 'acme', path: root, stack: [] };
    const job = await startArchitectureJob({ project, snapshot, llm: null, modelSelection: null, options: { version: snapshot.version } });
    await job.promise;
    const artifact = await readArchifyArtifact(project, { version: snapshot.version });
    assert.equal(artifact.available, false);
    assert.equal(artifact.status, 'failed');
    assert.match(artifact.error, /模型不可用|LLM|模型/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('fails directly with the model error when the output is invalid', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'job-fallback', name: 'acme', path: root, stack: [] };
    const job = await startArchitectureJob({
      project,
      snapshot,
      llm: fakeLlm('this is not json'),
      modelSelection: { provider: 'test', model: 'fake-model' },
      options: { version: '#1' },
    });
    await job.promise;
    const artifact = await readArchifyArtifact(project, { version: '#1' });
    assert.equal(artifact.available, false);
    assert.equal(artifact.status, 'failed');
    assert.match(artifact.error, /模型调用失败/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('runs a drilldown job with sub-architecture and detail', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'job-drill', name: 'acme', path: root, stack: [] };
    const main = await startArchitectureJob({
      project,
      snapshot,
      llm: fakeLlm({ candidate: candidateFixture() }),
      modelSelection: { provider: 'test', model: 'fake-model' },
      options: { version: '#1' },
    });
    await main.promise;
    const drill = await startDrilldownJob({
      project,
      snapshot,
      nodeId: 'api',
      llm: fakeLlm({
        candidate: {
          ...candidateFixture(),
          components: [
            { id: 'api', type: 'backend', label: 'API', sublabel: 'Spring Boot', pos: [80, 60], size: [180, 60] },
            { id: 'web', type: 'frontend', label: 'Web', pos: [80, 220], size: [180, 60] },
          ],
          connections: [{ id: 'edge-web-api', from: 'web', to: 'api', variant: 'emphasis' }],
        },
        detail: {
          summary: '订单接口服务',
          responsibilities: ['订单创建', '订单查询'],
          entrypoints: [{ method: 'GET', path: '/api/ping', auth: '公开' }],
          data: [],
          dependencies: [{ name: 'Web', direction: 'upstream', label: 'HTTP' }],
          risks: [],
          evidence: [{ path: 'api/pom.xml', line: 1, end_line: 1, label: '服务清单' }],
        },
      }),
      modelSelection: { provider: 'test', model: 'fake-model' },
      options: { version: '#1' },
    });
    await drill.promise;
    const artifact = await readDrilldownArtifact(project, '#1', 'api');
    assert.equal(artifact.available, true);
    assert.equal(artifact.status, 'ready');
    assert.equal(artifact.detail.summary, '订单接口服务');
    assert.equal(artifact.detail.entrypoints[0].path, '/api/ping');
    assert.equal(artifact.detail.evidence[0].path, 'api/pom.xml');
    assert.ok(artifact.durationMs >= 0);
    assert.ok(artifact.stages.some((stage) => stage.key === 'model'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('runs a drilldown job through a DSH ReAct agent and tool', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'job-drill-react', name: 'acme', path: root, stack: [] };
    const main = await startArchitectureJob({
      project,
      snapshot,
      llm: fakeLlm({ candidate: candidateFixture() }),
      modelSelection: { provider: 'test', model: 'fake-model' },
      options: { version: '#1' },
    });
    await main.promise;
    let toolDefinition = null;
    const agents = {
      async create({ setup }) {
        const agentCtx = { tools: { register: (definition) => { toolDefinition = definition; return () => {}; }, restrict: () => {} } };
        await setup(agentCtx, {});
        return {
          agent: {
            async followup() {
              const result = await toolDefinition.execute({
                candidate: {
                  ...candidateFixture(),
                  components: [
                    { id: 'api', type: 'backend', label: 'API', sublabel: 'Spring Boot', pos: [80, 60], size: [180, 60] },
                    { id: 'web', type: 'frontend', label: 'Web', pos: [80, 220], size: [180, 60] },
                  ],
                  connections: [{ id: 'edge-web-api', from: 'web', to: 'api', variant: 'emphasis' }],
                },
                detail: { summary: '订单接口服务', responsibilities: ['订单创建'], entrypoints: [], data: [], dependencies: [], risks: [], evidence: [{ path: 'api/pom.xml', line: 1, end_line: 1, label: '服务清单' }] },
              }, {});
              assert.equal(result.ok, true);
            },
            async whenIdle() {},
            async cancel() {},
          },
          async dispose() {},
        };
      },
    };
    const llm = { ...fakeLlm({ candidate: candidateFixture() }), react: () => ({ agents, tools: { register() {} } }) };
    const drill = await startDrilldownJob({
      project,
      snapshot,
      nodeId: 'api',
      llm,
      modelSelection: { provider: 'test', model: 'fake-model' },
      options: { version: '#1' },
    });
    await drill.promise;
    const artifact = await readDrilldownArtifact(project, '#1', 'api');
    assert.equal(artifact.available, true);
    assert.equal(artifact.status, 'ready');
    assert.equal(artifact.source, 'archify+react');
    assert.equal(artifact.detail.summary, '订单接口服务');
    assert.ok(artifact.stages.some((stage) => stage.key === 'react-1' && stage.details?.output));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('reports a running job as interrupted after a host restart', async () => {
  const { root } = await fixtureProject();
  try {
    const project = { id: 'job-interrupted', name: 'acme', path: root, stack: [] };
    await mkdir(path.join(root, '.arcvista', 'archify', 'v001'), { recursive: true });
    await writeFile(path.join(root, '.arcvista', 'archify', 'v001', 'status.json'), JSON.stringify({
      version: '#1',
      status: 'running',
      stage: 'model',
      stageLabel: 'DSH 模型分析',
      progress: 40,
      startedAt: new Date(Date.now() - 60_000).toISOString(),
      updatedAt: new Date(Date.now() - 60_000).toISOString(),
    }, null, 2));
    const artifact = await readArchifyArtifact(project, { version: '#1' });
    assert.equal(artifact.available, false);
    assert.equal(artifact.status, 'interrupted');
    assert.match(artifact.error, /中断/);
    const persisted = JSON.parse(await readFile(path.join(root, '.arcvista', 'archify', 'v001', 'status.json'), 'utf8'));
    assert.equal(persisted.status, 'interrupted');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
