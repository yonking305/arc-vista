import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AgentSessionStore } from '../lib/agent-sessions.js';
import { createModuleRunner } from '../lib/module-runner.js';
import { factsHash } from '../lib/module-registry.js';

test('starts a module subagent, writes input/result and records the session', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-runner-'));
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-runner-data-'));
  try {
    const facts = { endpoints: [{ method: 'GET', path: '/health' }] };
    const expectedFactsHash = factsHash(facts);
    const outputSchema = { type: 'object', properties: { summary: { type: 'string' } }, required: ['summary'] };
    const calls = { collect: null, activation: null, validation: null };
    const sessions = new AgentSessionStore(dataDir);
    const subagents = {
      async startActivation(spec) {
        calls.activation = spec;
        return {
          childId: 'session-endpoints',
          name: 'endpoints',
          result: Promise.resolve({
            structured: {
              moduleId: 'endpoints', version: '#1', status: 'ready',
              factsHash: expectedFactsHash, facts, summary: 'ok', findings: [], evidence: [],
            },
          }),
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
          return {
            runId: 'run-1',
            moduleId: 'endpoints',
            version: '#1',
            projectId: 'acme',
            projectRoot: root,
            collected: { data: facts, factsHash: expectedFactsHash, generatedAt: new Date().toISOString() },
            previous: null,
            changeSummary: '',
          };
        },
      },
      registry: {
        getRunnableModule: () => ({ id: 'endpoints', label: '接口清单', outputSchema, agentOptions: null }),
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
    assert.equal(calls.activation.name, 'endpoints');
    assert.equal(calls.activation.label, '接口清单');
    assert.equal(calls.activation.delivery, 'caller');
    assert.equal(calls.activation.signal, signal);
    assert.equal(calls.activation.outputSchema, outputSchema);
    assert.equal(calls.activation.agentOptions, undefined);

    assert.equal(calls.validation.moduleId, 'endpoints');
    assert.equal(calls.validation.expectedFactsHash, expectedFactsHash);
    assert.equal(calls.validation.result, result);

    const input = JSON.parse(await readFile(path.join(root, '.arcvista', 'runs', 'run-1', 'input', 'endpoints.json'), 'utf8'));
    assert.equal(input.runId, 'run-1');
    assert.equal(input.projectRoot, root);
    assert.equal(input.collected.factsHash, expectedFactsHash);

    const persisted = JSON.parse(await readFile(path.join(root, '.arcvista', 'runs', 'run-1', 'modules', 'endpoints', 'result.json'), 'utf8'));
    assert.equal(persisted.summary, 'ok');

    assert.equal((await sessions.get('acme')).modules.endpoints.sessionId, 'session-endpoints');
    assert.equal((await sessions.get('acme')).modules.endpoints.lastVersion, '#1');
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});
