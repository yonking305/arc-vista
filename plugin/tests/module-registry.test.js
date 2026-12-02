import assert from 'node:assert/strict';
import test from 'node:test';
import { listModules, getModule, getRunnableModule, factsHash, validateModuleResult } from '../lib/module-registry.js';

test('lists all seven modules and keeps planned modules non-runnable', () => {
  const modules = listModules();
  assert.deepEqual(modules.map((module) => module.id), ['overview', 'portrait', 'codegraph', 'endpoints', 'conventions', 'wiki', 'workflow']);
  assert.equal(getModule('endpoints').group, 'contract');
  assert.equal(getRunnableModule('endpoints').id, 'endpoints');
  assert.throws(() => getRunnableModule('portrait'), /MODULE_NOT_IMPLEMENTED:portrait/);
});

test('validates endpoint results against the shared envelope', () => {
  const facts = { endpoints: [{ method: 'GET', path: '/health' }] };
  const result = {
    moduleId: 'endpoints',
    version: '#1',
    status: 'ready',
    factsHash: factsHash(facts),
    facts,
    summary: '一个健康检查接口。',
    findings: [],
    evidence: [{ path: 'server/app.js', line: 1, label: '路由' }],
  };
  assert.equal(validateModuleResult('endpoints', result).moduleId, 'endpoints');
  assert.throws(() => validateModuleResult('endpoints', { ...result, factsHash: 'sha256:bad' }), /FACTS_HASH_MISMATCH/);
  assert.throws(() => validateModuleResult('endpoints', { ...result, moduleId: 'wiki' }), /MODULE_ID_MISMATCH/);
});
