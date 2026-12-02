import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AgentSessionStore } from '../lib/agent-sessions.js';
import { createModuleRunner } from '../lib/module-runner.js';
import { factsHash } from '../lib/module-registry.js';

const FACTS = { endpoints: [{ method: 'GET', path: '/health' }] };
const EXPECTED_HASH = factsHash(FACTS);
const OUTPUT_SCHEMA = { type: 'object', properties: { summary: { type: 'string' } }, required: ['summary'] };

function resultFor() {
  return {
    moduleId: 'endpoints',
    version: '#1',
    status: 'ready',
    factsHash: EXPECTED_HASH,
    facts: FACTS,
    summary: 'ok',
    findings: [],
    evidence: [],
  };
}

function moduleFor() {
  return { id: 'endpoints', label: '接口清单', outputSchema: OUTPUT_SCHEMA, agentOptions: null };
}

function inputFor(projectRoot, runId) {
  return {
    runId,
    moduleId: 'endpoints',
    version: '#1',
    projectId: 'acme',
    projectRoot,
    collected: { data: FACTS, factsHash: EXPECTED_HASH, generatedAt: new Date().toISOString() },
    previous: null,
    changeSummary: '',
  };
}

test('starts a module subagent, writes input/result and records the session', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-runner-'));
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-runner-data-'));
  try {
    const calls = { collect: null, activation: null, validation: null };
    const sessions = new AgentSessionStore(dataDir);
    const subagents = {
      async startActivation(spec) {
        calls.activation = spec;
        return {
          childId: 'session-endpoints',
          name: spec.name,
          result: Promise.resolve({ structured: resultFor() }),
          dispose: async () => {},
        };
      },
    };
    const runner = createModuleRunner({
      subagents,
      sessions,
      collectors: {
        async collectModuleInput(args) {
          calls.collect = args;
          return inputFor(root, 'run-1');
        },
      },
      registry: {
        getRunnableModule: moduleFor,
        validateModuleResult(moduleId, result, expectedFactsHashArg) {
          calls.validation = { moduleId, result, expectedFactsHash: expectedFactsHashArg };
          return result;
        },
      },
    });
    const signal = new AbortController().signal;
    const result = await runner.run({
      project: { id: 'acme', path: root },
      moduleId: 'endpoints',
      supervisor: { agent: { id: 'session-supervisor' } },
      runId: 'run-1',
      version: '#1',
      signal,
    });

    assert.equal(result.moduleId, 'endpoints');
    assert.equal(calls.collect.module.id, 'endpoints');
    assert.equal(calls.collect.project.path, root);
    assert.equal(calls.collect.version, '#1');
    assert.equal(calls.collect.runId, 'run-1');

    assert.equal(calls.activation.provider, 'spawn');
    assert.equal(calls.activation.parent.id, 'session-supervisor');
    assert.equal(calls.activation.label, '接口清单');
    assert.equal(calls.activation.delivery, 'caller');
    assert.equal(calls.activation.signal, signal);
    assert.equal(calls.activation.outputSchema, OUTPUT_SCHEMA);
    assert.equal(calls.activation.agentOptions, undefined);
    assert.equal(calls.activation.agentPreset, 'arcvista-module');
    assert.match(calls.activation.name, /^[a-z][a-z0-9-]{0,31}$/);
    assert.ok(calls.activation.name.startsWith('endpoints-'));

    assert.equal(calls.validation.moduleId, 'endpoints');
    assert.equal(calls.validation.expectedFactsHash, EXPECTED_HASH);
    assert.equal(calls.validation.result, result);

    const inputFile = path.join(root, '.arcvista', 'runs', 'run-1', 'input', 'endpoints.json');
    const prompt = calls.activation.prompt[0].text;
    assert.ok(prompt.includes(`projectRoot: ${root}`));
    assert.ok(prompt.includes('runId: run-1'));
    assert.ok(prompt.includes(inputFile));
    assert.ok(prompt.includes(`collected.factsHash: ${EXPECTED_HASH}`));
    assert.match(prompt, /factsHash 必须逐字等于/);
    assert.match(prompt, /不得修改/);

    const input = JSON.parse(await readFile(inputFile, 'utf8'));
    assert.equal(input.runId, 'run-1');
    assert.equal(input.projectRoot, root);
    assert.equal(input.collected.factsHash, EXPECTED_HASH);

    const persisted = JSON.parse(await readFile(path.join(root, '.arcvista', 'runs', 'run-1', 'modules', 'endpoints', 'result.json'), 'utf8'));
    assert.equal(persisted.summary, 'ok');

    assert.equal((await sessions.get('acme')).modules.endpoints.sessionId, 'session-endpoints');
    assert.equal((await sessions.get('acme')).modules.endpoints.lastVersion, '#1');
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('uses a distinct activation name for each run under the same supervisor', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-runner-names-'));
  try {
    const names = [];
    const subagents = {
      async startActivation(spec) {
        names.push(spec.name);
        return {
          childId: `session-${names.length}`,
          name: spec.name,
          result: Promise.resolve({ structured: resultFor() }),
          dispose: async () => {},
        };
      },
    };
    const runner = createModuleRunner({
      subagents,
      sessions: { async setModule() {} },
      collectors: { async collectModuleInput({ project, runId }) { return inputFor(project.path, runId); } },
      registry: { getRunnableModule: moduleFor, validateModuleResult: (id, result) => result },
    });
    const supervisor = { agent: { id: 'session-supervisor' } };
    await runner.run({
      project: { id: 'acme', path: root },
      moduleId: 'endpoints', supervisor, runId: 'run-1', version: '#1', signal: new AbortController().signal,
    });
    await runner.run({
      project: { id: 'acme', path: root },
      moduleId: 'endpoints', supervisor, runId: 'run-2', version: '#1', signal: new AbortController().signal,
    });

    assert.equal(names.length, 2);
    assert.notEqual(names[0], names[1]);
    for (const name of names) {
      assert.match(name, /^[a-z][a-z0-9-]{0,31}$/);
      assert.ok(name.startsWith('endpoints-'));
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('rejects invalid run ids before collecting or writing artifacts', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-runner-invalid-'));
  try {
    let collections = 0;
    let activations = 0;
    const runner = createModuleRunner({
      subagents: {
        async startActivation() {
          activations += 1;
          throw new Error('unexpected activation');
        },
      },
      sessions: { async setModule() {} },
      collectors: {
        async collectModuleInput() {
          collections += 1;
          return inputFor(root, 'run-1');
        },
      },
      registry: { getRunnableModule: moduleFor, validateModuleResult: (id, result) => result },
    });
    for (const runId of ['../escape', '..', '.', 'run id']) {
      await assert.rejects(
        runner.run({
          project: { id: 'acme', path: root },
          moduleId: 'endpoints',
          supervisor: { agent: { id: 'session-supervisor' } },
          runId,
          version: '#1',
          signal: new AbortController().signal,
        }),
        /INVALID_RUN_ID/,
      );
    }
    assert.equal(collections, 0);
    assert.equal(activations, 0);
    await assert.rejects(access(path.join(root, '.arcvista')), { code: 'ENOENT' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('ships a read-only ArcVista module agent preset', async () => {
  const patch = await readFile(new URL('../cordis.patch.yml', import.meta.url), 'utf8');
  assert.match(patch, /id: preset-arcvista-module/);
  assert.match(patch, /name: '@deepseek-ai\/dsh-agent-preset'/);
  assert.match(patch, /id: arcvista-module/);
  assert.match(patch, /name: '@deepseek-ai\/dsh-persona'/);
  assert.match(patch, /read-only/i);
  for (const tool of ['dsh-tool-bash', 'dsh-tool-pwsh', 'dsh-tool-fs', 'dsh-tool-jobs', 'dsh-tool-schedule', 'dsh-terminal']) {
    assert.equal(patch.includes(tool), false, `${tool} must not be mounted by the module preset`);
  }
});
