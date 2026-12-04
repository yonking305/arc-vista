import assert from 'node:assert/strict';
import test from 'node:test';
import { testReactRuntime } from '../lib/react-test.js';

test('reports a working ReAct agent and tool call', async () => {
  let tool = null;
  const agents = {
    async create({ setup }) {
      const agentCtx = { tools: { register: (definition) => { tool = definition; return () => {}; }, restrict: () => {} } };
      await setup(agentCtx, {});
      return {
        agent: {
          async followup() { await tool.execute({ value: 'ok' }, {}); },
          async whenIdle() {},
          async cancel() {},
        },
        async dispose() {},
      };
    },
  };
  const llm = {
    react: () => ({ agents, tools: { register() {} } }),
    selection: () => ({ provider: 'test', model: 'fake' }),
    async *stream() { yield { type: 'finish', reason: { kind: 'stop' } }; },
  };
  const result = await testReactRuntime({ llm, timeoutMs: 2000 });
  assert.equal(result.ok, true);
  assert.equal(result.toolCalled, true);
  assert.equal(result.toolRegistered, true);
  assert.equal(result.agentCreated, true);
});

test('reports unavailable agent services', async () => {
  const result = await testReactRuntime({ llm: { react: () => null } });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'services_unavailable');
});
