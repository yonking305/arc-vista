import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as tar from 'tar';
import { createSubpluginService, validateManifest } from '../lib/subplugins.js';

async function makeArchive(root, layout, files) {
  const stage = path.join(root, `stage-${layout}`);
  const source = path.join(stage, layout);
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(source, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  }
  const archive = path.join(root, `${layout}.tgz`);
  await tar.c({ gzip: true, cwd: stage, file: archive }, [layout]);
  const buffer = await readFile(archive);
  return { archive, sha256: createHash('sha256').update(buffer).digest('hex'), size: buffer.length };
}

async function waitForJob(service, jobId) {
  for (let index = 0; index < 80; index += 1) {
    const job = service.job(jobId);
    if (job?.status !== 'running') return job;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('install job did not finish');
}

test('validates the platform subplugin manifest', () => {
  const manifest = validateManifest({
    schema: 1,
    plugins: [{
      id: 'archify', name: 'Archify', version: '1.0.0', kind: 'asset', file: 'archify/1.0.0/archify.tgz',
      sha256: 'a'.repeat(64), size: 12, layout: 'archify',
    }],
  });
  assert.equal(manifest.plugins[0].id, 'archify');
  assert.throws(() => validateManifest({ schema: 1, plugins: [{ id: 'bad id' }] }), /缺少 id/);
  assert.throws(() => validateManifest({ schema: 1, plugins: [{ id: 'archify', version: '1', kind: 'asset', file: '../x', sha256: 'a'.repeat(64), size: 1 }] }), /路径无效/);
});

test('downloads, verifies and installs an asset, and refreshes skills', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-subplugin-test-'));
  const archive = await makeArchive(root, 'archify', {
    'SKILL.md': '---\nname: archify\ndescription: test skill\n---\n\nUse Archify.',
    'package.json': '{"name":"archify","version":"1.0.0"}',
  });
  const pluginRoot = path.join(root, 'plugin');
  const dataDir = path.join(root, 'data');
  await mkdir(pluginRoot, { recursive: true });
  const manifest = {
    schema: 1,
    plugins: [{
      id: 'archify', name: 'Archify', version: '1.0.0', kind: 'asset', file: 'archify/1.0.0/archify.tgz',
      sha256: archive.sha256, size: archive.size, layout: 'archify', packageName: null,
    }],
  };
  await mkdir(path.join(root, 'platform', 'plugins', 'archify', '1.0.0'), { recursive: true });
  await writeFile(path.join(root, 'platform', 'plugins', 'manifest.json'), JSON.stringify(manifest));
  await writeFile(path.join(root, 'platform', 'plugins', 'archify', '1.0.0', 'archify.tgz'), await readFile(archive.archive));
  const server = createServer(async (req, res) => {
    try {
      const file = path.join(root, 'platform', decodeURIComponent(req.url || '/'));
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': file.endsWith('.json') ? 'application/json' : 'application/octet-stream' });
      res.end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    let refreshed = 0;
    const service = createSubpluginService({ dataDir, pluginRoot, onSkillsChanged: async () => { refreshed += 1; } });
    const platformUrl = `http://127.0.0.1:${server.address().port}`;
    const status = await service.status(platformUrl);
    assert.equal(status.platform.online, true);
    assert.equal(status.items.find((item) => item.id === 'archify').downloadable, true);
    const { jobId } = await service.install(['archify'], platformUrl);
    const job = await waitForJob(service, jobId);
    assert.equal(job.status, 'done');
    assert.equal(job.items.archify.status, 'done');
    assert.equal(await readFile(path.join(dataDir, 'packages', 'archify', '1.0.0', 'SKILL.md'), 'utf8').then((text) => text.includes('Archify')), true);
    assert.equal(refreshed, 1);
    const removed = await service.uninstall(['archify']);
    assert.equal(removed.items[0].ok, true);
    await assert.rejects(readFile(path.join(dataDir, 'packages', 'archify', '1.0.0', 'SKILL.md')), { code: 'ENOENT' });
    const after = await service.status(platformUrl);
    assert.equal(after.items.find((item) => item.id === 'archify').installed, false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  }
});

test('hides a legacy bundled skill without deleting its source', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-subplugin-legacy-test-'));
  const pluginRoot = path.join(root, 'plugin');
  const dataDir = path.join(root, 'data');
  const skillDir = path.join(pluginRoot, 'skills', 'archify');
  await mkdir(skillDir, { recursive: true });
  await writeFile(path.join(skillDir, 'SKILL.md'), '---\nname: archify\ndescription: legacy\n---\n\nLegacy.');
  try {
    const service = createSubpluginService({ dataDir, pluginRoot });
    const before = await service.status('');
    assert.equal(before.items.find((item) => item.id === 'archify').source, 'legacy');
    const result = await service.uninstall(['archify']);
    assert.equal(result.items[0].ok, true);
    assert.equal(result.items[0].hidden, true);
    const after = await service.status('');
    const status = after.items.find((item) => item.id === 'archify');
    assert.equal(status.installed, false);
    assert.equal(status.hidden, true);
    assert.equal(await readFile(path.join(skillDir, 'SKILL.md'), 'utf8').then((text) => text.includes('Legacy')), true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('installs a DSH bundle through the verified local path', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-subplugin-dsh-test-'));
  const archive = await makeArchive(root, 'package', {
    'package.json': '{"name":"comet-dsh-plugin","version":"0.5.7"}',
    'index.js': 'export const id = "comet";',
  });
  const pluginRoot = path.join(root, 'plugin');
  const dataDir = path.join(root, 'data');
  await mkdir(pluginRoot, { recursive: true });
  const manifest = {
    schema: 1,
    plugins: [{
      id: 'comet', name: 'Comet', version: '0.5.7', kind: 'dsh-bundle', file: 'comet/0.5.7/comet.tgz',
      sha256: archive.sha256, size: archive.size, layout: 'package', packageName: 'comet-dsh-plugin',
    }],
  };
  await mkdir(path.join(root, 'platform', 'plugins', 'comet', '0.5.7'), { recursive: true });
  await writeFile(path.join(root, 'platform', 'plugins', 'manifest.json'), JSON.stringify(manifest));
  await writeFile(path.join(root, 'platform', 'plugins', 'comet', '0.5.7', 'comet.tgz'), await readFile(archive.archive));
  const server = createServer(async (req, res) => {
    try {
      const file = path.join(root, 'platform', decodeURIComponent(req.url || '/'));
      res.writeHead(200, { 'content-type': file.endsWith('.json') ? 'application/json' : 'application/octet-stream' });
      res.end(await readFile(file));
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const calls = [];
    let tracked = [{ name: 'comet-dsh-plugin' }];
    const dsh = {
      available: () => true,
      listBundles: async () => tracked,
      install: async (directory, options) => { calls.push({ directory, options }); return { ok: true }; },
    };
    const service = createSubpluginService({ dataDir, pluginRoot, dsh });
    const platformUrl = `http://127.0.0.1:${server.address().port}`;
    const { jobId } = await service.install(['comet'], platformUrl);
    const job = await waitForJob(service, jobId);
    assert.equal(job.status, 'done');
    assert.equal(calls.length, 1);
    assert.match(calls[0].directory, /packages\/comet\/0\.5\.7/);
    assert.equal(calls[0].options.allowLocal, true);
    assert.equal(calls[0].options.packageName, 'comet-dsh-plugin');
    let removedName = null;
    dsh.remove = async (name) => { removedName = name; tracked = []; return { application: 'restart-required' }; };
    const removed = await service.uninstall(['comet']);
    assert.equal(removed.items[0].ok, true);
    assert.equal(removed.items[0].restartRequired, true);
    assert.equal(removedName, 'comet-dsh-plugin');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  }
});

async function writeInstalledBundle(dataDir, { id = 'comet', packageName = 'comet-dsh-plugin', version = '0.5.7' } = {}) {
  const dir = path.join(dataDir, 'packages', id, version);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: packageName, version }));
  await writeFile(path.join(dataDir, 'subplugins.json'), JSON.stringify({
    schema: 1,
    installed: {
      [id]: { id, version, kind: 'dsh-bundle', packageName, path: dir, installedAt: '2026-12-08T00:00:00.000Z' },
    },
  }));
  return dir;
}

test('uninstalls a DSH bundle ArcVista records after DSH dropped it', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-subplugin-dsh-missing-'));
  try {
    const dataDir = path.join(root, 'data');
    const dir = await writeInstalledBundle(dataDir);
    let removeCalls = 0;
    const dsh = {
      available: () => true,
      listBundles: async () => [],
      remove: async () => { removeCalls += 1; return { application: 'applied' }; },
    };
    const service = createSubpluginService({ dataDir, pluginRoot: path.join(root, 'plugin'), dsh });
    const result = await service.uninstall(['comet']);
    assert.equal(result.items[0].ok, true);
    assert.equal(result.items[0].dshMissing, true);
    assert.equal(removeCalls, 0);
    await assert.rejects(readFile(path.join(dir, 'package.json')), { code: 'ENOENT' });
    const records = JSON.parse(await readFile(path.join(dataDir, 'subplugins.json'), 'utf8'));
    assert.equal(records.installed.comet, undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('reports why DSH refuses to remove a bundle that is still tracked', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-subplugin-dsh-refused-'));
  try {
    const dataDir = path.join(root, 'data');
    const dir = await writeInstalledBundle(dataDir);
    const dsh = {
      available: () => true,
      listBundles: async () => [{ name: 'comet-dsh-plugin' }],
      remove: async () => ({ application: 'failed', error: { code: 'bundle-in-use' } }),
    };
    const service = createSubpluginService({ dataDir, pluginRoot: path.join(root, 'plugin'), dsh });
    const result = await service.uninstall(['comet']);
    assert.equal(result.items[0].ok, false);
    assert.match(result.items[0].error, /bundle 仍在运行/);
    assert.equal(JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8')).name, 'comet-dsh-plugin');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('surfaces the DSH operation diagnostic when removal fails', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-subplugin-dsh-diagnostic-'));
  try {
    const dataDir = path.join(root, 'data');
    await writeInstalledBundle(dataDir);
    const dsh = {
      available: () => true,
      listBundles: async () => [{ name: 'comet-dsh-plugin' }],
      remove: async () => ({ application: 'failed', error: { code: 'operation-error', diagnostic: 'reload failed' } }),
    };
    const service = createSubpluginService({ dataDir, pluginRoot: path.join(root, 'plugin'), dsh });
    const result = await service.uninstall(['comet']);
    assert.equal(result.items[0].ok, false);
    assert.match(result.items[0].error, /reload failed/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('finishes the local cleanup when DSH fails after dropping the dependency', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-subplugin-dsh-recovered-'));
  try {
    const dataDir = path.join(root, 'data');
    const dir = await writeInstalledBundle(dataDir);
    let tracked = true;
    const dsh = {
      available: () => true,
      listBundles: async () => (tracked ? [{ name: 'comet-dsh-plugin' }] : []),
      remove: async () => { tracked = false; return { application: 'failed', error: { code: 'operation-error', diagnostic: 'reload failed' } }; },
    };
    const service = createSubpluginService({ dataDir, pluginRoot: path.join(root, 'plugin'), dsh });
    const result = await service.uninstall(['comet']);
    assert.equal(result.items[0].ok, true);
    assert.equal(result.items[0].recovered, true);
    await assert.rejects(readFile(path.join(dir, 'package.json')), { code: 'ENOENT' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
