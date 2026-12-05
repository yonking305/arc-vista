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

function toolCallChunk(args, id = 'call-1') {
  return [
    { type: 'block-start', index: 0, blockType: 'tool-call' },
    { type: 'tool-call-delta', index: 0, id, name: 'archify', argumentsDelta: JSON.stringify(args) },
    { type: 'block-end', index: 0, block: { type: 'tool-call', id, name: 'archify', arguments: JSON.stringify(args) } },
  ];
}

/** A fake LLM whose stream yields one scripted response per call. */
function fakeLlm(rounds) {
  let round = 0;
  return {
    selection: () => ({ provider: 'test', model: 'fake-model' }),
    async *stream() {
      const spec = rounds[Math.min(round, rounds.length - 1)];
      round += 1;
      for (const chunk of spec) yield chunk;
      yield { type: 'finish', reason: { kind: 'stop' } };
    },
  };
}

const textRound = (text = '好的') => [
  { type: 'block-start', index: 0, blockType: 'text' },
  { type: 'text-delta', index: 0, text },
  { type: 'block-end', index: 0, block: { type: 'text', text } },
];

async function startJob(root, snapshot, llm) {
  return startArchitectureJob({
    project: { id: `direct-${Math.random().toString(16).slice(2)}`, name: 'acme', path: root, stack: [] },
    snapshot,
    llm,
    modelSelection: { provider: 'test', model: 'fake-model' },
    options: { version: '#1' },
  });
}

test('renders the portrait through the direct model tool loop', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'direct-render', name: 'acme', path: root, stack: [] };
    const job = await startArchitectureJob({
      project,
      snapshot,
      llm: fakeLlm([toolCallChunk({ candidate: candidateFixture(), command: 'deliver' })]),
      modelSelection: { provider: 'test', model: 'fake-model' },
      options: { version: '#1' },
    });
    await job.promise;
    const artifact = await readArchifyArtifact(project, '#1');
    assert.equal(artifact.available, true);
    assert.equal(artifact.status, 'ready');
    assert.equal(artifact.source, 'archify+model');
    assert.ok(artifact.stages.some((stage) => stage.key === 'archify-1' && stage.details?.output));
    assert.ok(artifact.stages.some((stage) => stage.key === 'archify-done'));
    const persisted = JSON.parse(await readFile(path.join(root, '.arcvista', 'archify', 'v001', 'candidate.json'), 'utf8'));
    assert.deepEqual(persisted.components[0].pos, [80, 60]);
    assert.deepEqual(persisted.components[0].size, [180, 60]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('iterates validate and deliver and keeps model-authored geometry', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'direct-iterate', name: 'acme', path: root, stack: [] };
    const job = await startArchitectureJob({
      project,
      snapshot,
      llm: fakeLlm([
        toolCallChunk({ candidate: candidateFixture({ webPos: [300, 70], webSize: [300, 78] }), command: 'validate' }),
        toolCallChunk({ candidate: candidateFixture({ webPos: [300, 70], webSize: [300, 78] }), command: 'deliver' }, 'call-2'),
      ]),
      modelSelection: { provider: 'test', model: 'fake-model' },
      options: { version: '#1' },
    });
    await job.promise;
    const artifact = await readArchifyArtifact(project, '#1');
    assert.equal(artifact.status, 'ready');
    const persisted = JSON.parse(await readFile(path.join(root, '.arcvista', 'archify', 'v001', 'candidate.json'), 'utf8'));
    assert.deepEqual(persisted.components[0].pos, [300, 70]);
    assert.deepEqual(persisted.components[0].size, [300, 78]);
    assert.ok(artifact.stages.some((stage) => stage.key === 'archify-2'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('falls back to the scan diagram when the model never calls the tool', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'direct-no-tool', name: 'acme', path: root, stack: [] };
    const job = await startArchitectureJob({
      project,
      snapshot,
      llm: fakeLlm([textRound('这是 candidate 文本')]),
      modelSelection: { provider: 'test', model: 'fake-model' },
      options: { version: '#1' },
    });
    await job.promise;
    const artifact = await readArchifyArtifact(project, '#1');
    assert.equal(artifact.status, 'ready');
    assert.equal(artifact.source, 'scan-fallback');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('falls back to the scan diagram when the model service is unavailable', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'direct-no-llm', name: 'acme', path: root, stack: [] };
    const job = await startArchitectureJob({ project, snapshot, llm: null, modelSelection: null, options: { version: '#1' } });
    await job.promise;
    const artifact = await readArchifyArtifact(project, '#1');
    assert.equal(artifact.status, 'ready');
    assert.equal(artifact.source, 'scan-fallback');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('falls back to the scan diagram when the model only validates', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'direct-validate', name: 'acme', path: root, stack: [] };
    const job = await startArchitectureJob({
      project,
      snapshot,
      llm: fakeLlm([toolCallChunk({ candidate: candidateFixture(), command: 'validate' }), textRound()]),
      modelSelection: { provider: 'test', model: 'fake-model' },
      options: { version: '#1' },
    });
    await job.promise;
    const artifact = await readArchifyArtifact(project, '#1');
    assert.equal(artifact.status, 'ready');
    assert.equal(artifact.source, 'scan-fallback');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('drilldown renders a sub-architecture and node detail through the tool loop', async () => {
  const { root, snapshot } = await fixtureProject();
  try {
    const project = { id: 'direct-drill', name: 'acme', path: root, stack: [] };
    const main = await startArchitectureJob({
      project,
      snapshot,
      llm: fakeLlm([toolCallChunk({ candidate: candidateFixture(), command: 'deliver' })]),
      modelSelection: { provider: 'test', model: 'fake-model' },
      options: { version: '#1' },
    });
    await main.promise;
    const drilled = candidateFixture();
    drilled.components = [
      { id: 'api', type: 'backend', label: 'API', sublabel: 'Spring Boot', pos: [80, 60], size: [180, 60] },
      { id: 'web', type: 'frontend', label: 'Web', pos: [80, 260], size: [180, 60] },
    ];
    const drill = await startDrilldownJob({
      project,
      snapshot,
      nodeId: 'api',
      llm: fakeLlm([toolCallChunk({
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
      })]),
      modelSelection: { provider: 'test', model: 'fake-model' },
      options: { version: '#1' },
    });
    await drill.promise;
    const detailArtifact = await readDrilldownArtifact(project, '#1', 'api');
    assert.equal(detailArtifact.available, true);
    assert.equal(detailArtifact.status, 'ready');
    assert.equal(detailArtifact.source, 'archify+model');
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
    assert.equal(definition.name, ARCHIFY_TOOL_NAME);
    const result = await definition.execute({ candidate: candidateFixture(), command: 'shell' }, {});
    assert.equal(result.ok, false);
    assert.match(result.error, /command|命令/i);
    assert.equal(spawned, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
