import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AgentSessionStore } from '../lib/agent-sessions.js';

test('persists supervisor, group and module sessions per project', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-sessions-'));
  try {
    const store = new AgentSessionStore(dataDir);
    await store.setSupervisor('acme', 'session-supervisor');
    await store.setGroup('acme', 'contract', 'session-contract');
    await store.setModule('acme', 'endpoints', 'session-endpoints', '#3');

    const reloaded = new AgentSessionStore(dataDir);
    const project = await reloaded.get('acme');
    assert.equal(project.supervisorSessionId, 'session-supervisor');
    assert.equal(project.groups.contract.sessionId, 'session-contract');
    assert.equal(project.modules.endpoints.sessionId, 'session-endpoints');
    assert.equal(project.modules.endpoints.lastVersion, '#3');
    assert.equal(await reloaded.clear('acme'), true);
    assert.equal(await reloaded.get('acme'), null);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});
