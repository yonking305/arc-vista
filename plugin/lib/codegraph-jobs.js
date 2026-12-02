/**
 * Background Graphify code-graph jobs: build the AST graph, re-analyze the
 * project so the graph lands in a snapshot, then record stages and the model's
 * reading of the result.
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { analyzeProject } from './analyzer.js';
import { readSnapshots } from './artifacts.js';
import { buildGraphify, resolveGraphify } from './graphify.js';

const jobs = new Map();
const ARTIFACT_DIR = path.join('.arcvista', 'codegraph');
const now = () => new Date().toISOString();

function elapsedOf(job) {
  if (!job.startedAt) return 0;
  if (job.finishedAt) return job.durationMs || 0;
  return Math.max(0, Date.now() - new Date(job.startedAt).getTime());
}

export function jobView(job) {
  if (!job) return null;
  return {
    id: job.id,
    projectId: job.projectId,
    engine: 'graphify',
    engineLabel: 'Graphify',
    status: job.status,
    progress: job.progress,
    stage: job.stage,
    stageLabel: job.stageLabel,
    stages: job.stages.map((stage) => ({ ...stage, durationMs: stage.status === 'running' ? Math.max(0, Date.now() - new Date(stage.startedAt).getTime()) : stage.durationMs })),
    runtime: job.runtime,
    version: job.version,
    insight: job.insight,
    output: job.output,
    error: job.error,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    durationMs: job.durationMs,
    elapsedMs: elapsedOf(job),
    model: job.model || null,
  };
}

async function persistJob(job) {
  try {
    const dir = path.join(job.projectPath, ARTIFACT_DIR);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'job.json'), `${JSON.stringify(jobView(job), null, 2)}\n`, 'utf8');
  } catch { /* best effort */ }
}

async function readJson(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; }
}

export async function readCodeGraphArtifact(project) {
  if (!project?.path) return null;
  return readJson(path.join(project.path, ARTIFACT_DIR, 'insight.json'));
}

/**
 * Report the real Graphify artifact on disk. The UI must not show an index
 * artifact before Graphify has written this file.
 */
export async function readCodeGraphFile(project) {
  const file = project?.path ? path.join(project.path, ARTIFACT_DIR, 'graphify.json') : null;
  if (!file) return { exists: false, path: null, size: null, updatedAt: null };
  try {
    const info = await stat(file);
    if (!info.isFile()) return { exists: false, path: file, size: null, updatedAt: null };
    return { exists: true, path: file, size: info.size, updatedAt: info.mtime.toISOString() };
  } catch {
    return { exists: false, path: file, size: null, updatedAt: null };
  }
}

async function readPersistedJob(project) {
  if (!project?.path) return null;
  const data = await readJson(path.join(project.path, ARTIFACT_DIR, 'job.json'));
  if (!data) return null;
  if (data.status === 'running' || data.status === 'queued') {
    return { ...data, status: 'interrupted', stageLabel: '任务中断', error: data.error || '插件宿主重启导致任务中断，请重新构建。', finishedAt: data.updatedAt || data.startedAt || now() };
  }
  return data;
}

export async function getCodeGraphState(project) {
  const job = jobView(jobs.get(project.id)) || await readPersistedJob(project);
  const artifact = await readCodeGraphArtifact(project);
  const graphFile = await readCodeGraphFile(project);
  return { job, artifact, graphFile };
}

async function beginStage(job, key, label, progress, detail = null) {
  job.stage = key;
  job.stageLabel = label;
  job.progress = Math.max(job.progress, progress);
  job.stages.push({ key, label, detail, status: 'running', startedAt: now(), finishedAt: null, durationMs: null });
  await persistJob(job);
}

async function endStage(job, status = 'ok', error = null) {
  const stage = job.stages[job.stages.length - 1];
  if (!stage) return;
  stage.status = status;
  stage.finishedAt = now();
  stage.durationMs = Math.max(0, new Date(stage.finishedAt).getTime() - new Date(stage.startedAt).getTime());
  if (error) stage.error = String(error).slice(0, 800);
  await persistJob(job);
}

function tail(value, limit = 2400) {
  const text = String(value || '');
  return text.length > limit ? text.slice(-limit) : text;
}

async function saveArtifact(job, { result, graph }) {
  try {
    const dir = path.join(job.projectPath, ARTIFACT_DIR);
    await mkdir(dir, { recursive: true });
    const summary = {
      engine: 'graphify',
      engineLabel: 'Graphify',
      version: job.version,
      completedAt: job.finishedAt,
      durationMs: job.durationMs,
      runtime: job.runtime,
      stages: job.stages,
      insight: job.insight,
      graph: graph ? { calls: graph.calls || 0, imports: graph.imports || 0, edges: (graph.edges || []).length, stats: graph.stats || result?.graph?.stats || null } : null,
      output: tail(result?.output, 1200),
    };
    await writeFile(path.join(dir, 'insight.json'), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  } catch { /* best effort */ }
}

async function failJob(job, error) {
  job.status = 'failed';
  job.error = tail(String(error?.message || error), 2000);
  if (job.stages.length) await endStage(job, 'failed', job.error);
  job.durationMs = job.startedAt ? Math.max(0, Date.now() - new Date(job.startedAt).getTime()) : 0;
  job.finishedAt = now();
  await persistJob(job);
}

export function startCodeGraphJob({ project, llm = null, modelSelection = null, maxTokens = null, modelTimeoutMs = null, deps = {} }) {
  const existing = jobs.get(project.id);
  if (existing && (existing.status === 'queued' || existing.status === 'running')) {
    return { started: false, job: jobView(existing) };
  }
  const job = {
    id: `cg-${Date.now().toString(36)}`,
    projectId: project.id,
    projectPath: project.path,
    status: 'queued',
    progress: 0,
    stage: 'queued',
    stageLabel: '等待开始',
    stages: [],
    runtime: null,
    version: null,
    insight: null,
    output: null,
    error: null,
    startedAt: null,
    finishedAt: null,
    durationMs: null,
    model: null,
  };
  jobs.set(project.id, job);
  const resolve = deps.resolveGraphify || resolveGraphify;
  const runBuild = deps.buildGraphify || buildGraphify;
  const runAnalysis = deps.analyzeProject || analyzeProject;
  const options = { modelSelection, maxTokens, modelTimeoutMs };

  const execute = async () => {
    job.status = 'running';
    job.startedAt = now();
    await persistJob(job);

    await beginStage(job, 'prepare', '检查快照', 4);
    const snapshots = await readSnapshots(project.path);
    if (!snapshots.length) throw new Error('还没有快照。先完成一次分析，再构建代码图谱。');
    const snapshot = snapshots[0];
    job.version = snapshot.version;
    await endStage(job);

    await beginStage(job, 'engine', '准备 Graphify', 10);
    const runtime = await resolve(project.path);
    job.runtime = { source: runtime.source, version: runtime.version, artifact: path.join(project.path, ARTIFACT_DIR, 'graphify.json') };
    job.stages[job.stages.length - 1].detail = runtime.version ? `v${runtime.version} · ${runtime.source}` : runtime.source;
    await endStage(job);

    await beginStage(job, 'index', 'Graphify 索引中', 28);
    const result = await runBuild(project.path, {
      units: snapshot.payload?.units || [],
      version: snapshot.version,
    });
    job.output = result.output || null;
    job.runtime = { ...job.runtime, ...(result.runtime || {}) };
    job.stages[job.stages.length - 1].detail = `Graphify · ${Math.round((result.durationMs || 0) / 1000)}s`;
    await endStage(job);

    await beginStage(job, 'snapshot', '重新扫描并写入快照', 48);
    const analysis = await runAnalysis({
      project,
      llm,
      useModel: false,
      commit: false,
      onProgress: async ({ stage, progress }) => {
        job.stageLabel = stage || '写入快照';
        job.progress = Math.max(job.progress, Math.min(84, 48 + Number(progress || 0) * 0.36));
      },
    });
    job.version = analysis?.snapshot?.version || job.version;
    const graph = analysis?.snapshot?.payload?.codeGraph || analysis?.snapshot?.payload?.map?.codeGraph || null;
    if (!graph) throw new Error('Graphify 索引完成，但快照没有写入代码图谱；请检查 .arcvista/codegraph/graphify.json 后重试。');
    await endStage(job);

    await beginStage(job, 'insight', '模型生成图谱解读', 90);
    let insight = null;
    if (llm?.summarizeCodeGraph) {
      insight = await llm.summarizeCodeGraph({
        project,
        graph: { ...graph, edges: analysis?.snapshot?.payload?.map?.edges || [] },
        stats: graph.stats || result?.graph?.stats || null,
        units: analysis?.snapshot?.payload?.units || [],
        options,
      });
      if (insight?.meta?.model) job.model = insight.meta.model;
    }
    job.insight = insight;
    await endStage(job);

    job.status = 'ready';
    job.progress = 100;
    job.stage = 'ready';
    job.stageLabel = '完成';
    job.durationMs = Math.max(0, Date.now() - new Date(job.startedAt).getTime());
    job.finishedAt = now();
    await saveArtifact(job, { result, graph });
    await persistJob(job);
  };

  execute().catch((error) => failJob(job, error));
  return { started: true, job: jobView(job) };
}

export function clearCodeGraphJob(projectId) {
  jobs.delete(projectId);
}
