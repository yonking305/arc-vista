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
      if (sql.includes('FROM workflow_changes')) return [[]];
      if (sql.includes('INSERT INTO workflow_changes')) return [{ affectedRows: 1 }];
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
  const app = await buildApp({ db, logger: false, auth: false });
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
    assert.ok(!db.calls.some(([sql]) => sql.includes('workflow_changes')), 'payloads without workflow leave workflow_changes untouched');
    assert.ok(db.calls.some(([sql]) => sql === 'commit'));
  } finally {
    await app.close();
  }
});

test('POST /api/sync/ingest stores project type, tags and enabled modules', async () => {
  const db = fakeDb();
  const app = await buildApp({ db, logger: false, auth: false });
  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/sync/ingest',
      payload: {
        project: {
          slug: 'acme',
          name: 'Acme',
          kind: '前端应用',
          status: 'ok',
          projectType: 'frontend',
          tags: ['React', 'Vite'],
          enabledModules: ['overview', 'wiki'],
        },
        snapshot: { version: '#1', payload: { config: { projectType: 'frontend' } } },
      },
    });
    assert.equal(response.statusCode, 201);
    const insert = db.calls.find(([sql]) => sql.includes('INSERT INTO projects'));
    assert.ok(insert, 'project insert exists');
    assert.ok(insert[1].includes('frontend'));
    assert.ok(insert[1].includes(JSON.stringify(['React', 'Vite'])));
    assert.ok(insert[1].includes(JSON.stringify(['overview', 'wiki'])));
  } finally {
    await app.close();
  }
});

test('POST /api/sync/ingest stores snapshot payload.process untouched', async () => {
  const db = fakeDb();
  const app = await buildApp({ db, logger: false, auth: false });
  try {
    const processPayload = {
      identifiedAt: '2026-12-08T09:14:00.000Z',
      businessCount: 1,
      candidateCount: 0,
      businesses: [{
        id: 'order',
        name: '订单',
        summary: '从加购到下单、取消的订单生命周期',
        source: 'model',
        flowStatus: 'ready',
        revision: 3,
        nodeCount: 2,
        edgeCount: 1,
        requirementCount: 1,
        domainPaths: ['src/main/java/com/shop/order'],
        graph: {
          nodes: [
            { id: 'n1', type: 'start', stage: 'trigger', title: '用户提交订单', detail: '', owner: 'src/main/java/com/shop/order', evidence: [{ path: 'order/OrderController.java', label: 'create' }], requirements: [] },
            { id: 'n2', type: 'decision', stage: 'validate', title: '库存是否充足', detail: '不足时提示可预约', owner: 'src/main/java/com/shop/inventory', evidence: [], requirements: [{ id: 'r1', text: '库存不足时应提示可预约', kind: 'rule' }] },
          ],
          edges: [{ id: 'e1', from: 'n1', to: 'n2', label: '提交', kind: 'failure' }],
        },
      }],
    };
    const response = await app.inject({
      method: 'POST',
      url: '/api/sync/ingest',
      payload: {
        project: { slug: 'acme', name: 'Acme', kind: '后端服务', enabledModules: ['overview', 'process'] },
        snapshot: { version: '#2', payload: { process: processPayload } },
      },
    });
    assert.equal(response.statusCode, 201);
    const insert = db.calls.find(([sql]) => sql.includes('INSERT INTO snapshots'));
    assert.ok(insert, 'snapshot insert exists');
    assert.deepEqual(JSON.parse(insert[1][9]).process, processPayload);
    const projectInsert = db.calls.find(([sql]) => sql.includes('INSERT INTO projects'));
    assert.ok(projectInsert[1].includes(JSON.stringify(['overview', 'process'])), 'process module is persisted on the project');
  } finally {
    await app.close();
  }
});

test('GET snapshot detail returns payload.process for the read-only flow tab', async () => {
  const processPayload = {
    identifiedAt: '2026-12-08T09:14:00.000Z',
    businessCount: 1,
    candidateCount: 2,
    businesses: [{
      id: 'order',
      name: '订单',
      flowStatus: 'ready',
      revision: 3,
      nodeCount: 2,
      edgeCount: 1,
      requirementCount: 0,
      domainPaths: ['src/main/java/com/shop/order'],
      graph: {
        nodes: [
          { id: 'n1', type: 'start', stage: 'trigger', title: '用户提交订单', detail: '', owner: 'src/main/java/com/shop/order', evidence: [], requirements: [] },
          { id: 'n2', type: 'step', stage: 'persist', title: '写入订单', detail: '', owner: 'src/main/java/com/shop/order', evidence: [], requirements: [] },
        ],
        edges: [{ id: 'e1', from: 'n1', to: 'n2', label: '', kind: 'async' }],
      },
    }],
  };
  const db = {
    async query(sql) {
      if (sql.includes('SELECT id, slug, name FROM projects')) return [[{ id: 7, slug: 'acme', name: 'Acme' }]];
      if (sql.includes('SELECT id FROM projects')) return [[{ id: 7 }]];
      if (sql.includes('FROM snapshots WHERE project_id')) {
        return [[{
          id: 11,
          version: '#2',
          health: 82,
          endpointCount: 0,
          moduleCount: 0,
          riskCount: 0,
          coverage: 0,
          createdAt: '2026-12-08 09:20:00',
          payload: JSON.stringify({ process: processPayload }),
        }]];
      }
      return [[]];
    },
  };
  const app = await buildApp({ db, logger: false, auth: false });
  try {
    const response = await app.inject({ method: 'GET', url: '/api/projects/acme/snapshots/%232' });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.deepEqual(body.payload.process, processPayload);
    assert.equal(body.payload.process.businesses[0].graph.nodes[1].stage, 'persist');
  } finally {
    await app.close();
  }
});

test('GET /api/projects returns parsed project type, tags and modules', async () => {
  const db = {
    async query(sql) {
      if (sql.includes('FROM projects p')) {
        return [[{
          id: 7,
          slug: 'acme',
          name: 'Acme',
          kind: '前端应用',
          projectType: 'frontend',
          tags: JSON.stringify(['React', 'Vite']),
          enabledModules: JSON.stringify(['overview', 'wiki']),
          stack: JSON.stringify([]),
        }]];
      }
      return [[]];
    },
  };
  const app = await buildApp({ db, logger: false, auth: false });
  try {
    const response = await app.inject({ method: 'GET', url: '/api/projects' });
    assert.equal(response.statusCode, 200);
    const project = response.json().items[0];
    assert.equal(project.projectType, 'frontend');
    assert.deepEqual(project.tags, ['React', 'Vite']);
    assert.deepEqual(project.enabledModules, ['overview', 'wiki']);
  } finally {
    await app.close();
  }
});

test('GET snapshot detail returns parsed payload', async () => {
  const db = {
    async query(sql) {
      if (sql.includes('SELECT id, slug, name FROM projects')) return [[{ id: 7, slug: 'acme', name: 'Acme' }]];
      if (sql.includes('SELECT id FROM projects')) return [[{ id: 7 }]];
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
  const app = await buildApp({ db, logger: false, auth: false });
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

test('GET diff returns endpoint, module and risk changes', async () => {
  const basePayload = {
    endpoints: [
      { method: 'GET', path: '/api/a', service: 'api', auth: '登录', contract: null },
      { method: 'GET', path: '/api/b', service: 'api', auth: '登录', contract: null },
    ],
    modules: [{ name: 'api', unit: 'api', type: 'Spring Boot', files: 2, loc: 10, coverage: 0, risk: '低' }],
    risks: [{ id: 'r1', title: '旧风险', severity: 'medium', detail: 'old', evidence: 'src' }],
  };
  const targetPayload = {
    endpoints: [
      { method: 'GET', path: '/api/a', service: 'api', auth: '公开', contract: null },
      { method: 'POST', path: '/api/c', service: 'api', auth: '登录', contract: null },
    ],
    modules: [
      { name: 'api', unit: 'api', type: 'Spring Boot', files: 3, loc: 14, coverage: 0, risk: '低' },
      { name: 'web', unit: 'web', type: 'React', files: 1, loc: 9, coverage: 0, risk: '低' },
    ],
    risks: [{ id: 'r2', title: '新风险', severity: 'high', detail: 'new', evidence: 'docs' }],
  };
  const db = {
    async query(sql) {
      if (sql.includes('SELECT id FROM projects')) return [[{ id: 7 }]];
      if (sql.includes('FROM snapshots WHERE project_id')) {
        return [[
          { version: '#1', health: 70, endpointCount: 2, moduleCount: 1, riskCount: 1, coverage: 0, createdAt: '2026-11-26 09:00:00', payload: basePayload },
          { version: '#2', health: 74, endpointCount: 2, moduleCount: 2, riskCount: 1, coverage: 0, createdAt: '2026-11-26 10:00:00', payload: targetPayload },
        ]];
      }
      return [[]];
    },
  };
  const app = await buildApp({ db, logger: false, auth: false });
  try {
    const response = await app.inject({ method: 'GET', url: '/api/projects/acme/diff?from=%231&to=%232' });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.delta.endpointsAdded, 1);
    assert.equal(body.delta.endpointsRemoved, 1);
    assert.equal(body.delta.endpointsChanged, 1);
    assert.equal(body.delta.modulesAdded, 1);
    assert.equal(body.delta.modulesChanged, 1);
    assert.equal(body.delta.risksAdded, 1);
    assert.equal(body.delta.risksRemoved, 1);
    assert.equal(body.changes.endpoints.changed[0].fields[0], 'auth');
  } finally {
    await app.close();
  }
});

test('plugin catalog, project install and upgrade', async () => {
  const calls = [];
  const db = {
    async query(sql, params) {
      calls.push([sql.replace(/\s+/g, ' ').trim(), params]);
      if (sql.includes('GROUP BY c.id')) {
        return [[{ id: 'arch-guard', name: '系统画像', version: '1.4.0', category: 'core', description: '画像', projects: 1, enabled: 1 }]];
      }
      if (sql.includes('SELECT id, slug, name FROM projects')) return [[{ id: 7, slug: 'acme', name: 'Acme' }]];
      if (sql.includes('SELECT id FROM projects')) return [[{ id: 7 }]];
      if (sql.includes('LEFT JOIN project_plugins pp ON pp.plugin_id = c.id AND pp.project_id')) {
        return [[{ id: 'arch-guard', name: '系统画像', latestVersion: '1.4.0', category: 'core', description: '画像', installedVersion: '1.3.0', state: 'enabled', config: null, updatedAt: null }]];
      }
      if (sql.includes('SELECT id, version FROM plugin_catalog')) return [[{ id: 'arch-guard', version: '1.4.0' }]];
      return [{}];
    },
  };
  const app = await buildApp({ db, logger: false, auth: false });
  try {
    const catalog = await app.inject({ method: 'GET', url: '/api/plugins' });
    assert.equal(catalog.statusCode, 200);
    assert.equal(catalog.json().items[0].latestVersion, '1.4.0');

    const projectPlugins = await app.inject({ method: 'GET', url: '/api/projects/acme/plugins' });
    assert.equal(projectPlugins.statusCode, 200);
    assert.equal(projectPlugins.json().items[0].installedVersion, '1.3.0');

    const installed = await app.inject({ method: 'PUT', url: '/api/projects/acme/plugins/arch-guard', payload: { state: 'enabled' } });
    assert.equal(installed.statusCode, 200);
    assert.equal(installed.json().plugin.version, '1.4.0');
    assert.ok(calls.some(([sql]) => sql.includes('INSERT INTO project_plugins')));

    const upgraded = await app.inject({ method: 'POST', url: '/api/projects/acme/plugins/arch-guard/upgrade' });
    assert.equal(upgraded.statusCode, 200);
    assert.equal(upgraded.json().plugin.version, '1.4.0');
  } finally {
    await app.close();
  }
});

test('admin login sets cookie and protects API routes', async () => {
  const db = { async query() { return [[]]; } };
  const app = await buildApp({ db, logger: false });
  try {
    const denied = await app.inject({ method: 'GET', url: '/api/projects' });
    assert.equal(denied.statusCode, 401);
    const deniedMe = await app.inject({ method: 'GET', url: '/api/auth/me' });
    assert.equal(deniedMe.statusCode, 401);

    const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: 'admin', password: 'arcvista' } });
    assert.equal(login.statusCode, 200);
    const cookie = login.headers['set-cookie'];
    assert.match(cookie, /arcvista_admin=/);

    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
    assert.equal(me.statusCode, 200);
    assert.equal(me.json().user.username, 'admin');

    const allowed = await app.inject({ method: 'GET', url: '/api/plugins', headers: { cookie } });
    assert.equal(allowed.statusCode, 200);
  } finally {
    await app.close();
  }
});

test('requirements API computes elapsed and delivery status', async () => {
  const now = Date.now();
  const db = {
    async query() {
      return [[{
        id: 'REQ-1', title: 'Demo', stage: '开发', progress: 50, ownerName: 'Chen',
        startedAt: new Date(now - 10 * 86400000).toISOString(), targetAt: new Date(now + 10 * 86400000).toISOString(),
        estimatedFinishAt: null, blockedReason: null, source: 'comet', lastActivityAt: new Date(now).toISOString(),
        updatedAt: new Date(now).toISOString(), projectSlug: 'acme', projectName: 'Acme',
      }]];
    },
  };
  const app = await buildApp({ db, logger: false, auth: false });
  try {
    const response = await app.inject({ method: 'GET', url: '/api/requirements' });
    assert.equal(response.statusCode, 200);
    const item = response.json().items[0];
    assert.equal(item.elapsedDays, 10);
    assert.equal(item.remainingDays, 10);
    assert.equal(item.scheduleStatus, 'on_track');
  } finally {
    await app.close();
  }
});
