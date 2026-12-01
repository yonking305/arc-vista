import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { gitnexusVersion, resolveGitNexus, runGitNexus } from './gitnexus.js';

function parseTable(stdout) {
  const payload = JSON.parse(stdout);
  const markdown = payload.markdown || '';
  const lines = markdown.split('\n').map((line) => line.trim()).filter(Boolean);
  if (lines.length < 3) return [];
  const split = (line) => line.replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());
  const header = split(lines[0]);
  return lines.slice(2).map((line) => {
    const cells = split(line);
    return Object.fromEntries(header.map((name, index) => [name, cells[index] ?? '']));
  });
}

async function findRepo(root) {
  const meta = JSON.parse(await readFile(path.join(root, '.gitnexus', 'meta.json'), 'utf8'));
  const registry = JSON.parse(await readFile(path.join(os.homedir(), '.gitnexus', 'registry.json'), 'utf8'));
  const entries = Array.isArray(registry) ? registry : (registry.repos || registry.items || []);
  const realRoot = await realpath(root);
  const entry = entries.find((item) => item.path && path.resolve(item.path) === realRoot)
    || entries.find((item) => item.name && item.name === path.basename(root));
  return { meta, name: entry?.name || path.basename(root) };
}

async function query(root, repo, cypher) {
  const runtime = await resolveGitNexus(root);
  const { stdout } = await runGitNexus(runtime, ['cypher', '-r', repo, cypher], {
    cwd: root,
    timeoutMs: 30_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  return parseTable(stdout);
}

function unitForFile(units, file) {
  const normalized = String(file || '').replace(/\\/g, '/');
  return units
    .filter((unit) => unit.path && (normalized === unit.path || normalized.startsWith(`${unit.path}/`)))
    .sort((a, b) => b.path.length - a.path.length)[0] || null;
}

export async function loadCodeGraph(root, units) {
  try {
    const { meta, name } = await findRepo(root);
    const calls = await query(root, name, "MATCH (a)-[r:CodeRelation {type:'CALLS'}]->(b) WHERE a.filePath IS NOT NULL AND b.filePath IS NOT NULL AND a.filePath <> b.filePath RETURN a.filePath AS fromFile, b.filePath AS toFile, count(*) AS count ORDER BY count DESC LIMIT 200");
    const imports = await query(root, name, "MATCH (a)-[r:CodeRelation {type:'IMPORTS'}]->(b) WHERE a.filePath IS NOT NULL AND b.filePath IS NOT NULL AND a.filePath <> b.filePath RETURN a.filePath AS fromFile, b.filePath AS toFile, count(*) AS count ORDER BY count DESC LIMIT 200");
    const edges = new Map();
    const add = (rows, kind) => {
      for (const row of rows) {
        const from = unitForFile(units, row.fromFile);
        const to = unitForFile(units, row.toFile);
        if (!from || !to || from.id === to.id) continue;
        if (from.type !== to.type) continue;
        const key = `${from.id}->${to.id}`;
        const current = edges.get(key) || { from: from.id, to: to.id, kind, weight: 0, calls: 0, imports: 0 };
        current.weight += Number(row.count || 0);
        if (kind === 'calls') current.calls += Number(row.count || 0);
        else current.imports += Number(row.count || 0);
        edges.set(key, current);
      }
    };
    add(calls, 'calls');
    add(imports, 'imports');
    return {
      name,
      indexedAt: meta.indexedAt || null,
      stats: meta.stats || null,
      edges: [...edges.values()].sort((a, b) => b.weight - a.weight),
      calls: calls.length,
      imports: imports.length,
    };
  } catch (error) {
    if (process.env.ARCVISTA_DEBUG_CODEGRAPH) console.error('codegraph:', error);
    return null;
  }
}

export async function indexProject(root, name, options = {}) {
  const alias = `arcvista-${String(name || 'project').replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  const runtime = options.runtime || await resolveGitNexus(root);
  const version = await gitnexusVersion(runtime);
  const flags = Array.isArray(options.flags) ? options.flags.filter((flag) => typeof flag === 'string') : [];
  const started = Date.now();
  const { stdout, stderr } = await runGitNexus(runtime, ['analyze', root, '--index-only', '--skip-git', '--name', alias, ...flags], {
    cwd: root,
    timeoutMs: options.timeoutMs || 20 * 60_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  const meta = JSON.parse(await readFile(path.join(root, '.gitnexus', 'meta.json'), 'utf8'));
  return {
    ok: true,
    alias,
    version,
    runtime: { source: runtime.source, version },
    durationMs: Date.now() - started,
    meta,
    output: `${stdout || ''}${stderr || ''}`.trim().split('\n').slice(-12).join('\n'),
  };
}

export { gitnexusVersion, resolveGitNexus, runGitNexus };

function normalizePath(value) {
  return String(value || '')
    .replace(/\{[^}]+\}/g, ':param')
    .replace(/:[A-Za-z0-9_]+/g, ':param')
    .replace(/\/+$/, '') || '/';
}

function unitName(units, file) {
  const unit = unitForFile(units, file);
  return unit ? { name: unit.name, type: unit.type } : null;
}

export async function interfaceImpact(root, units, { path: targetPath, method = 'GET' } = {}) {
  const { name, meta } = await findRepo(root);
  const routes = await query(root, name, "MATCH (r:Route) RETURN r.name AS route LIMIT 500");
  const normalized = normalizePath(targetPath);
  const match = routes.find((row) => normalizePath(row.route) === normalized);
  if (!match) {
    return { available: false, reason: 'route_not_indexed', targetPath, normalized, routes: routes.length };
  }
  const route = String(match.route).replace(/'/g, "\\'");
  const consumers = await query(root, name, `MATCH (a)-[r:CodeRelation {type:'FETCHES'}]->(b:Route {name:'${route}'}) RETURN a.filePath AS file LIMIT 100`);
  const handlers = await query(root, name, `MATCH (a)-[r:CodeRelation {type:'HANDLES_ROUTE'}]->(b:Route {name:'${route}'}) RETURN a.filePath AS file LIMIT 100`);
  const downstream = [];
  const methods = new Map();
  for (const handler of handlers.slice(0, 8)) {
    const file = String(handler.file).replace(/'/g, "\\'");
    const rows = await query(root, name, `MATCH (a:Function)-[r:CodeRelation {type:'CALLS'}]->(b:Function) WHERE a.filePath = '${file}' RETURN a.name AS caller, a.filePath AS fromFile, b.name AS callee, b.filePath AS toFile, count(*) AS count ORDER BY count DESC LIMIT 50`);
    for (const row of rows) {
      const unit = unitName(units, row.toFile);
      if (unit && row.toFile !== row.fromFile) {
        const current = downstream.find((item) => item.unit === unit.name);
        if (current) current.calls += Number(row.count || 0);
        else downstream.push({ unit: unit.name, type: unit.type, file: row.toFile, calls: Number(row.count || 0) });
      }
      const key = `${row.fromFile}|${row.caller}|${row.toFile}|${row.callee}`;
      const method = methods.get(key) || {
        caller: row.caller,
        callee: row.callee,
        fromFile: row.fromFile,
        toFile: row.toFile,
        fromUnit: unitName(units, row.fromFile),
        toUnit: unit,
        calls: 0,
      };
      method.calls += Number(row.count || 0);
      methods.set(key, method);
    }
  }
  return {
    available: true,
    method,
    targetPath,
    route: match.route,
    normalized,
    consumers: consumers.map((row) => ({ file: row.file, unit: unitName(units, row.file) })).filter((row) => row.unit),
    handlers: handlers.map((row) => ({ file: row.file, unit: unitName(units, row.file) })).filter((row) => row.unit),
    downstream: downstream.sort((a, b) => b.calls - a.calls),
    methods: [...methods.values()].sort((a, b) => b.calls - a.calls).slice(0, 40),
    indexedAt: meta.indexedAt || null,
  };
}
