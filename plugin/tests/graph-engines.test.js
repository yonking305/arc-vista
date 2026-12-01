import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, access } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { aggregateGraphify, buildGraphify } from '../lib/graphify.js';
import { readCodeGraphDb } from '../lib/codegraph-engine.js';
import { normalizeGraphEngine } from '../lib/graph-engines.js';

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

test('builds a Graphify index in a temp project and cleans its output', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-graphify-'));
  try {
    await mkdir(path.join(root, 'a'));
    await mkdir(path.join(root, 'b'));
    await writeFile(path.join(root, 'a', 'index.js'), "import { b } from '../b/index.js';\nexport const a = () => b() + 1;\n");
    await writeFile(path.join(root, 'b', 'index.js'), 'export const b = () => 2;\n');
    const result = await buildGraphify(root, { units: UNITS, version: '#1' });
    assert.equal(result.graph.engine, 'graphify');
    assert.ok(result.graph.edges.length >= 1);
    const edge = result.graph.edges[0];
    assert.equal(edge.from, 'u-a');
    assert.equal(edge.to, 'u-b');
    assert.ok(result.graph.imports >= 1);
    await access(path.join(root, '.arcvista', 'codegraph', 'graphify.json'));
    await assert.rejects(access(path.join(root, 'graphify-out')));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('reads CodeGraph edges from .codegraph/codegraph.db', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-codegraph-db-'));
  try {
    await mkdir(path.join(root, '.codegraph'));
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(path.join(root, '.codegraph', 'codegraph.db'));
    db.exec('CREATE TABLE nodes (id TEXT PRIMARY KEY, file_path TEXT); CREATE TABLE edges (source TEXT, target TEXT, kind TEXT);');
    const insertNode = db.prepare('INSERT INTO nodes (id, file_path) VALUES (?, ?)');
    insertNode.run('file:a/index.js', 'a/index.js');
    insertNode.run('file:b/index.js', 'b/index.js');
    insertNode.run('fn:a', 'a/index.js');
    insertNode.run('fn:b', 'b/index.js');
    const insertEdge = db.prepare('INSERT INTO edges (source, target, kind) VALUES (?, ?, ?)');
    insertEdge.run('file:a/index.js', 'file:b/index.js', 'imports');
    insertEdge.run('fn:a', 'fn:b', 'calls');
    db.close();

    const graph = await readCodeGraphDb(root, UNITS);
    assert.equal(graph.engine, 'codegraph');
    assert.equal(graph.imports, 1);
    assert.equal(graph.calls, 1);
    assert.equal(graph.edges.length, 1);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('normalizes unknown engines to Graphify', () => {
  assert.equal(normalizeGraphEngine('gitnexus'), 'gitnexus');
  assert.equal(normalizeGraphEngine('codegraph'), 'codegraph');
  assert.equal(normalizeGraphEngine('nope'), 'graphify');
  assert.equal(normalizeGraphEngine(null), 'graphify');
});
