import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { analyzeProject } from '../lib/analyzer.js';
import { scanProject } from '../lib/scanner.js';

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-modules-'));
  const write = async (rel, content) => {
    const file = path.join(root, rel);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  };
  await write('README.md', '# Acme\n\nA small commerce project used by ArcVista tests.\n');
  await write('package.json', JSON.stringify({ name: 'acme', dependencies: { react: '^19.0.0', express: '^4.0.0' } }, null, 2));
  await write('server/pom.xml', '<project><artifactId>acme-api</artifactId></project>');
  await write('server/src/main/java/com/acme/order/OrderController.java', [
    'package com.acme.order;',
    'import org.springframework.web.bind.annotation.*;',
    '@RestController',
    '@RequestMapping("/api/orders")',
    'public class OrderController {',
    '  @GetMapping("/{id}")',
    '  public String get() { return "ok"; }',
    '}',
  ].join('\n'));
  await write('docs/comet/changes/order/brief.md', '# Outcome\n\nShip order checkout for guest buyers.\n');
  await write('docs/comet/changes/order/specs/order/spec.md', '# Order\n\n## Requirements\n\n### Requirement: Checkout\n\nCheckout SHALL work for guests.\n');
  await write('docs/comet/changes/order/comet-state.yaml', [
    'schema: comet.native.v4',
    'name: order',
    'phase: build',
    'status: active',
  ].join('\n'));
  return root;
}

test('disabling modules omits their payloads while keeping requirements', async () => {
  const root = await fixture();
  try {
    const scan = await scanProject(root, { enabledModules: ['overview'] });
    assert.deepEqual(scan.endpoints, []);
    assert.equal(scan.conventions, null);
    assert.equal(scan.codeGraph, null);
    assert.equal(scan.workflow, null);
    assert.equal(scan.comet.detected, false);
    assert.ok(Array.isArray(scan.requirements));
    assert.equal(scan.requirements.length, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('the default scan keeps all modules available', async () => {
  const root = await fixture();
  try {
    const scan = await scanProject(root);
    assert.ok(scan.endpoints.length > 0);
    assert.ok(scan.conventions);
    assert.ok(scan.workflow);
    assert.equal(scan.comet.detected, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('analyzeProject records the enabled modules in the snapshot config', async () => {
  const root = await fixture();
  try {
    const result = await analyzeProject({
      project: { id: 'acme', name: 'acme', path: root },
      registry: null,
      llm: null,
      useModel: false,
      commit: false,
      architecture: false,
      enabledModules: ['overview'],
    });
    const snapshot = JSON.parse(await readFile(path.join(root, '.arcvista', 'snapshots', 'v001.json'), 'utf8'));
    assert.deepEqual(snapshot.payload.config.enabledModules, ['overview']);
    assert.deepEqual(snapshot.payload.endpoints, []);
    assert.equal(snapshot.payload.wiki, null);
    assert.equal(snapshot.payload.architecture, null);
    assert.equal(result.architecture, null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
