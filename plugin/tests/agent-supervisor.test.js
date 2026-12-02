import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AgentSessionStore } from '../lib/agent-sessions.js';
import { createAgentSupervisor } from '../lib/agent-supervisor.js';

function fakeAgents() {
  const created = [];
  const agents = new Map();
  return {
    created,
    agents,
    get(id) { return agents.get(id) || undefined; },
    async create({ sessionId, setup }) {
      const agent = { id: sessionId, followups: [], followup(message) { this.followups.push(message); } };
      const tools = [];
      setup({ tools: { register(definition) { tools.push(definition.name); } } }, agent);
      agents.set(sessionId, agent);
      created.push({ sessionId, tools });
      return { agent, dispose: async () => {} };
    },
    async resume({ resumeSessionId }) {
      const agent = agents.get(resumeSessionId) || { id: resumeSessionId, followups: [], followup(message) { this.followups.push(message); } };
      agents.set(resumeSessionId, agent);
      return { agent, dispose: async () => {} };
    },
  };
}

test('creates a project supervisor, registers tools and sends followups', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-supervisor-'));
  try {
    const sessions = new AgentSessionStore(dataDir);
    const agents = fakeAgents();
    const supervisor = createAgentSupervisor({
      agents,
      sessions,
      tools: () => [{ name: 'arcvista_list_modules', description: 'list', parameters: {}, execute: async () => [] }],
    });
    const project = { id: 'acme', path: '/tmp/acme' };
    const first = await supervisor.ensure(project);
    assert.equal(first.resumed, false);
    assert.deepEqual(agents.created[0].tools, ['arcvista_list_modules']);
    await supervisor.send(project, 'run_all');
    assert.equal(agents.agents.get(first.sessionId).followups[0].content[0].text, 'run_all');
    const record = await sessions.get('acme');
    assert.equal(record.supervisorSessionId, first.sessionId);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});
