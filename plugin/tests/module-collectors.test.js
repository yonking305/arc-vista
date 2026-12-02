import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { collectModuleInput } from '../lib/module-collectors.js';

test('collects endpoints from the project scanner and hashes the facts', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-collector-'));
  try {
    await mkdir(path.join(root, 'server', 'src', 'main', 'java', 'com', 'acme'), { recursive: true });
    await writeFile(path.join(root, 'package.json'), '{"name":"collector-test"}\n');
    await writeFile(path.join(root, 'server', 'src', 'main', 'java', 'com', 'acme', 'HealthController.java'), [
      'package com.acme;',
      'import org.springframework.web.bind.annotation.*;',
      '@RestController',
      'public class HealthController {',
      '  @GetMapping("/health")',
      '  public String health() { return "ok"; }',
      '}',
    ].join('\n'));
    const input = await collectModuleInput({
      module: { id: 'endpoints' },
      project: { id: 'collector-test', name: 'Collector', path: root },
      version: '#1',
      runId: 'run-test',
    });
    assert.equal(input.moduleId, 'endpoints');
    assert.equal(input.version, '#1');
    assert.equal(input.projectRoot, root);
    assert.ok(input.collected.data.endpoints.length >= 1);
    assert.match(input.collected.factsHash, /^sha256:/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
