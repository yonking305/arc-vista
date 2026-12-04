/**
 * Graphify engine: AST extraction into graphify-out/graph.json.
 *
 * The CLI writes the persistent project artifacts into <project>/graphify-out
 * (graph.html, GRAPH_REPORT.md, graph.json, cache/). ArcVista keeps that output
 * and also copies the normalized graph into .arcvista/codegraph/graphify.json.
 */
import { execFile } from 'node:child_process';
import { access, readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);

function pluginRoot() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
}

function dataDir() {
  return process.env.ARCVISTA_DATA || path.join(os.homedir(), '.dsh', 'arcvista');
}

function installedPackageRoot() {
  const base = path.join(dataDir(), 'packages', 'graphify');
  let versions = [];
  try { versions = readdirSync(base, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort().reverse(); } catch { return null; }
  for (const version of versions) {
    const candidate = path.join(base, version, 'runtime', 'node_modules', '@dreamtree-org', 'graphify');
    if (existsSync(path.join(candidate, 'bin', 'graphify.js'))) return candidate;
  }
  return null;
}

function packageRoot() {
  return installedPackageRoot() || path.join(pluginRoot(), 'subplugins', 'graphify', 'runtime', 'node_modules', '@dreamtree-org', 'graphify');
}

async function exists(file) {
  try { await access(file); return true; } catch { return false; }
}

async function runCli(runtime, args, { cwd, timeoutMs = 20 * 60_000, maxBuffer = 16 * 1024 * 1024 } = {}) {
  const command = runtime.node || runtime.file;
  const argv = runtime.node ? [runtime.file, ...args] : [...args];
  const dirs = [runtime.node ? path.dirname(runtime.node) : null, '/usr/local/bin', '/opt/homebrew/bin', '/usr/bin', '/bin', process.env.PATH].filter(Boolean);
  const env = { ...process.env, ...(runtime.env || {}) };
  env.PATH = [...new Set(dirs.flatMap((entry) => String(entry).split(path.delimiter)).filter(Boolean))].join(path.delimiter);
  try {
    const result = await exec(command, argv, { cwd, timeout: timeoutMs, maxBuffer, env });
    return { stdout: result.stdout || '', stderr: result.stderr || '' };
  } catch (error) {
    const failure = new Error(String(error?.message || error));
    failure.stdout = String(error?.stdout || '');
    failure.stderr = String(error?.stderr || '');
    throw failure;
  }
}

export async function resolveGraphify() {
  const root = packageRoot();
  const cli = path.join(root, 'bin', 'graphify.js');
  if (await exists(cli)) {
    let version = null;
    try { version = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')).version || null; } catch { version = null; }
    return {
      file: cli,
      bin: cli,
      node: process.execPath,
      electron: true,
      source: root.startsWith(path.join(dataDir(), 'packages')) ? 'installed' : 'bundled',
      version,
      env: { ELECTRON_RUN_AS_NODE: '1' },
    };
  }
  const error = new Error('未找到 Graphify CLI：内置运行时缺失，也没有检测到系统安装。请重装 ArcVista，或设置 GRAPHIFY_BIN。');
  error.code = 'graphify_missing';
  throw error;
}

function unitForFile(units, file) {
  const normalized = String(file || '').replace(/\\/g, '/');
  return units
    .filter((unit) => unit.path && (normalized === unit.path || normalized.startsWith(`${unit.path}/`)))
    .sort((a, b) => b.path.length - a.path.length)[0] || units.find((unit) => !unit.path) || null;
}

function normalizeGraphify(graph) {
  const fileOf = new Map();
  for (const node of graph?.nodes || []) {
    const file = node?.attributes?.sourceFile;
    if (node?.key && file) fileOf.set(node.key, file);
  }
  const files = new Map();
  for (const edge of graph?.edges || []) {
    const relation = edge?.attributes?.relation;
    const kind = relation === 'imports_from' ? 'imports' : relation === 'calls' ? 'calls' : null;
    if (!kind) continue;
    const from = fileOf.get(edge.source);
    const to = fileOf.get(edge.target);
    if (!from || !to || from === to) continue;
    const key = `${from}|${to}|${kind}`;
    const current = files.get(key) || { from, to, kind, count: 0 };
    current.count += 1;
    files.set(key, current);
  }
  return {
    engine: 'graphify',
    generatedAt: new Date().toISOString(),
    stats: { nodes: (graph?.nodes || []).length, edges: (graph?.edges || []).length },
    files: [...files.values()],
  };
}

export async function buildGraphify(root, { units = [], version = null } = {}) {
  const runtime = await resolveGraphify();
  if (process.env.GRAPHIFY_BIN) runtime.file = process.env.GRAPHIFY_BIN;
  const outputDir = path.join(root, 'graphify-out');
  const started = Date.now();
  const result = await runCli(runtime, [root, '--no-install', '--no-hooks'], {
    cwd: root,
    timeoutMs: 20 * 60_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  const graphFile = path.join(outputDir, 'graph.json');
  const raw = JSON.parse(await readFile(graphFile, 'utf8'));
  const normalized = normalizeGraphify(raw);
  normalized.version = version;
  const dir = path.join(root, '.arcvista', 'codegraph');
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'graphify.json'), `${JSON.stringify({ ...normalized, runtime: { version: runtime.version, source: runtime.source } }, null, 2)}\n`, 'utf8');
  return {
    graph: aggregateGraphify(normalized, units),
    output: `${result.stdout || ''}${result.stderr || ''}`.trim().split('\n').slice(-8).join('\n'),
    durationMs: Date.now() - started,
    runtime: { version: runtime.version, source: runtime.source },
    normalized,
    outputDir,
    artifacts: {
      graph: path.join(outputDir, 'graph.json'),
      html: path.join(outputDir, 'graph.html'),
      report: path.join(outputDir, 'GRAPH_REPORT.md'),
      cache: path.join(outputDir, 'cache'),
    },
  };
}

export function aggregateGraphify(normalized, units) {
  const edges = new Map();
  let calls = 0;
  let imports = 0;
  for (const row of normalized?.files || []) {
    const from = unitForFile(units, row.from);
    const to = unitForFile(units, row.to);
    if (!from || !to || from.id === to.id || from.type !== to.type) continue;
    const key = `${from.id}->${to.id}`;
    const current = edges.get(key) || { from: from.id, to: to.id, kind: row.kind, weight: 0, calls: 0, imports: 0 };
    current.weight += Number(row.count || 0);
    if (row.kind === 'calls') { current.calls += Number(row.count || 0); calls += Number(row.count || 0); }
    else { current.imports += Number(row.count || 0); imports += Number(row.count || 0); }
    edges.set(key, current);
  }
  return {
    engine: 'graphify',
    name: 'Graphify',
    indexedAt: normalized?.generatedAt || null,
    stats: normalized?.stats || null,
    calls,
    imports,
    edges: [...edges.values()].sort((a, b) => b.weight - a.weight),
  };
}

export async function loadGraphify(root, units) {
  try {
    const raw = JSON.parse(await readFile(path.join(root, '.arcvista', 'codegraph', 'graphify.json'), 'utf8'));
    return aggregateGraphify(raw, units);
  } catch {
    return null;
  }
}
