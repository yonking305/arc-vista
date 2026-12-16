import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_MODULES,
  MODULE_CATALOG,
  PROJECT_TYPES,
  TAG_CATALOG,
  inferProjectType,
  moduleIds,
  normalizeProjectConfig,
  projectTypeLabel,
} from '../lib/project-config.js';

test('default matrix: mixed 9, backend 9, frontend 8 without endpoints', () => {
  assert.deepEqual(DEFAULT_MODULES.mixed, ['overview', 'portrait', 'codegraph', 'endpoints', 'conventions', 'wiki', 'process', 'impact', 'workflow']);
  assert.deepEqual(DEFAULT_MODULES.backend, DEFAULT_MODULES.mixed);
  assert.deepEqual(DEFAULT_MODULES.frontend, ['overview', 'portrait', 'codegraph', 'conventions', 'wiki', 'process', 'impact', 'workflow']);
  assert.equal(MODULE_CATALOG.length, 9);
  assert.equal(PROJECT_TYPES.length, 3);
  assert.ok(TAG_CATALOG.includes('React'));
  assert.deepEqual(moduleIds(), DEFAULT_MODULES.mixed);
});

test('normalize rejects unknown type, dedupes tags and forces overview', () => {
  const config = normalizeProjectConfig({
    projectType: 'nope',
    tags: ['React', ' React ', 'Vue', '', 'x'.repeat(80)],
    enabledModules: ['wiki', 'unknown', 'wiki'],
  }, { detected: { type: 'frontend', stack: ['React'] } });
  assert.equal(config.projectType, 'frontend');
  assert.deepEqual(config.tags, ['React', 'Vue', 'x'.repeat(40)]);
  assert.ok(config.enabledModules.includes('overview'));
  assert.ok(!config.enabledModules.includes('unknown'));
  assert.equal(new Set(config.enabledModules).size, config.enabledModules.length);
  assert.equal(config.configSource, 'manual');
});

test('empty enabledModules falls back to type defaults', () => {
  const config = normalizeProjectConfig({ projectType: 'frontend', enabledModules: [] });
  assert.deepEqual(config.enabledModules, DEFAULT_MODULES.frontend);
});

test('overview cannot be removed by an explicit module list', () => {
  const config = normalizeProjectConfig({ projectType: 'mixed', enabledModules: ['wiki', 'workflow'] });
  assert.deepEqual(config.enabledModules, ['overview', 'wiki', 'workflow']);
});

test('tags are capped at 20 and config source is validated', () => {
  const tags = Array.from({ length: 30 }, (_, index) => `tag-${index}`);
  const config = normalizeProjectConfig({ projectType: 'mixed', tags, configSource: 'unknown' });
  assert.equal(config.tags.length, 20);
  assert.equal(config.configSource, 'manual');
  assert.equal(normalizeProjectConfig({ configSource: 'model' }).configSource, 'model');
  assert.equal(normalizeProjectConfig({ configSource: 'default' }).configSource, 'default');
});

test('inferProjectType maps detected types and node stacks', () => {
  assert.equal(inferProjectType({ type: 'fullstack' }), 'mixed');
  assert.equal(inferProjectType({ type: 'frontend' }), 'frontend');
  assert.equal(inferProjectType({ type: 'backend' }), 'backend');
  assert.equal(inferProjectType({ type: 'data' }), 'backend');
  assert.equal(inferProjectType({ type: 'node', stack: ['React', 'Node HTTP'] }), 'mixed');
  assert.equal(inferProjectType({ type: 'node', stack: ['Node HTTP'] }), 'backend');
  assert.equal(inferProjectType({ type: 'unknown', stack: ['Vue'] }), 'frontend');
  assert.equal(inferProjectType({ type: 'unknown', stack: ['Spring Boot'] }), 'backend');
  assert.equal(inferProjectType({}), 'mixed');
});

test('labels fall back to ids for unknown values', () => {
  assert.equal(projectTypeLabel('mixed', 'zh'), '混合型');
  assert.equal(projectTypeLabel('frontend', 'en'), 'Frontend');
  assert.equal(projectTypeLabel('unknown'), 'unknown');
});
