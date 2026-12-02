import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { mergeModuleResults } from '../lib/snapshot-merge.js';

test('merges endpoint results and records partial status', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-merge-'));
  try {
    const project = { id: 'acme', name: 'Acme', path: root };
    const scan = {
      kind: 'single', summary: 'base', health: 80, coverage: 50,
      counts: { endpoints: 1, modules: 1, risks: 0 },
      units: [], kindCounts: {}, modules: [], endpoints: [{ method: 'GET', path: '/health' }],
      map: {}, requirements: [], conventions: {}, ddd: {}, comet: {}, risks: [], signals: [], frameworks: [],
      readme: null, git: {}, scan: {},
    };
    const result = { moduleId: 'endpoints', version: '#1', status: 'ready', factsHash: 'sha256:x', facts: { endpoints: scan.endpoints }, summary: 'ok', findings: [], evidence: [] };
    const written = await mergeModuleResults({ root, project, scan, version: '#1', results: { endpoints: result }, partial: true });
    assert.equal(written.snapshot.partial, true);
    assert.equal(written.snapshot.payload.moduleAgents.endpoints.status, 'ready');
    const persisted = JSON.parse(await readFile(path.join(root, written.file), 'utf8'));
    assert.equal(persisted.payload.moduleAgents.endpoints.summary, 'ok');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
