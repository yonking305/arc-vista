/**
 * Graph engine registry and dispatch for the code-graph tab.
 */
import path from 'node:path';
import { gitnexusVersion, indexProject, loadCodeGraph, resolveGitNexus } from './codegraph.js';
import { buildGraphify, loadGraphify, resolveGraphify } from './graphify.js';
import { buildCodeGraphEngine, readCodeGraphDb, resolveCodeGraphCli } from './codegraph-engine.js';

export const GRAPH_ENGINES = [
  { id: 'graphify', label: 'Graphify', description: '内置 AST 代码图谱：导入、调用与社区聚类。' },
  { id: 'codegraph', label: 'CodeGraph', description: 'codegraph 索引（.codegraph/），符号与调用关系。' },
  { id: 'gitnexus', label: 'GitNexus', description: 'GitNexus CLI 索引（.gitnexus/），跨语言调用/导入。' },
];

export function normalizeGraphEngine(value) {
  return GRAPH_ENGINES.some((engine) => engine.id === value) ? value : 'graphify';
}

export function graphEngineLabel(value) {
  return GRAPH_ENGINES.find((engine) => engine.id === normalizeGraphEngine(value))?.label || 'Graphify';
}

export function engineArtifact(engine, root) {
  if (engine === 'codegraph') return path.join(root, '.codegraph');
  if (engine === 'gitnexus') return path.join(root, '.gitnexus');
  return path.join(root, '.arcvista', 'codegraph', 'graphify.json');
}

export async function prepareGraphEngine(engine, root) {
  if (engine === 'graphify') {
    const runtime = await resolveGraphify();
    return { engine, label: 'Graphify', version: runtime.version, source: runtime.source, artifact: engineArtifact(engine, root) };
  }
  if (engine === 'codegraph') {
    const runtime = await resolveCodeGraphCli();
    return { engine, label: 'CodeGraph', version: null, source: runtime.source, artifact: engineArtifact(engine, root) };
  }
  const runtime = await resolveGitNexus(root);
  const version = runtime.version || await gitnexusVersion(runtime);
  return { engine, label: 'GitNexus', version, source: runtime.source, artifact: engineArtifact(engine, root), runtime };
}

export async function buildGraph(engine, root, { units = [], version = null, flags = [], name = 'project', runtime = null } = {}) {
  if (engine === 'graphify') {
    const result = await buildGraphify(root, { units, version });
    return { ...result, runtime: result.runtime };
  }
  if (engine === 'codegraph') {
    return buildCodeGraphEngine(root, { units, version });
  }
  const used = runtime || await resolveGitNexus(root);
  const result = await indexProject(root, name, { runtime: used, flags });
  return { ...result, runtime: { version: result.version || null, source: used.source } };
}

export async function loadGraph(engine, root, units) {
  if (engine === 'graphify') return loadGraphify(root, units);
  if (engine === 'codegraph') return readCodeGraphDb(root, units);
  return loadCodeGraph(root, units);
}
