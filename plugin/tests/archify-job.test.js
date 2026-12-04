import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readArchifyArtifact } from '../lib/archify.js';
import { startArchitectureJob } from '../lib/archify-jobs.js';
import { createLlmBridge } from '../lib/llm.js';

function candidateFixture() {
  return {
    schema_version: 1,
    diagram_type: 'architecture',
    meta: { title: 'x', subtitle: 'y', quality_profile: 'showcase', output: 'architecture.html', locale: 'zh-CN' },
    components: [
      { id: 'web', type: 'frontend', label: 'Web', sublabel: 'React', pos: [80, 60], size: [180, 60] },
      { id: 'api', type: 'backend', label: 'API', sublabel: 'Spring Boot', pos: [80, 260], size: [180, 60] },
    ],
    boundaries: [],
    connections: [{ id: 'edge-web-api', from: 'web', to: 'api', variant: 'emphasis' }],
    cards: [{ dot: 'cyan', title: '入口', items: ['浏览器访问'] }],
  };
}

function fakeAgentRuntime(onRun) {
  const state = { tool: null };
  const tools = {
    register(definition) {
      state.tool = definition;
      return () => {};
    },
    restrict() {},
    guard() {},
    schemas() {
      return [];
    },
  };
  const agents = {
    async create(options) {
      const agentCtx = { tools, systemPrompt: { section() {} }, get() { return undefined; } };
      await options.setup?.(agentCtx);
      return {
        agent: {
          async followup() {
            await onRun(state.tool);
          },
          async whenIdle() {},
          async cancel() {},
        },
        async dispose() {},
      };
    },
  };
  return { agents, tools, state };
}

function llmWith(runtime) {
  return {
    selection: () => ({ provider: 'test', model: 'fake-model' }),
    react: () => ({ agents: runtime.agents, tools: runtime.tools }),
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

test('runs the architecture job through the DSH agent and records stage timing', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'job-agent', name: 'acme', path: root, stack: [] };
    const runtime = fakeAgentRuntime(async (tool) => {
      const rendered = await tool.execute({ candidate: candidateFixture(), command: 'deliver' }, {});
      assert.equal(rendered.ok, true, rendered.error);
    });
    const job = await startArchitectureJob({
      project,
      snapshot,
      llm: llmWith(runtime),
      modelSelection: { provider: 'test', model: 'fake-model' },
      options: { version: '#1' },
    });
    assert.equal(job.started, true);
    await job.promise;
    const artifact = await readArchifyArtifact(project, { version: '#1' });
    assert.equal(artifact.available, true);
    assert.equal(artifact.status, 'ready');
    assert.equal(artifact.source, 'archify+agent');
    assert.equal(artifact.nodes.length, 2);
    assert.equal(artifact.connections.length, 1);
    assert.ok(artifact.durationMs >= 0);
    assert.equal(artifact.model?.model, 'fake-model');
    assert.ok(artifact.stages.some((stage) => stage.key === 'model'));
    assert.ok(artifact.stages.some((stage) => stage.key === 'archify-1'));
    const status = JSON.parse(await readFile(path.join(root, '.arcvista', 'archify', 'v001', 'status.json'), 'utf8'));
    assert.equal(status.status, 'ready');
    assert.equal(status.attempts, 1);
    assert.ok(Array.isArray(status.stages) && status.stages.length >= 3);
    const persisted = JSON.parse(await readFile(path.join(root, '.arcvista', 'snapshots', 'v001.json'), 'utf8'));
    assert.equal(persisted.payload.architecture.status, 'ready');
    assert.equal(persisted.payload.architecture.source, 'archify+agent');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('architecture job reaches the agent through the Host bridge', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'job-bridge', name: 'acme', path: root, stack: [] };
    const runtime = fakeAgentRuntime(async (tool) => {
      const rendered = await tool.execute({ candidate: candidateFixture(), command: 'deliver' }, {});
      assert.equal(rendered.ok, true, rendered.error);
    });
    const ctx = {
      get(name) {
        if (name === 'agents') return runtime.agents;
        if (name === 'tools') return runtime.tools;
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
    assert.equal(artifact.source, 'archify+agent');
    assert.equal(artifact.status, 'ready');
    assert.equal(artifact.model.model, 'deepseek-flash');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('falls back to the scan diagram when the model service is unavailable', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'job-no-llm', name: 'acme', path: root, stack: [] };
    const job = await startArchitectureJob({ project, snapshot, llm: null, modelSelection: null, options: { version: snapshot.version } });
    await job.promise;
    const artifact = await readArchifyArtifact(project, { version: snapshot.version });
    assert.equal(artifact.available, true);
    assert.equal(artifact.status, 'ready');
    assert.equal(artifact.source, 'scan-fallback');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('falls back to the scan diagram when the scoped agent cannot start', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'job-agent-error', name: 'acme', path: root, stack: [] };
    const llm = {
      selection: () => ({ provider: 'test', model: 'fake-model' }),
      react: () => ({
        agents: {
          async create() {
            throw new Error('agents.create refused this session');
          },
        },
      }),
    };
    const job = await startArchitectureJob({ project, snapshot, llm, modelSelection: { provider: 'test', model: 'fake-model' }, options: { version: '#' } });
    await job.promise;
    const artifact = await readArchifyArtifact(project, { version: '#1' });
    assert.equal(artifact.available, true);
    assert.equal(artifact.status, 'ready');
    assert.equal(artifact.source, 'scan-fallback');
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
      stageLabel: 'DSH Agent 分析',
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
