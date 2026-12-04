import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readArchifyArtifact, readDrilldownArtifact } from '../lib/archify.js';
import { startArchitectureJob, startDrilldownJob } from '../lib/archify-jobs.js';
import { ARCHIFY_TOOL_NAME, createArchifyAuthoringTool } from '../lib/archify-agent.js';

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
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-agent-'));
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

function candidateFixture({ webLabel = 'Web', webPos = [80, 60], webSize = [180, 60] } = {}) {
  return {
    schema_version: 1,
    diagram_type: 'architecture',
    meta: { title: 'x', subtitle: 'y', quality_profile: 'showcase', output: 'architecture.html', locale: 'zh-CN' },
    components: [
      { id: 'web', type: 'frontend', label: webLabel, sublabel: 'React', pos: webPos, size: webSize },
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
      let followups = 0;
      return {
        agent: {
          async followup() {
            followups += 1;
            await onRun(state.tool, followups);
          },
          async whenIdle() {},
          async cancel() {},
        },
        async dispose() {},
      };
    },
  };
  return { agents, state };
}

function llmWith(runtime) {
  return {
    selection: () => ({ provider: 'test', model: 'fake-model' }),
    react: () => ({ agents: runtime.agents, tools: null }),
  };
}

test('architecture job lets the DSH agent author and render through the Archify tool', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'agent-author', name: 'acme', path: root, stack: [] };
    const authored = candidateFixture({ webPos: [300, 70], webSize: [300, 78] });
    const runtime = fakeAgentRuntime(async (tool) => {
      assert.equal(tool.name, ARCHIFY_TOOL_NAME);
      const validated = await tool.execute({ candidate: authored, command: 'validate' }, {});
      assert.equal(validated.ok, true, validated.error);
      const rendered = await tool.execute({ candidate: authored, command: 'deliver' }, {});
      assert.equal(rendered.ok, true, rendered.error);
      assert.equal(rendered.componentCount, 2);
      assert.equal(rendered.connectionCount, 1);
    });
    const job = await startArchitectureJob({
      project,
      snapshot,
      llm: llmWith(runtime),
      modelSelection: { provider: 'test', model: 'fake-model' },
      options: { version: '#1' },
    });
    await job.promise;
    const artifact = await readArchifyArtifact(project, '#1');
    assert.equal(artifact.available, true);
    assert.equal(artifact.status, 'ready');
    assert.equal(artifact.source, 'archify+agent');
    assert.ok(artifact.stages.some((stage) => stage.key === 'archify-1' && stage.details?.output));
    assert.ok(artifact.stages.some((stage) => stage.key === 'archify-2'));
    assert.ok(artifact.stages.some((stage) => stage.key === 'archify-done'));
    const persisted = JSON.parse(await readFile(path.join(root, '.arcvista', 'archify', 'v001', 'candidate.json'), 'utf8'));
    assert.deepEqual(persisted.components[0].pos, [300, 70]);
    assert.deepEqual(persisted.components[0].size, [300, 78]);
    assert.equal(persisted.meta.quality_profile, 'showcase');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('returns Archify diagnostics and accepts a corrected candidate', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'agent-diagnostics', name: 'acme', path: root, stack: [] };
    const results = [];
    const runtime = fakeAgentRuntime(async (tool) => {
      const invalid = await tool.execute({ candidate: candidateFixture({ webLabel: 'A'.repeat(60) }), command: 'validate' }, {});
      results.push(invalid);
      assert.equal(invalid.ok, false);
      assert.ok(Array.isArray(invalid.diagnostics) && invalid.diagnostics.length > 0, JSON.stringify(invalid));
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
    await job.promise;
    const artifact = await readArchifyArtifact(project, '#1');
    assert.equal(artifact.status, 'ready');
    assert.match(results[0].diagnostics.join('\n'), /wider than component|overlap|label/i);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('falls back to the deterministic scan diagram when the host has no DSH agent service', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'agent-missing', name: 'acme', path: root, stack: [] };
    const llm = { selection: () => ({ provider: 'test', model: 'fake-model' }) };
    const job = await startArchitectureJob({ project, snapshot, llm, modelSelection: { provider: 'test', model: 'fake-model' }, options: { version: '#1' } });
    await job.promise;
    const artifact = await readArchifyArtifact(project, '#1');
    assert.equal(artifact.available, true);
    assert.equal(artifact.status, 'ready');
    assert.equal(artifact.source, 'scan-fallback');
    assert.match(artifact.warning, /回退/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('falls back to the scan diagram when the agent finishes without calling the Archify tool', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'agent-idle', name: 'acme', path: root, stack: [] };
    const runtime = fakeAgentRuntime(async () => {});
    const job = await startArchitectureJob({ project, snapshot, llm: llmWith(runtime), modelSelection: { provider: 'test', model: 'fake-model' }, options: { version: '#1' } });
    await job.promise;
    const artifact = await readArchifyArtifact(project, '#1');
    assert.equal(artifact.status, 'ready');
    assert.equal(artifact.source, 'scan-fallback');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('nudges an idle agent to call the Archify tool and still finishes', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'agent-nudge', name: 'acme', path: root, stack: [] };
    const runtime = fakeAgentRuntime(async (tool, followup) => {
      if (followup === 1) return;
      const rendered = await tool.execute({ candidate: candidateFixture(), command: 'deliver' }, {});
      assert.equal(rendered.ok, true, rendered.error);
    });
    const job = await startArchitectureJob({ project, snapshot, llm: llmWith(runtime), modelSelection: { provider: 'test', model: 'fake-model' }, options: { version: '#1' } });
    await job.promise;
    const artifact = await readArchifyArtifact(project, '#1');
    assert.equal(artifact.status, 'ready');
    assert.ok(artifact.stages.some((stage) => stage.key === 'archify-1'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('falls back to the scan diagram when the agent validates but never renders', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'agent-validate-only', name: 'acme', path: root, stack: [] };
    const runtime = fakeAgentRuntime(async (tool) => {
      const validated = await tool.execute({ candidate: candidateFixture(), command: 'validate' }, {});
      assert.equal(validated.ok, true, validated.error);
    });
    const job = await startArchitectureJob({ project, snapshot, llm: llmWith(runtime), modelSelection: { provider: 'test', model: 'fake-model' }, options: { version: '#1' } });
    await job.promise;
    const artifact = await readArchifyArtifact(project, '#1');
    assert.equal(artifact.status, 'ready');
    assert.equal(artifact.source, 'scan-fallback');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('drilldown lets the agent render the sub-architecture and node detail', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'agent-drilldown', name: 'acme', path: root, stack: [] };
    const mainRuntime = fakeAgentRuntime(async (tool) => {
      const rendered = await tool.execute({ candidate: candidateFixture(), command: 'deliver' }, {});
      assert.equal(rendered.ok, true, rendered.error);
    });
    const main = await startArchitectureJob({ project, snapshot, llm: llmWith(mainRuntime), modelSelection: { provider: 'test', model: 'fake-model' }, options: { version: '#1' } });
    await main.promise;
    const artifact = await readArchifyArtifact(project, '#1');
    assert.equal(artifact.status, 'ready');

    const drilled = candidateFixture();
    drilled.components = [
      { id: 'api', type: 'backend', label: 'API', sublabel: 'Spring Boot', pos: [80, 60], size: [180, 60] },
      { id: 'web', type: 'frontend', label: 'Web', pos: [80, 260], size: [180, 60] },
    ];
    const runtime = fakeAgentRuntime(async (tool) => {
      const rendered = await tool.execute({
        candidate: drilled,
        detail: {
          summary: '订单接口服务',
          responsibilities: ['订单创建'],
          entrypoints: [{ method: 'GET', path: '/api/ping', auth: '公开' }],
          data: [],
          dependencies: [],
          risks: [],
          evidence: [{ path: 'api/pom.xml', line: 1, end_line: 1, label: '服务清单' }],
        },
        command: 'deliver',
      }, {});
      assert.equal(rendered.ok, true, rendered.error);
    });
    const drill = await startDrilldownJob({ project, snapshot, nodeId: 'api', llm: llmWith(runtime), modelSelection: { provider: 'test', model: 'fake-model' }, options: { version: '#1' } });
    await drill.promise;
    const detailArtifact = await readDrilldownArtifact(project, '#1', 'api');
    assert.equal(detailArtifact.available, true);
    assert.equal(detailArtifact.status, 'ready');
    assert.equal(detailArtifact.source, 'archify+agent');
    assert.equal(detailArtifact.detail.summary, '订单接口服务');
    assert.equal(detailArtifact.detail.evidence[0].path, 'api/pom.xml');
    assert.ok(detailArtifact.stages.some((stage) => stage.key === 'archify-1'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('rejects unknown Archify tool commands before spawning the CLI', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-agent-tool-'));
  try {
    let spawned = 0;
    const { definition } = createArchifyAuthoringTool({
      dir,
      project: { id: 'tool-command', name: 'acme', path: dir },
      repository: null,
      run: async () => {
        spawned += 1;
        return { error: null, stdout: '{"ok":true}', stderr: '' };
      },
    });
    const result = await definition.execute({ candidate: candidateFixture(), command: 'shell' }, {});
    assert.equal(result.ok, false);
    assert.match(result.error, /command|命令/i);
    assert.equal(spawned, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
