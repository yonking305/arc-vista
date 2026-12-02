import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { getCodeGraphState, startCodeGraphJob } from '../lib/codegraph-jobs.js';

async function waitForJob(project, timeoutMs = 10_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const state = await getCodeGraphState(project);
    if (state.job && ['ready', 'failed', 'interrupted'].includes(state.job.status)) return state;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('job did not finish');
}

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-cg-job-'));
  const dir = path.join(root, '.arcvista', 'snapshots');
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'v001.json'), JSON.stringify({
    version: '#1', health: 80, endpointCount: 0, moduleCount: 0, riskCount: 0, coverage: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    payload: { endpoints: [], modules: [], risks: [], units: [] },
  }));
  return root;
}

test('reports the real Graphify artifact only after it is written', async () => {
  const root = await fixture();
  try {
    const project = { id: `cg-artifact-${Date.now()}`, name: 'acme', path: root };
    const graphPath = path.join(root, '.arcvista', 'codegraph', 'graphify.json');
    let state = await getCodeGraphState(project);
    assert.equal(state.graphFile.exists, false);
    assert.equal(state.graphFile.path, graphPath);
    await mkdir(path.dirname(graphPath), { recursive: true });
    await writeFile(graphPath, '{"files":[]}\n');
    state = await getCodeGraphState(project);
    assert.equal(state.graphFile.exists, true);
    assert.equal(state.graphFile.path, graphPath);
    assert.ok(state.graphFile.size > 0);
    assert.ok(state.graphFile.updatedAt);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('fails fast when the project has no snapshot', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-cg-empty-'));
  try {
    const project = { id: `cg-empty-${Date.now()}`, name: 'empty', path: root };
    startCodeGraphJob({ project, deps: { resolveGraphify: async () => ({ source: 'fake', version: '9.9.9' }) } });
    const state = await waitForJob(project);
    assert.equal(state.job.status, 'failed');
    assert.match(state.job.error, /快照/);
    assert.equal(state.job.stages[0].status, 'failed');
    assert.ok(state.job.durationMs >= 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('records Graphify stages, elapsed time and the model insight', async () => {
  const root = await fixture();
  try {
    const project = { id: `cg-ok-${Date.now()}`, name: 'acme', path: root };
    const deps = {
      resolveGraphify: async () => ({ source: 'bundled', version: '1.9.7' }),
      buildGraphify: async () => ({
        graph: { engine: 'graphify', calls: 2, imports: 1, edges: [{ from: 'a', to: 'b' }], stats: { nodes: 3, edges: 4 } },
        output: 'indexed',
        durationMs: 7,
        runtime: { source: 'bundled', version: '1.9.7' },
      }),
      analyzeProject: async () => ({
        snapshot: {
          version: '#2',
          payload: {
            codeGraph: { engine: 'graphify', calls: 2, imports: 1, edges: [{ from: 'a', to: 'b' }], stats: { nodes: 3, edges: 4 } },
            map: { edges: [] },
            units: [],
          },
        },
      }),
    };
    const llm = {
      summarizeCodeGraph: async () => ({ summary: '解读', hubs: [], risks: [], reading: [], meta: { model: 'fake-model' } }),
    };
    startCodeGraphJob({ project, llm, deps });
    const state = await waitForJob(project);
    assert.equal(state.job.status, 'ready');
    assert.equal(state.job.engine, 'graphify');
    assert.equal(state.job.version, '#2');
    assert.equal(state.job.insight.summary, '解读');
    assert.deepEqual(state.job.stages.map((stage) => stage.key), ['prepare', 'engine', 'index', 'snapshot', 'insight']);
    assert.ok(state.job.stages.every((stage) => stage.status === 'ok' && stage.durationMs >= 0));
    assert.ok(state.job.durationMs >= 0);
    assert.ok(state.artifact);
    assert.equal(state.artifact.engine, 'graphify');
    const persisted = JSON.parse(await readFile(path.join(root, '.arcvista', 'codegraph', 'insight.json'), 'utf8'));
    assert.equal(persisted.durationMs, state.job.durationMs);
    assert.equal(persisted.insight.summary, '解读');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('fails when Graphify cannot build the index', async () => {
  const root = await fixture();
  try {
    const project = { id: `cg-fail-${Date.now()}`, name: 'acme', path: root };
    const deps = {
      resolveGraphify: async () => ({ source: 'bundled', version: '1.9.7' }),
      buildGraphify: async () => { throw new Error('graphify failed'); },
      analyzeProject: async () => ({ snapshot: { version: '#2', payload: { codeGraph: {} } } }),
    };
    startCodeGraphJob({ project, deps });
    const state = await waitForJob(project);
    assert.equal(state.job.status, 'failed');
    assert.match(state.job.error, /graphify failed/);
    assert.equal(state.job.stages.at(-1).status, 'failed');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
