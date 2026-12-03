import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.js';

const DAY = 24 * 60 * 60 * 1000;
const monthFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
});

function monthKey(value) {
  return monthFormatter.format(new Date(value));
}

// Shanghai has no DST, so a fixed +08:00 offset keeps these fixtures stable.
function shanghaiInstant(monthOffset, day, hour = 9, minute = 0) {
  const parts = Object.fromEntries(monthFormatter
    .formatToParts(new Date())
    .filter((part) => part.type !== 'literal')
    .map((part) => [part.type, Number(part.value)]));
  return new Date(Date.UTC(parts.year, parts.month - 1 + monthOffset, day, hour - 8, minute, 0)).toISOString();
}

function row(overrides = {}) {
  return {
    id: 1,
    projectId: 7,
    projectSlug: 'acme',
    projectName: 'Acme',
    changeKey: 'wf_a',
    requirementId: 'WF-a',
    name: 'order',
    title: 'Order',
    summary: 'Ship order',
    workflow: 'native',
    status: 'active',
    phase: 'build',
    owner: 'Chen',
    startedAt: null,
    targetAt: null,
    estimatedFinishAt: null,
    completedAt: null,
    lastActivityAt: null,
    progress: 50,
    acceptanceTotal: 2,
    acceptancePassed: 1,
    blockedReason: null,
    capabilities: '["order"]',
    ...overrides,
  };
}

function ingestDb() {
  const calls = [];
  const connection = {
    async beginTransaction() { calls.push(['begin']); },
    async commit() { calls.push(['commit']); },
    async rollback() { calls.push(['rollback']); },
    release() { calls.push(['release']); },
    async query(sql, params) {
      calls.push([sql, params]);
      if (sql.includes('SELECT id FROM projects')) return [[]];
      if (sql.includes('INSERT INTO projects')) return [{ insertId: 7 }];
      if (sql.includes('INSERT INTO snapshots')) return [{ insertId: 11 }];
      if (sql.includes('SELECT id FROM snapshots')) return [[{ id: 11 }]];
      return [{}];
    },
  };
  return {
    calls,
    async query() { return [[]]; },
    async getConnection() { return connection; },
  };
}

async function start(db) {
  return buildApp({ db, logger: false, auth: false });
}

test('POST /api/sync/ingest upserts workflow changes inside the transaction', async () => {
  const db = ingestDb();
  const app = await start(db);
  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/sync/ingest',
      payload: {
        project: { slug: 'acme', name: 'Acme' },
        snapshot: { version: '#1', createdAt: '2026-12-01T00:00:00.000Z' },
        workflow: {
          changes: [
            {
              key: 'wf_1',
              requirementId: 'WF-1',
              name: 'order',
              title: 'Order',
              summary: 'Ship order',
              workflow: 'native',
              status: 'active',
              phase: 'build',
              owner: 'Chen',
              startedAt: '2026-12-01T00:00:00.000Z',
              targetAt: '2026-12-20T00:00:00.000Z',
              estimatedFinishAt: '2026-12-15T00:00:00.000Z',
              completedAt: null,
              lastActivityAt: '2026-12-02T00:00:00.000Z',
              progress: 50,
              progressSource: 'acceptance',
              acceptance: { total: 2, passed: 1 },
              blockedReason: 'waiting for checkout',
              capabilities: ['order', 'checkout'],
            },
            {
              key: 'wf_2',
              name: 'refund',
              workflow: 'mystery',
              status: 'invalid',
              progress: 140,
              acceptance: { total: 1, passed: 3 },
              startedAt: 'not-a-date',
            },
          ],
        },
      },
    });
    assert.equal(response.statusCode, 201);

    const inserts = db.calls.filter(([sql]) => String(sql).includes('INSERT INTO workflow_changes'));
    assert.equal(inserts.length, 2, 'every change is upserted');
    const [sql, params] = inserts[0];
    assert.ok(!String(sql).includes('${'), 'SQL must be parameterized');
    assert.match(String(sql), /ON DUPLICATE KEY UPDATE/);
    assert.deepEqual(params, [
      7,
      'wf_1',
      'WF-1',
      'order',
      'Order',
      'Ship order',
      'native',
      'active',
      'build',
      'Chen',
      '2026-12-01 00:00:00',
      '2026-12-20 00:00:00',
      '2026-12-15 00:00:00',
      null,
      '2026-12-02 00:00:00',
      50,
      2,
      1,
      'waiting for checkout',
      '["order","checkout"]',
      'acceptance',
    ]);

    const [, fallback] = inserts[1];
    assert.equal(fallback[1], 'wf_2');
    assert.equal(fallback[2], 'wf_2', 'requirement id falls back to the change key');
    assert.equal(fallback[4], 'refund', 'title falls back to the name');
    assert.equal(fallback[6], 'mystery');
    assert.equal(fallback[7], 'active', 'non-archived statuses normalize to active');
    assert.equal(fallback[8], 'unknown');
    assert.equal(fallback[9], '');
    assert.equal(fallback[10], null, 'unparseable dates become null');
    assert.equal(fallback[15], 100, 'progress is clamped');
    assert.equal(fallback[17], 1, 'passed acceptance never exceeds total');
    assert.equal(fallback[19], '[]');
    assert.equal(fallback[20], null);

    assert.ok(db.calls.some(([sql, params]) => sql === 'commit' && params === undefined), 'workflow rows share the sync transaction');
    assert.equal(db.calls[0][0], 'begin');
    assert.equal(db.calls.at(-1)[0], 'release');
  } finally {
    await app.close();
  }
});

test('workflow metrics aggregate Asia/Shanghai months with null percents on zero base', async () => {
  const now = new Date();
  const rows = [
    row({
      id: 1,
      changeKey: 'wf_a',
      requirementId: 'WF-a',
      name: 'order',
      workflow: 'native',
      status: 'archived',
      phase: 'archive',
      owner: 'Chen',
      startedAt: shanghaiInstant(-1, 20),
      targetAt: shanghaiInstant(0, 5),
      completedAt: shanghaiInstant(0, 2),
      lastActivityAt: shanghaiInstant(0, 2),
      progress: 100,
      acceptanceTotal: 2,
      acceptancePassed: 2,
      capabilities: '["order"]',
    }),
    row({
      id: 2,
      changeKey: 'wf_b',
      requirementId: 'WF-b',
      name: 'checkout',
      title: 'Checkout',
      workflow: 'classic',
      status: 'active',
      phase: 'build',
      owner: 'Li',
      projectId: 8,
      projectSlug: 'beta',
      projectName: 'Beta',
      startedAt: shanghaiInstant(0, 3),
      targetAt: shanghaiInstant(-1, 28),
      lastActivityAt: shanghaiInstant(0, 20),
      progress: 40,
      acceptanceTotal: 5,
      acceptancePassed: 2,
      blockedReason: 'waiting on API',
      capabilities: '[]',
    }),
    row({
      id: 3,
      changeKey: 'wf_c',
      requirementId: 'WF-c',
      name: 'profile',
      workflow: 'native',
      status: 'active',
      phase: 'verify',
      owner: 'Chen',
      startedAt: shanghaiInstant(-1, 10),
      lastActivityAt: shanghaiInstant(-1, 25),
      progress: 80,
      acceptanceTotal: 4,
      acceptancePassed: 3,
      capabilities: '["profile"]',
    }),
    row({
      id: 4,
      changeKey: 'wf_d',
      requirementId: 'WF-d',
      name: 'refund',
      workflow: 'openspec',
      status: 'archived',
      phase: 'archive',
      owner: 'Wang',
      projectId: 8,
      projectSlug: 'beta',
      projectName: 'Beta',
      startedAt: shanghaiInstant(0, 1),
      targetAt: shanghaiInstant(0, 4),
      completedAt: shanghaiInstant(0, 6),
      lastActivityAt: shanghaiInstant(0, 6),
      progress: 100,
      acceptanceTotal: 1,
      acceptancePassed: 1,
      capabilities: '["refund"]',
    }),
  ];
  const db = {
    async query(sql) {
      if (sql.includes('FROM workflow_changes')) return [rows];
      return [[]];
    },
  };
  const app = await start(db);
  try {
    const response = await app.inject({ method: 'GET', url: '/api/workflow/metrics?months=6' });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.match(body.generatedAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(body.months, 6);

    assert.equal(body.summary.activeChanges, 2);
    assert.equal(body.summary.activeProjects, 2);
    assert.equal(body.summary.startedThisMonth, 2);
    assert.equal(body.summary.completedThisMonth, 2);
    assert.equal(body.summary.netThisMonth, 0);
    assert.deepEqual(body.summary.previousMonth, { started: 2, completed: 0 });
    assert.equal(body.summary.delta.started, 0);
    assert.equal(body.summary.delta.completed, 2);
    assert.equal(body.summary.delta.startedPercent, 0);
    assert.equal(body.summary.delta.completedPercent, null, 'zero base must not become Infinity');
    assert.equal(body.summary.blocked, 1);
    assert.equal(body.summary.overdue, 1);

    const cycles = [
      (new Date(rows[0].completedAt).getTime() - new Date(rows[0].startedAt).getTime()) / DAY,
      (new Date(rows[3].completedAt).getTime() - new Date(rows[3].startedAt).getTime()) / DAY,
    ];
    const expectedAvg = Math.round(((cycles[0] + cycles[1]) / 2) * 10) / 10;
    assert.equal(body.summary.avgCycleDays, expectedAvg);
    assert.equal(body.summary.medianCycleDays, expectedAvg);
    assert.equal(body.summary.onTimeRate, 50);

    assert.equal(body.monthly.length, 6);
    assert.equal(body.monthly[0].month, monthKey(shanghaiInstant(-5, 15)));
    const current = body.monthly.at(-1);
    assert.equal(current.month, monthKey(now));
    assert.equal(current.label, `${Number(current.month.slice(5, 7))} 月`);
    assert.equal(current.started, 2);
    assert.equal(current.completed, 2);

    const native = body.byWorkflow.find((item) => item.workflow === 'native');
    assert.deepEqual(native, { workflow: 'native', active: 1, archived: 1, startedThisMonth: 0, completedThisMonth: 1 });
    const classic = body.byWorkflow.find((item) => item.workflow === 'classic');
    assert.equal(classic.startedThisMonth, 1);
    assert.equal(classic.completedThisMonth, 0);

    const acme = body.byProject.find((item) => item.slug === 'acme');
    assert.equal(acme.active, 1);
    assert.equal(acme.archived, 1);
    const beta = body.byProject.find((item) => item.slug === 'beta');
    assert.equal(beta.active, 1);
    assert.equal(beta.archived, 1);

    const chen = body.byOwner.find((item) => item.owner === 'Chen');
    assert.equal(chen.active, 1);
    assert.equal(chen.archived, 1);

    assert.equal(body.recentCompleted.length, 2);
    assert.equal(body.recentCompleted[0].key, 'wf_d');
    assert.equal(body.recentCompleted[0].project.slug, 'beta');
    assert.equal(typeof body.recentCompleted[0].cycleDays, 'number');
    assert.equal(body.activeChanges.length, 2);
    assert.equal(body.activeChanges[0].key, 'wf_b');
    assert.deepEqual(body.activeChanges[0].capabilities, []);
    assert.equal(body.activeChanges[1].acceptance.passed, 3);
  } finally {
    await app.close();
  }
});

test('workflow metrics handles an empty database and custom month counts', async () => {
  const db = { async query() { return [[]]; } };
  const app = await start(db);
  try {
    const response = await app.inject({ method: 'GET', url: '/api/workflow/metrics?months=3' });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.months, 3);
    assert.equal(body.monthly.length, 3);
    assert.equal(body.summary.activeChanges, 0);
    assert.equal(body.summary.activeProjects, 0);
    assert.equal(body.summary.delta.startedPercent, null);
    assert.equal(body.summary.delta.completedPercent, null);
    assert.equal(body.summary.avgCycleDays, null);
    assert.equal(body.summary.medianCycleDays, null);
    assert.equal(body.summary.onTimeRate, null);
    assert.deepEqual(body.recentCompleted, []);
    assert.deepEqual(body.activeChanges, []);
    assert.deepEqual(body.byWorkflow, []);
    assert.deepEqual(body.byProject, []);
  } finally {
    await app.close();
  }
});

test('GET /api/workflow/changes filters by status, project and clamps the limit', async () => {
  const calls = [];
  const db = {
    async query(sql, params) {
      calls.push([String(sql), params]);
      if (sql.includes('FROM workflow_changes')) return [[row()]];
      return [[]];
    },
  };
  const app = await start(db);
  try {
    const filtered = await app.inject({ method: 'GET', url: '/api/workflow/changes?status=active&project=acme&limit=2' });
    assert.equal(filtered.statusCode, 200);
    assert.equal(filtered.json().items.length, 1);
    assert.equal(filtered.json().items[0].key, 'wf_a');
    const [sql, params] = calls.find(([text]) => text.includes('FROM workflow_changes'));
    assert.match(sql, /WHERE wc\.status = \? AND p\.slug = \?/);
    assert.match(sql, /LIMIT \?/);
    assert.deepEqual(params, ['active', 'acme', 2]);

    const invalid = await app.inject({ method: 'GET', url: '/api/workflow/changes?status=deleted' });
    assert.equal(invalid.statusCode, 400);
    assert.equal(invalid.json().error, 'invalid_status');

    const huge = await app.inject({ method: 'GET', url: '/api/workflow/changes?limit=9999' });
    assert.equal(huge.statusCode, 200);
    const hugeCall = calls.filter(([text]) => text.includes('FROM workflow_changes')).at(-1);
    assert.equal(hugeCall[1].at(-1), 500, 'limit is capped');
    assert.equal(hugeCall[1].length, 1, 'status filter is optional');
  } finally {
    await app.close();
  }
});

test('GET /api/projects/:slug/workflow returns the project, changes and metrics', async () => {
  const now = new Date();
  const rows = [
    row({
      startedAt: shanghaiInstant(0, 2),
      lastActivityAt: shanghaiInstant(0, 2),
      status: 'active',
      phase: 'build',
    }),
    row({
      id: 2,
      changeKey: 'wf_b',
      requirementId: 'WF-b',
      name: 'refund',
      status: 'archived',
      phase: 'archive',
      startedAt: shanghaiInstant(-1, 5),
      completedAt: shanghaiInstant(0, 1),
      lastActivityAt: shanghaiInstant(0, 1),
      progress: 100,
      acceptancePassed: 2,
    }),
  ];
  const db = {
    async query(sql, params) {
      if (sql.includes('SELECT id, slug, name FROM projects')) {
        return params?.[0] === 'acme' ? [[{ id: 7, slug: 'acme', name: 'Acme' }]] : [[]];
      }
      if (sql.includes('FROM workflow_changes')) return [rows];
      return [[]];
    },
  };
  const app = await start(db);
  try {
    const response = await app.inject({ method: 'GET', url: '/api/projects/acme/workflow' });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.project.slug, 'acme');
    assert.equal(body.changes.length, 2);
    assert.equal(body.changes[0].key, 'wf_a');
    assert.equal(body.changes[0].project.name, 'Acme');
    assert.equal(body.metrics.summary.activeChanges, 1);
    assert.equal(body.metrics.summary.completedThisMonth, 1);
    assert.equal(body.metrics.monthly.at(-1).completed, 1);
    assert.equal(body.metrics.monthly.at(-1).month, monthKey(now));

    const missing = await app.inject({ method: 'GET', url: '/api/projects/ghost/workflow' });
    assert.equal(missing.statusCode, 404);
    assert.equal(missing.json().error, 'project_not_found');
  } finally {
    await app.close();
  }
});
