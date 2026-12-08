import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ProjectRegistry } from '../lib/registry.js';
import { DEFAULT_MODULES } from '../lib/project-config.js';

async function fixtureProject() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-registry-'));
  await writeFile(path.join(root, 'package.json'), JSON.stringify({
    name: 'acme',
    dependencies: { react: '^19.0.0' },
  }));
  return root;
}

async function dataDir() {
  return mkdtemp(path.join(os.tmpdir(), 'arcvista-registry-data-'));
}

test('add persists projectType, tags and default modules', async () => {
  const root = await fixtureProject();
  const dir = await dataDir();
  try {
    const registry = new ProjectRegistry(dir);
    const { project } = await registry.add({
      projectPath: root,
      name: 'acme',
      projectType: 'frontend',
      tags: ['React', 'Vite'],
      configSource: 'model',
    });
    assert.equal(project.projectType, 'frontend');
    assert.deepEqual(project.tags, ['React', 'Vite']);
    assert.deepEqual(project.enabledModules, DEFAULT_MODULES.frontend);
    assert.equal(project.configSource, 'model');

    const persisted = JSON.parse(await readFile(path.join(dir, 'projects.json'), 'utf8'));
    assert.equal(persisted.projects[0].projectType, 'frontend');
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(dir, { recursive: true, force: true });
  }
});

test('duplicate import with a new type resets modules but keeps a customized set', async () => {
  const root = await fixtureProject();
  const dir = await dataDir();
  try {
    const registry = new ProjectRegistry(dir);
    const { project } = await registry.add({ projectPath: root, name: 'acme', projectType: 'mixed' });
    await registry.updateConfig(project.id, { enabledModules: ['overview', 'wiki'] });

    const sameType = await registry.add({ projectPath: root, name: 'acme', projectType: 'mixed' });
    assert.deepEqual(sameType.project.enabledModules, ['overview', 'wiki']);

    const newType = await registry.add({ projectPath: root, name: 'acme', projectType: 'backend' });
    assert.equal(newType.project.projectType, 'backend');
    assert.deepEqual(newType.project.enabledModules, DEFAULT_MODULES.backend);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(dir, { recursive: true, force: true });
  }
});

test('updateConfig resets modules when the type changes without explicit modules', async () => {
  const root = await fixtureProject();
  const dir = await dataDir();
  try {
    const registry = new ProjectRegistry(dir);
    const { project } = await registry.add({ projectPath: root, name: 'acme', projectType: 'mixed' });
    const result = await registry.updateConfig(project.id, { projectType: 'frontend' });
    assert.equal(result.project.projectType, 'frontend');
    assert.deepEqual(result.project.enabledModules, DEFAULT_MODULES.frontend);
    assert.equal(result.resetModules, true);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(dir, { recursive: true, force: true });
  }
});

test('updateConfig keeps explicit modules on an explicit type change', async () => {
  const root = await fixtureProject();
  const dir = await dataDir();
  try {
    const registry = new ProjectRegistry(dir);
    const { project } = await registry.add({ projectPath: root, name: 'acme', projectType: 'mixed' });
    const result = await registry.updateConfig(project.id, {
      projectType: 'frontend',
      enabledModules: ['overview', 'wiki'],
    });
    assert.deepEqual(result.project.enabledModules, ['overview', 'wiki']);
    assert.equal(result.resetModules, false);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(dir, { recursive: true, force: true });
  }
});

test('init migrates legacy project records once', async () => {
  const root = await fixtureProject();
  const dir = await dataDir();
  try {
    await writeFile(path.join(dir, 'projects.json'), JSON.stringify({
      version: 1,
      projects: [{
        id: 'legacy',
        name: 'legacy',
        path: root,
        type: 'frontend',
        stack: ['React'],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      }],
    }, null, 2));

    const registry = new ProjectRegistry(dir);
    await registry.init();
    const migrated = await registry.get('legacy');
    assert.equal(migrated.projectType, 'frontend');
    assert.deepEqual(migrated.tags, ['React']);
    assert.deepEqual(migrated.enabledModules, DEFAULT_MODULES.frontend);
    assert.equal(migrated.configSource, 'default');

    const persisted = JSON.parse(await readFile(path.join(dir, 'projects.json'), 'utf8'));
    assert.equal(persisted.projects[0].projectType, 'frontend');

    const second = new ProjectRegistry(dir);
    await second.init();
    const again = await second.get('legacy');
    assert.equal(again.projectType, 'frontend');
    assert.deepEqual(again.enabledModules, DEFAULT_MODULES.frontend);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(dir, { recursive: true, force: true });
  }
});

test('init adds newly defaulted modules to default-configured projects only', async () => {
  const root = await fixtureProject();
  const dir = await dataDir();
  try {
    const legacyDefaults = ['overview', 'portrait', 'codegraph', 'endpoints', 'conventions', 'wiki', 'workflow'];
    await writeFile(path.join(dir, 'projects.json'), `${JSON.stringify({
      version: 1,
      projects: [
        {
          id: 'default-proj', name: 'default', path: root, kind: '多模块后端服务', type: 'backend', stack: [],
          projectType: 'backend', tags: [], enabledModules: legacyDefaults, configSource: 'default',
          createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
        },
        {
          id: 'manual-proj', name: 'manual', path: root, kind: '多模块后端服务', type: 'backend', stack: [],
          projectType: 'backend', tags: [], enabledModules: legacyDefaults, configSource: 'manual',
          createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
        },
      ],
    }, null, 2)}\n`, 'utf8');

    const registry = new ProjectRegistry(dir);
    await registry.init();
    const auto = await registry.get('default-proj');
    const manual = await registry.get('manual-proj');
    assert.deepEqual(auto.enabledModules, DEFAULT_MODULES.backend);
    assert.ok(auto.enabledModules.includes('process'));
    assert.deepEqual(manual.enabledModules, legacyDefaults, 'manual module choices must not be rewritten');
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(dir, { recursive: true, force: true });
  }
});
