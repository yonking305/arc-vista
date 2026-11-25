import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';

function fakeDb() {
  const calls = [];
  const connection = {
    async beginTransaction() { calls.push(['begin']); },
    async commit() { calls.push(['commit']); },
    async rollback() { calls.push(['rollback']); },
    release() { calls.push(['release']); },
    async query(sql, params) {
      calls.push([sql.trim().split('\n')[0], params]);
      if (sql.includes('SELECT id FROM projects')) return [[]];
      if (sql.includes('INSERT INTO projects')) return [{ insertId: 7 }];
      if (sql.includes('INSERT INTO snapshots')) return [{ insertId: 11 }];
      if (sql.includes('SELECT id FROM snapshots')) return [[{ id: 11 }]];
      return [{}];
    },
  };
  return {
    calls,
    async query(sql, params) {
      calls.push([sql.trim().split('\n')[0], params]);
      return [[]];
    },
    async getConnection() {
      return connection;
    },
  };
}

test('POST /api/sync/ingest upserts project, snapshot and requirements', async () => {
  const db = fakeDb();
  const app = await buildApp({ db, logger: false });
  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/sync/ingest',
      payload: {
        project: { slug: 'acme', name: 'Acme', kind: '多项目组合', status: 'ok' },
        snapshot: {
          version: '#1',
          commit: 'abc1234',
          file: '.arcvista/snapshots/v001.json',
          health: 82,
          endpointCount: 12,
          moduleCount: 4,
          riskCount: 1,
          coverage: 33,
          createdAt: '2026-11-25T08:00:00.000Z',
          payload: { units: [] },
        },
        requirements: [{ id: 'REQ-1', title: 'First requirement', stage: '开发', progress: 40, ownerName: 'Chen' }],
      },
    });
    assert.equal(response.statusCode, 201);
    const body = response.json();
    assert.equal(body.ok, true);
    assert.equal(body.projectId, 7);
    assert.equal(body.snapshotId, 11);
    assert.ok(db.calls.some(([sql]) => sql.includes('INSERT INTO projects')));
    assert.ok(db.calls.some(([sql]) => sql.includes('INSERT INTO snapshots')));
    assert.ok(db.calls.some(([sql]) => sql.includes('INSERT INTO requirements')));
    assert.ok(db.calls.some(([sql]) => sql === 'commit'));
  } finally {
    await app.close();
  }
});
