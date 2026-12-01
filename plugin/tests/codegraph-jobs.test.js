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

test('fails fast when the project has no snapshot', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-cg-empty-'));
  try {
    const project = { id: `cg-empty-${Date.now()}`, name: 'empty', path: root };
    startCodeGraphJob({ project, engine: 'gitnexus', deps: { resolveGitNexus: async () => ({ source: 'fake', file: '/fake', node: null }) } });
    const state = await waitForJob(project);
    assert.equal(state.job.status, 'failed');
    assert.match(state.job.error, /快照/);
    assert.equal(state.job.stages[0].status, 'failed');
    assert.ok(state.job.durationMs >= 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('records stages, elapsed time and the model insight', async () => {
  const root = await fixture();
  try {
    const project = { id: `cg-ok-${Date.now()}`, name: 'acme', path: root };
    const calls = [];
    const deps = {
      resolveGitNexus: async () => ({ source: 'fake', file: '/fake/gitnexus', node: '/fake/node' }),
      gitnexusVersion: async () => '9.9.9',
      indexProject: async (projectPath, name, options) => {
        calls.push(options.flags);
        return { alias: `arcvista-${name}`, version: '9.9.9', durationMs: 7, output: 'indexed', meta: { stats: { nodes: 3 } } };
      },
      analyzeProject: async () => ({
        snapshot: {
          version: '#2',
          payload: {
            codeGraph: { calls: 2, imports: 1, edges: [{ from: 'a', to: 'b' }], stats: { nodes: 3 } },
            map: { edges: [] },
            units: [],
          },
        },
      }),
    };
    const llm = {
      planCodeGraph: async () => ({ flags: ['--force'], reason: '首次索引', meta: { model: 'fake-model', status: 'ok' } }),
      summarizeCodeGraph: async () => ({ summary: '解读', hubs: [], risks: [], reading: [], meta: { model: 'fake-model' } }),
    };
    startCodeGraphJob({ project, llm, engine: 'gitnexus', deps });
    const state = await waitForJob(project);
    assert.equal(state.job.status, 'ready');
    assert.equal(state.job.version, '#2');
    assert.equal(state.job.insight.summary, '解读');
    assert.deepEqual(state.job.stages.map((stage) => stage.key), ['prepare', 'engine', 'plan', 'index', 'snapshot', 'insight']);
    assert.ok(state.job.stages.every((stage) => stage.status === 'ok' && stage.durationMs >= 0));
    assert.ok(state.job.durationMs >= 0);
    assert.deepEqual(calls, [['--force']]);
    assert.ok(state.artifact);
    assert.equal(state.artifact.version, '#2');
    const persisted = JSON.parse(await readFile(path.join(root, '.arcvista', 'codegraph', 'insight.json'), 'utf8'));
    assert.equal(persisted.durationMs, state.job.durationMs);
    assert.equal(persisted.insight.summary, '解读');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('retries a failed index and asks the model for new flags', async () => {
  const root = await fixture();
  try {
    const project = { id: `cg-retry-${Date.now()}`, name: 'acme', path: root };
    const attempts = [];
    const deps = {
      resolveGitNexus: async () => ({ source: 'fake', file: '/fake/gitnexus', node: '/fake/node' }),
      gitnexusVersion: async () => '9.9.9',
      indexProject: async (projectPath, name, options) => {
        attempts.push(options.flags);
        if (attempts.length === 1) {
          const error = new Error('worker timed out');
          error.stderr = 'worker timed out';
          throw error;
        }
        return { alias: 'a', version: '9.9.9', durationMs: 3, output: 'ok', meta: { stats: {} } };
      },
      analyzeProject: async () => ({
        snapshot: { version: '#2', payload: { codeGraph: { calls: 1, imports: 0, edges: [], stats: {} }, map: { edges: [] }, units: [] } },
      }),
    };
    const plans = [];
    const llm = {
      planCodeGraph: async (context) => {
        plans.push(context.previousFlags || null);
        return { flags: context.previousError ? ['--force', '--worker-timeout', '60'] : ['--force'], reason: context.previousError ? '提高超时' : '首次', meta: { model: 'm' } };
      },
      summarizeCodeGraph: async () => ({ summary: 's', hubs: [], risks: [], reading: [], meta: { model: 'm' } }),
    };
    startCodeGraphJob({ project, llm, engine: 'gitnexus', deps });
    const state = await waitForJob(project);
    assert.equal(state.job.status, 'ready');
    assert.deepEqual(attempts[0], ['--force']);
    assert.deepEqual(attempts[1], ['--force', '--worker-timeout', '60']);
    assert.equal(state.job.attempts.length, 2);
    assert.equal(state.job.attempts[0].status, 'failed');
    assert.equal(state.job.attempts[1].status, 'ok');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
