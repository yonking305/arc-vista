/**
 * CodeGraph engine: uses the codegraph CLI (.codegraph/codegraph.db).
 */
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { access } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runGitNexus } from './gitnexus.js';

async function executable(file) {
  try { await access(file, constants.X_OK); return true; } catch { return false; }
}

export async function resolveCodeGraphCli() {
  const home = os.homedir();
  const candidates = [
    process.env.CODEGRAPH_BIN,
    ...String(process.env.PATH || '').split(path.delimiter).map((dir) => dir && path.join(dir, 'codegraph')),
    path.join(home, '.omo', 'codegraph', 'bin', 'codegraph'),
    path.join(home, '.hermes', 'node', 'bin', 'codegraph'),
    '/usr/local/bin/codegraph',
    '/opt/homebrew/bin/codegraph',
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (!await executable(candidate)) continue;
    let nodeScript = false;
    try {
      const handle = await open(candidate, 'r');
      try {
        const buffer = Buffer.alloc(240);
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
        nodeScript = /^#![^\n]*\bnode\b/.test(buffer.subarray(0, bytesRead).toString('utf8'));
      } finally { await handle.close(); }
    } catch { /* treat as binary */ }
    let node = null;
    let electron = false;
    if (nodeScript) {
      const sibling = path.join(path.dirname(candidate), 'node');
      if (await executable(sibling)) {
        node = sibling;
      } else {
        node = process.execPath;
        electron = true;
      }
    }
    return {
      file: candidate,
      bin: candidate,
      node,
      electron,
      source: candidate === process.env.CODEGRAPH_BIN ? 'env' : 'path',
      env: electron ? { ELECTRON_RUN_AS_NODE: '1' } : {},
    };
  }
  const error = new Error('未找到 CodeGraph CLI。请安装 CodeGraph（npm i -g @colbymchenry/codegraph），或先运行一次 codegraph init。');
  error.code = 'codegraph_missing';
  throw error;
}

function unitForFile(units, file) {
  const normalized = String(file || '').replace(/\\/g, '/');
  return units
    .filter((unit) => unit.path && (normalized === unit.path || normalized.startsWith(`${unit.path}/`)))
    .sort((a, b) => b.path.length - a.path.length)[0] || units.find((unit) => !unit.path) || null;
}

function aggregateRows(rows, units) {
  const edges = new Map();
  let calls = 0;
  let imports = 0;
  for (const row of rows) {
    const from = unitForFile(units, row.from_file);
    const to = unitForFile(units, row.to_file);
    if (!from || !to || from.id === to.id || from.type !== to.type) continue;
    const key = `${from.id}->${to.id}`;
    const current = edges.get(key) || { from: from.id, to: to.id, kind: row.kind, weight: 0, calls: 0, imports: 0 };
    current.weight += Number(row.count || 0);
    if (row.kind === 'calls') { current.calls += Number(row.count || 0); calls += Number(row.count || 0); }
    else { current.imports += Number(row.count || 0); imports += Number(row.count || 0); }
    edges.set(key, current);
  }
  return { calls, imports, edges: [...edges.values()].sort((a, b) => b.weight - a.weight) };
}

export async function readCodeGraphDb(root, units, { indexedAt = null } = {}) {
  const dbPath = path.join(root, '.codegraph', 'codegraph.db');
  if (!await access(dbPath).then(() => true).catch(() => false)) return null;
  let DatabaseSync;
  try { ({ DatabaseSync } = await import('node:sqlite')); } catch { return null; }
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const rows = db.prepare(`
      SELECT e.kind AS kind, sn.file_path AS from_file, tn.file_path AS to_file, COUNT(*) AS count
      FROM edges e
      JOIN nodes sn ON sn.id = e.source
      JOIN nodes tn ON tn.id = e.target
      WHERE e.kind IN ('calls', 'imports') AND sn.file_path <> tn.file_path
      GROUP BY e.kind, sn.file_path, tn.file_path
    `).all();
    const counts = db.prepare('SELECT (SELECT COUNT(*) FROM nodes) AS nodes, (SELECT COUNT(*) FROM edges) AS edges').get();
    const aggregated = aggregateRows(rows, units);
    return {
      engine: 'codegraph',
      name: 'CodeGraph',
      indexedAt,
      stats: { nodes: counts?.nodes || null, edges: counts?.edges || null },
      calls: aggregated.calls,
      imports: aggregated.imports,
      edges: aggregated.edges,
    };
  } finally {
    db.close();
  }
}

export async function buildCodeGraphEngine(root, { units = [], version = null } = {}) {
  const runtime = await resolveCodeGraphCli();
  const dbPath = path.join(root, '.codegraph', 'codegraph.db');
  const hasDb = await access(dbPath).then(() => true).catch(() => false);
  const started = Date.now();
  const result = await runGitNexus(runtime, [hasDb ? 'index' : 'init', root], {
    cwd: root,
    timeoutMs: 20 * 60_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  const graph = await readCodeGraphDb(root, units, { indexedAt: new Date().toISOString() });
  if (!graph) throw new Error('CodeGraph 索引已生成，但读取 .codegraph/codegraph.db 失败。');
  graph.version = version;
  return {
    graph,
    output: `${result.stdout || ''}${result.stderr || ''}`.trim().split('\n').slice(-8).join('\n'),
    durationMs: Date.now() - started,
    runtime: { version: null, source: runtime.source },
  };
}
