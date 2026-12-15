import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, access } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { aggregateGraphify, buildGraphify, resolveGraphify } from '../lib/graphify.js';

const UNITS = [
  { id: 'u-a', type: 'frontend', name: 'A', path: 'a' },
  { id: 'u-b', type: 'frontend', name: 'B', path: 'b' },
];

test('aggregates Graphify file edges into units', () => {
  const graph = aggregateGraphify({
    generatedAt: '2026-01-01T00:00:00.000Z',
    stats: { nodes: 4, edges: 3 },
    files: [
      { from: 'a/index.js', to: 'b/index.js', kind: 'imports', count: 2 },
      { from: 'a/index.js', to: 'b/index.js', kind: 'calls', count: 3 },
      { from: 'a/index.js', to: 'b/other.js', kind: 'calls', count: 1 },
    ],
  }, UNITS);
  assert.equal(graph.engine, 'graphify');
  assert.equal(graph.edges.length, 1);
  assert.equal(graph.edges[0].weight, 6);
  assert.equal(graph.calls, 4);
  assert.equal(graph.imports, 2);
});

test('builds a Graphify index in a temp project and keeps graphify-out', async (t) => {
  // Graphify is an optional sub-plugin; skip instead of failing the suite on a
  // machine where it is not installed.
  try {
    await resolveGraphify();
  } catch (error) {
    if (error?.code === 'graphify_missing') {
      t.skip('Graphify sub-plugin is not installed');
      return;
    }
    throw error;
  }
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-graphify-'));
  try {
    await mkdir(path.join(root, 'a'));
    await mkdir(path.join(root, 'b'));
    await writeFile(path.join(root, 'a', 'index.js'), "import { b } from '../b/index.js';\nexport const a = () => b() + 1;\n");
    await writeFile(path.join(root, 'b', 'index.js'), 'export const b = () => 2;\n');
    const result = await buildGraphify(root, { units: UNITS, version: '#1' });
    assert.equal(result.graph.engine, 'graphify');
    assert.ok(result.graph.edges.length >= 1);
    assert.equal(result.graph.edges[0].from, 'u-a');
    assert.equal(result.graph.edges[0].to, 'u-b');
    assert.ok(result.graph.imports >= 1);
    await access(path.join(root, '.arcvista', 'codegraph', 'graphify.json'));
    await access(path.join(root, 'graphify-out', 'graph.json'));
    await access(path.join(root, 'graphify-out', 'graph.html'));
    await access(path.join(root, 'graphify-out', 'GRAPH_REPORT.md'));
    await access(path.join(root, 'graphify-out', 'cache'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
