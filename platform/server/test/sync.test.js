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

test('GET snapshot detail returns parsed payload', async () => {
  const db = {
    async query(sql) {
      if (sql.includes('SELECT id, slug, name FROM projects')) return [[{ id: 7, slug: 'acme', name: 'Acme' }]];
      if (sql.includes('FROM snapshots WHERE project_id')) {
        return [[{
          id: 11,
          version: '#1',
          commit: 'abc1234',
          filePath: '.arcvista/snapshots/v001.json',
          health: 82,
          endpointCount: 3,
          moduleCount: 2,
          riskCount: 1,
          coverage: 0,
          createdAt: '2026-11-26 09:00:00',
          payload: JSON.stringify({ modules: [{ name: 'api' }], endpoints: [{ method: 'GET', path: '/api/x' }] }),
        }]];
      }
      return [[]];
    },
  };
  const app = await buildApp({ db, logger: false });
  try {
    const response = await app.inject({ method: 'GET', url: '/api/projects/acme/snapshots/%231' });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.version, '#1');
    assert.equal(body.payload.modules[0].name, 'api');
    assert.equal(body.project.slug, 'acme');
  } finally {
    await app.close();
  }
});
