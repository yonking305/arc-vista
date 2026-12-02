import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AgentSessionStore } from '../lib/agent-sessions.js';
import { createAgentSupervisor } from '../lib/agent-supervisor.js';

function fakeAgents() {
  const created = [];
  const resumed = [];
  const disposed = [];
  const agents = new Map();
  function applySetup(setup, agent) {
    const tools = [];
    if (setup) setup({ tools: { register(definition) { tools.push(definition.name); } } }, agent);
    return tools;
  }
  return {
    created,
    resumed,
    disposed,
    agents,
    get(id) { return agents.get(id) || undefined; },
    async create({ sessionId, setup }) {
      const agent = { id: sessionId, followups: [], followup(message) { this.followups.push(message); } };
      const tools = applySetup(setup, agent);
      agents.set(sessionId, agent);
      created.push({ sessionId, tools });
      return { agent, dispose: async () => { disposed.push(sessionId); } };
    },
    async resume({ resumeSessionId, setup }) {
      const agent = agents.get(resumeSessionId) || { id: resumeSessionId, followups: [], followup(message) { this.followups.push(message); } };
      const tools = applySetup(setup, agent);
      agents.set(resumeSessionId, agent);
      resumed.push({ sessionId: resumeSessionId, tools });
      return { agent, dispose: async () => { disposed.push(resumeSessionId); } };
    },
  };
}

function projectTools() {
  return [{ name: 'arcvista_list_modules', description: 'list', parameters: {}, execute: async () => [] }];
}

test('creates a project supervisor, registers tools and sends a valid user message', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-supervisor-'));
  try {
    const sessions = new AgentSessionStore(dataDir);
    const agents = fakeAgents();
    const supervisor = createAgentSupervisor({ agents, sessions, tools: projectTools });
    const project = { id: 'acme', path: '/tmp/acme' };
    const first = await supervisor.ensure(project);
    assert.equal(first.resumed, false);
    assert.deepEqual(agents.created[0].tools, ['arcvista_list_modules']);
    const sent = await supervisor.send(project, 'run_all');
    assert.equal(sent.sessionId, first.sessionId);
    const message = agents.agents.get(first.sessionId).followups[0];
    assert.equal(typeof message.id, 'string');
    assert.ok(message.id.length > 0);
    assert.equal(message.role, 'user');
    assert.deepEqual(message.content, [{ type: 'text', text: 'run_all' }]);
    assert.deepEqual(message.source, { kind: 'user' });
    const record = await sessions.get('acme');
    assert.equal(record.supervisorSessionId, first.sessionId);
    assert.equal(agents.created.length, 1);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('resumes a persisted supervisor, re-registers its tools and sends a valid user message', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-supervisor-'));
  try {
    const sessions = new AgentSessionStore(dataDir);
    const agents = fakeAgents();
    const project = { id: 'acme', path: '/tmp/acme' };
    const first = createAgentSupervisor({ agents, sessions, tools: projectTools });
    const created = await first.ensure(project);
    agents.agents.delete(created.sessionId);
    const second = createAgentSupervisor({ agents, sessions, tools: projectTools });
    const resumed = await second.ensure(project);
    assert.equal(resumed.resumed, true);
    assert.equal(resumed.sessionId, created.sessionId);
    assert.deepEqual(agents.resumed[0], { sessionId: created.sessionId, tools: ['arcvista_list_modules'] });
    await second.send(project, 'continue');
    const message = agents.agents.get(created.sessionId).followups[0];
    assert.equal(message.role, 'user');
    assert.deepEqual(message.content, [{ type: 'text', text: 'continue' }]);
    assert.equal(agents.created.length, 1);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('serializes concurrent ensure calls into a single supervisor', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-supervisor-'));
  try {
    const sessions = new AgentSessionStore(dataDir);
    const agents = fakeAgents();
    const supervisor = createAgentSupervisor({ agents, sessions, tools: projectTools });
    const project = { id: 'acme', path: '/tmp/acme' };
    const [a, b] = await Promise.all([supervisor.ensure(project), supervisor.ensure(project)]);
    assert.equal(a.sessionId, b.sessionId);
    assert.equal(agents.created.length, 1);
    const later = await supervisor.ensure(project);
    assert.equal(later.sessionId, a.sessionId);
    assert.equal(agents.created.length, 1);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('disposes a created agent when persisting the supervisor session fails', async () => {
  const agents = fakeAgents();
  const sessions = {
    async get() { return null; },
    async setSupervisor() { throw new Error('disk full'); },
  };
  const supervisor = createAgentSupervisor({ agents, sessions, tools: projectTools });
  await assert.rejects(supervisor.ensure({ id: 'acme', path: '/tmp/acme' }), /disk full/);
  assert.equal(agents.created.length, 1);
  assert.deepEqual(agents.disposed, [agents.created[0].sessionId]);
});
