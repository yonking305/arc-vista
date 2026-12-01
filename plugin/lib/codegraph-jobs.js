/**
 * Background code-graph jobs. The engine decides how the index is produced
 * (Graphify, CodeGraph or GitNexus); the job records stages, retries and the
 * model's reading of the resulting graph.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { analyzeProject } from './analyzer.js';
import { readSnapshots } from './artifacts.js';
import { gitnexusVersion, indexProject, resolveGitNexus } from './codegraph.js';
import { buildGraph, normalizeGraphEngine, prepareGraphEngine, GRAPH_ENGINES } from './graph-engines.js';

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
    engine: job.engine,
    engineLabel: job.engineLabel,
    status: job.status,
    progress: job.progress,
    stage: job.stage,
    stageLabel: job.stageLabel,
    stages: job.stages.map((stage) => ({ ...stage, durationMs: stage.status === 'running' ? Math.max(0, Date.now() - new Date(stage.startedAt).getTime()) : stage.durationMs })),
    attempts: job.attempts,
    plan: job.plan,
    runtime: job.runtime,
    alias: job.alias,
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
  return { job, artifact };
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
      engine: job.engine,
      engineLabel: job.engineLabel,
      version: job.version,
      completedAt: job.finishedAt,
      durationMs: job.durationMs,
      alias: job.alias,
      runtime: job.runtime,
      plan: job.plan,
      attempts: job.attempts,
      stages: job.stages,
      insight: job.insight,
      graph: graph ? { calls: graph.calls || 0, imports: graph.imports || 0, edges: (graph.edges || []).length, stats: graph.stats || result?.meta?.stats || null } : null,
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

export function startCodeGraphJob({ project, llm = null, engine = 'graphify', modelSelection = null, maxTokens = null, modelTimeoutMs = null, deps = {} }) {
  const existing = jobs.get(project.id);
  if (existing && (existing.status === 'queued' || existing.status === 'running')) {
    return { started: false, job: jobView(existing) };
  }
  const normalized = normalizeGraphEngine(engine);
  const label = GRAPH_ENGINES.find((item) => item.id === normalized)?.label || 'Graphify';
  const job = {
    id: `cg-${Date.now().toString(36)}`,
    projectId: project.id,
    projectPath: project.path,
    engine: normalized,
    engineLabel: label,
    status: 'queued',
    progress: 0,
    stage: 'queued',
    stageLabel: '等待开始',
    stages: [],
    attempts: [],
    plan: null,
    runtime: null,
    alias: null,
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
  const resolve = deps.resolveGitNexus || resolveGitNexus;
  const versionOf = deps.gitnexusVersion || gitnexusVersion;
  const runIndex = deps.indexProject || indexProject;
  const runAnalysis = deps.analyzeProject || analyzeProject;
  const runBuild = deps.buildGraph || buildGraph;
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

    await beginStage(job, 'engine', `准备 ${label}`, 10);
    let runtime = null;
    if (normalized === 'gitnexus') {
      runtime = await resolve(project.path);
      const version = runtime.version || await versionOf(runtime);
      job.runtime = { source: runtime.source, file: runtime.file, node: runtime.node || null, electron: Boolean(runtime.electron), version };
    } else {
      const prepared = await prepareGraphEngine(normalized, project.path);
      job.runtime = { source: prepared.source, version: prepared.version, artifact: prepared.artifact };
    }
    job.stages[job.stages.length - 1].detail = job.runtime.version ? `v${job.runtime.version} · ${job.runtime.source}` : job.runtime.source;
    await endStage(job);

    let flags = [];
    let result = null;
    let output = '';
    if (normalized === 'gitnexus') {
      await beginStage(job, 'plan', '模型规划 GitNexus 参数', 18);
      let plan = null;
      if (llm?.planCodeGraph) plan = await llm.planCodeGraph({ project, snapshot, runtime: job.runtime, options });
      if (!plan?.flags?.length) plan = { flags: ['--force'], reason: null, meta: null };
      flags = plan.flags;
      job.plan = { flags, reason: plan.reason, model: plan.meta };
      if (plan.meta?.model) job.model = plan.meta.model;
      job.stages[job.stages.length - 1].detail = plan.reason ? `模型：${plan.reason}` : null;
      await endStage(job);
    }

    await beginStage(job, 'index', `${label} 索引中`, 28);
    if (normalized === 'gitnexus') {
      for (let attempt = 1; attempt <= 3; attempt += 1) {
        try {
          result = await runIndex(project.path, project.id, { runtime, flags, timeoutMs: 20 * 60_000 });
          job.attempts.push({ attempt, flags, status: 'ok', durationMs: result.durationMs || null });
          break;
        } catch (error) {
          output = tail(`${error.stderr || ''}${error.stdout || ''}`.trim() || String(error?.message || error));
          job.attempts.push({ attempt, flags, status: 'failed', durationMs: error.durationMs || null, error: output });
          job.output = output;
          if (attempt >= 3) throw new Error(`GitNexus 索引失败：${output || String(error?.message || error)}`);
          let next = null;
          if (llm?.planCodeGraph) {
            next = await llm.planCodeGraph({ project, snapshot, runtime: job.runtime, previousError: output, previousFlags: flags, options });
          }
          flags = next?.flags?.length ? next.flags : [...new Set([...flags, '--force'])];
          job.plan = { flags, reason: next?.reason || '失败后自动重试', model: next?.meta || null };
          job.stages[job.stages.length - 1].detail = next?.reason || '失败后自动重试';
          await persistJob(job);
        }
      }
      job.alias = result.alias;
      job.output = result.output || null;
      job.stages[job.stages.length - 1].detail = `${job.runtime.version || 'GitNexus'} · ${flags.join(' ')} · ${Math.round((result.durationMs || 0) / 1000)}s`;
    } else {
      result = await runBuild(normalized, project.path, {
        units: snapshot.payload?.units || [],
        version: snapshot.version,
        name: project.id,
      });
      job.output = result.output || null;
      job.runtime = { ...job.runtime, ...(result.runtime || {}) };
      job.attempts.push({ attempt: 1, flags: [], status: 'ok', durationMs: result.durationMs || null });
      job.stages[job.stages.length - 1].detail = `${label} · ${Math.round((result.durationMs || 0) / 1000)}s`;
    }
    await endStage(job);

    await beginStage(job, 'snapshot', '重新扫描并写入快照', 48);
    const analysis = await runAnalysis({
      project,
      llm,
      useModel: false,
      commit: false,
      graphEngine: normalized,
      onProgress: async ({ stage, progress }) => {
        job.stageLabel = stage || '写入快照';
        job.progress = Math.max(job.progress, Math.min(84, 48 + Number(progress || 0) * 0.36));
      },
    });
    job.version = analysis?.snapshot?.version || job.version;
    const graph = analysis?.snapshot?.payload?.codeGraph || analysis?.snapshot?.payload?.map?.codeGraph || null;
    if (!graph) throw new Error(`${label} 索引完成，但快照没有写入代码图谱；请检查索引产物后重试。`);
    if (graph.engine && graph.engine !== normalized) throw new Error(`快照写入了 ${graph.engine} 图谱，与所选引擎 ${normalized} 不一致。`);
    await endStage(job);

    await beginStage(job, 'insight', '模型生成图谱解读', 90);
    let insight = null;
    if (llm?.summarizeCodeGraph) {
      insight = await llm.summarizeCodeGraph({
        project,
        graph: { ...graph, edges: analysis?.snapshot?.payload?.map?.edges || [] },
        stats: graph.stats || result?.graph?.stats || result?.meta?.stats || null,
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
