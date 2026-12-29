import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, rm, writeFile, readFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import {
  collectImpactDiff,
  listImpactBranches,
  listImpactGraph,
  readImpactReport,
  sanitizeImpactReport,
  startImpactJob,
  impactJobView,
} from '../lib/impact.js';
import { ProjectRegistry } from '../lib/registry.js';
import { createArcVistaHandler } from '../lib/http.js';

const run = promisify(execFile);
const git = (root, args) => run('git', ['-C', root, ...args]);

async function gitRepo() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-impact-'));
  await git(root, ['init', '-b', 'main']);
  await git(root, ['config', 'user.email', 'test@arcvista.local']);
  await git(root, ['config', 'user.name', 'ArcVista Test']);
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'demo' }), 'utf8');
  await writeFile(path.join(root, 'README.md'), 'base\n', 'utf8');
  await mkdir(path.join(root, 'src', 'order'), { recursive: true });
  await writeFile(path.join(root, 'src', 'order', 'OrderService.java'), 'class OrderService {}\n', 'utf8');
  await git(root, ['add', '.']);
  await git(root, ['commit', '-m', 'chore: base']);
  await git(root, ['checkout', '-b', 'feature/impact']);
  await writeFile(path.join(root, 'README.md'), 'base\nfeature change\n', 'utf8');
  await writeFile(path.join(root, 'src', 'order', 'OrderService.java'), 'class OrderService { int total() { return 2; } }\n', 'utf8');
  await mkdir(path.join(root, 'web'), { recursive: true });
  await writeFile(path.join(root, 'web', 'App.tsx'), 'export function App() { return null; }\n', 'utf8');
  await mkdir(path.join(root, 'db', 'migration'), { recursive: true });
  await writeFile(path.join(root, 'db', 'migration', 'V2__order_total.sql'), 'ALTER TABLE orders ADD COLUMN total INT;\n', 'utf8');
  await git(root, ['add', '.']);
  await git(root, ['commit', '-m', 'feat: order total and web app']);
  return root;
}

function fakeImpactLlm(parsed = null) {
  return {
    selection: () => ({ provider: 'test', model: 'fake-model' }),
    async callJson() {
      return {
        ok: true,
        parsed: parsed || {
          summary: '本次改动新增订单金额字段并增加前端页面与 SQL 迁移。',
          features: [{ title: '订单金额统计', detail: '订单表新增 total 字段，服务层计算总金额。', files: ['db/migration/V2__order_total.sql'] }],
          frontend: [{ title: '新增 App 页面', detail: '前端新增 App 组件。', files: ['web/App.tsx'] }],
          backend: [{ title: '订单服务改动', detail: 'OrderService 增加总金额计算。', files: ['src/order/OrderService.java'] }],
          database: [{ title: '订单表新增列', detail: 'V2 迁移为 orders 表加 total 字段。', files: ['db/migration/V2__order_total.sql'] }],
          endpoints: [],
          risks: [{ severity: 'high', title: '老数据缺少 total', detail: '迁移未回填历史订单，统计可能为空。', files: ['db/migration/V2__order_total.sql'] }],
          recommendations: [{ title: '先执行迁移再发布', detail: '按 SQL → 后端 → 前端顺序发布。', files: [] }],
          process: [{ title: '下单流程增加金额统计', detail: '下单链路需要计算并保存订单总额。', files: [] }],
          ddl: [{ title: '订单表新增 total 列', object: 'orders', description: '来自 V2 迁移脚本。', sql: 'ALTER TABLE orders ADD COLUMN total INT;', files: ['db/migration/V2__order_total.sql'], confidence: 'confirmed' }],
          dml: [{ title: '回填历史订单金额', object: 'orders', description: '历史订单 total 回填为 0（推断，需确认）。', sql: 'UPDATE orders SET total = 0 WHERE total IS NULL;', files: ['db/migration/V2__order_total.sql'], confidence: 'inferred' }],
          scope: [
            { area: 'database', target: 'orders 表', detail: '新增 total 列，历史数据需回填。', level: 'high', files: ['db/migration/V2__order_total.sql'] },
            { area: 'api', target: '订单金额统计', detail: '订单相关接口返回金额统计。', level: 'medium', files: [] },
          ],
        },
        meta: { used: true, provider: 'test', model: 'fake-model', status: 'ok' },
      };
    },
  };
}

async function waitForJob(projectId, timeoutMs = 8000) {
  const started = Date.now();
  let last = null;
  while (Date.now() - started < timeoutMs) {
    last = impactJobView(projectId);
    if (last && ['ready', 'failed'].includes(last.status)) return last;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  throw new Error(`impact job did not finish: ${JSON.stringify(last)}`);
}

test('lists branches through git', async () => {
  const root = await gitRepo();
  try {
    const result = await listImpactBranches(root);
    assert.equal(result.isRepo, true);
    assert.ok(result.branches.some((branch) => branch.name === 'main'));
    assert.ok(result.branches.some((branch) => branch.name === 'feature/impact' && branch.current));
    assert.equal(result.currentBranch, 'feature/impact');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('compares two branches and collects the diff', async () => {
  const root = await gitRepo();
  try {
    const diff = await collectImpactDiff(root, 'main', 'feature/impact');
    assert.equal(diff.base.name, 'main');
    assert.equal(diff.head.name, 'feature/impact');
    assert.ok(diff.mergeBase);
    const paths = diff.diff.files.map((file) => file.path);
    assert.ok(paths.includes('web/App.tsx'));
    assert.ok(paths.includes('db/migration/V2__order_total.sql'));
    assert.ok(paths.includes('src/order/OrderService.java'));
    assert.ok(diff.diff.files.find((file) => file.path === 'web/App.tsx').status === 'A');
    assert.ok(diff.diff.files.find((file) => file.path === 'README.md').status === 'M');
    assert.equal(diff.diff.commits.length, 1);
    assert.match(diff.diff.commits[0].subject, /order total/);
    assert.ok(diff.diff.sqlFiles.includes('db/migration/V2__order_total.sql'));
    assert.match(diff.diff.keyPatch, /ADD COLUMN total/);
    assert.ok(diff.diff.keyFilesCount >= 1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('rejects comparing a branch with itself', async () => {
  const root = await gitRepo();
  try {
    await assert.rejects(() => collectImpactDiff(root, 'main', 'main'), /相同/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('sanitizes the model report into the eight sections', () => {
  const report = sanitizeImpactReport({
    summary: 'summary text',
    features: ['plain point'],
    risks: [{ title: 'risk', detail: 'detail', severity: 'urgent' }],
    recommendations: [{ title: 'do it', priority: 'high' }],
    process: 'not-an-array',
  });
  assert.equal(report.summary, 'summary text');
  assert.deepEqual(report.features[0], { title: 'plain point', detail: '', files: [] });
  assert.equal(report.risks[0].severity, 'medium');
  assert.equal(report.recommendations[0].priority, 'high');
  assert.deepEqual(report.process, []);
  assert.deepEqual(report.database, []);
});

test('sanitizes DDL/DML scripts and impact scope', () => {
  const report = sanitizeImpactReport({
    summary: 's',
    ddl: [
      { title: 'add column', object: 'orders', sql: 'ALTER TABLE orders ADD COLUMN total INT;', files: ['db/V2.sql'], confidence: 'confirmed' },
      'CREATE INDEX idx_orders_total ON orders(total);',
    ],
    dml: [{ title: 'backfill', object: 'orders', sql: 'UPDATE orders SET total = 0 WHERE total IS NULL;', description: 'inferred' }],
    scope: [
      { area: 'database', target: 'orders', detail: 'new column', level: 'high', files: ['db/V2.sql'] },
      { area: 'unknown-area', target: 'weird', level: 'urgent' },
      'plain scope',
    ],
  });
  assert.equal(report.ddl.length, 2);
  assert.equal(report.ddl[0].confidence, 'confirmed');
  assert.equal(report.ddl[1].confidence, 'inferred');
  assert.match(report.ddl[1].sql, /CREATE INDEX/);
  assert.equal(report.dml[0].confidence, 'inferred');
  assert.equal(report.scope[0].area, 'database');
  assert.equal(report.scope[0].level, 'high');
  assert.equal(report.scope[1].area, 'other');
  assert.equal(report.scope[1].level, 'medium');
  assert.equal(report.scope[2].target, 'plain scope');
});

test('runs an impact job and saves the report', async () => {
  const root = await gitRepo();
  try {
    const project = { id: 'impact-test', name: 'demo', path: root, projectType: 'mixed' };
    const started = startImpactJob({ project, base: 'main', head: 'feature/impact', llm: fakeImpactLlm(), options: {} });
    assert.equal(started.job.status, 'running');
    const job = await waitForJob(project.id);
    assert.equal(job.status, 'ready', job.error || '');
    assert.deepEqual(job.model, { provider: 'test', model: 'fake-model' });
    const report = await readImpactReport(root, { base: 'main', head: 'feature/impact' });
    assert.equal(report.base.name, 'main');
    assert.equal(report.head.name, 'feature/impact');
    assert.equal(report.report.summary, '本次改动新增订单金额字段并增加前端页面与 SQL 迁移。');
    assert.equal(report.report.features.length, 1);
    assert.equal(report.report.frontend[0].files[0], 'web/App.tsx');
    assert.equal(report.report.risks[0].severity, 'high');
    assert.equal(report.report.process.length, 1);
    assert.equal(report.report.ddl.length, 1);
    assert.match(report.report.ddl[0].sql, /ALTER TABLE orders ADD COLUMN total INT/);
    assert.equal(report.report.ddl[0].confidence, 'confirmed');
    assert.equal(report.report.dml.length, 1);
    assert.equal(report.report.dml[0].confidence, 'inferred');
    assert.equal(report.report.scope.length, 2);
    assert.equal(report.report.scope[0].area, 'database');
    assert.equal(report.report.scope[0].level, 'high');
    assert.ok(report.diff.sqlFiles.includes('db/migration/V2__order_total.sql'));
    assert.equal(report.diff.stats.files, 4);
    const raw = JSON.parse(await readFile(path.join(root, '.arcvista', 'impact', 'latest.json'), 'utf8'));
    assert.equal(raw.report.recommendations.length, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('fails the job with a clear message when no model is available', async () => {
  const root = await gitRepo();
  try {
    const project = { id: 'impact-no-llm', name: 'demo', path: root };
    startImpactJob({ project, base: 'main', head: 'feature/impact', llm: null, options: {} });
    const job = await waitForJob(project.id);
    assert.equal(job.status, 'failed');
    assert.match(job.error, /模型/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('exposes impact APIs over HTTP', async () => {
  const root = await gitRepo();
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-impact-data-'));
  const registry = new ProjectRegistry(dataDir);
  const project = await registry.add({ projectPath: root, name: 'demo', projectType: 'mixed' });
  const id = project.project?.id || project.id;
  const llm = fakeImpactLlm();
  const handler = createArcVistaHandler({ registry, llm, dataDir, picker: null });
  const server = createServer((req, res) => handler(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/arcvista/api/projects/${id}/impact`;
  try {
    const overview = await (await fetch(base)).json();
    assert.equal(overview.ok, true);
    assert.ok(overview.branches.some((branch) => branch.name === 'main'));
    assert.ok(overview.graph.commits.length >= 2);
    assert.equal(overview.report, null);

    const bad = await fetch(`${base}/analyze`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ base: 'main', head: 'main' }),
    });
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).message, /相同/);

    const started = await fetch(`${base}/analyze`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ base: 'main', head: 'feature/impact' }),
    });
    assert.equal(started.status, 202);
    assert.equal((await started.json()).job.status, 'running');

    let job = null;
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      job = (await (await fetch(`${base}/job`)).json()).job;
      if (job && ['ready', 'failed'].includes(job.status)) break;
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    assert.equal(job?.status, 'ready', job?.error || '');

    const withReport = await (await fetch(`${base}?base=main&head=feature/impact`)).json();
    assert.equal(withReport.report.base.name, 'main');
    assert.equal(withReport.report.report.risks[0].title, '老数据缺少 total');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});


test('lists the commit graph with refs and lane layout', async () => {
  const root = await gitRepo();
  try {
    const graph = await listImpactGraph(root);
    assert.equal(graph.isRepo, true);
    assert.equal(graph.currentBranch, 'feature/impact');
    assert.ok(graph.commits.length >= 2);
    assert.equal(graph.truncated, false);
    assert.ok(graph.commits.some((row) => row.refs.some((ref) => ref.type === 'head' && ref.name.includes('feature/impact'))));
    assert.ok(graph.commits.some((row) => row.refs.some((ref) => ref.name === 'main')));
    for (const row of graph.commits) {
      assert.equal(typeof row.lane, 'number');
      assert.ok(Array.isArray(row.linesBefore));
      assert.ok(Array.isArray(row.linesAfter));
      assert.ok(Array.isArray(row.links));
      assert.ok(Array.isArray(row.parents));
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('compares two explicit commits and works in both directions', async () => {
  const root = await gitRepo();
  try {
    const mainSha = (await git(root, ['rev-parse', 'main'])).stdout.trim();
    const featureSha = (await git(root, ['rev-parse', 'feature/impact'])).stdout.trim();
    const forward = await collectImpactDiff(root, mainSha, featureSha);
    assert.equal(forward.base.commit, mainSha);
    assert.equal(forward.head.commit, featureSha);
    assert.ok(forward.diff.files.some((file) => file.path === 'web/App.tsx'));
    const reverse = await collectImpactDiff(root, featureSha, mainSha);
    assert.equal(reverse.base.commit, featureSha);
    assert.equal(reverse.head.commit, mainSha);
    const removed = reverse.diff.files.find((file) => file.path === 'web/App.tsx');
    assert.equal(removed?.status, 'D');
    assert.match(reverse.notes.join(' '), /祖先/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('diffs the two commit trees directly when branches diverged', async () => {
  const root = await gitRepo();
  try {
    await git(root, ['checkout', 'main']);
    await writeFile(path.join(root, 'main-only.txt'), 'main side\n', 'utf8');
    await git(root, ['add', 'main-only.txt']);
    await git(root, ['commit', '-m', 'feat: main side change']);
    const mainSha = (await git(root, ['rev-parse', 'main'])).stdout.trim();
    const featureSha = (await git(root, ['rev-parse', 'feature/impact'])).stdout.trim();
    const diff = await collectImpactDiff(root, mainSha, featureSha);
    const paths = diff.diff.files.map((file) => file.path);
    assert.ok(paths.includes('main-only.txt'), 'main-only file should appear as removed');
    assert.ok(paths.includes('web/App.tsx'), 'feature-only file should appear as added');
    assert.equal(diff.diff.files.find((file) => file.path === 'main-only.txt').status, 'D');
    assert.ok(diff.mergeBase, 'merge-base is still reported for context');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
