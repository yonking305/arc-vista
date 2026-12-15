/**
 * Long-running Archify authoring jobs.
 *
 * One job = one scoped DSH agent that owns the Archify authoring loop through
 * the `archify` tool (validate → finalize). The plugin only provides the facts
 * pack, the tool, and the persisted status/artifact files. It never drafts a
 * one-shot candidate or re-lays-out the diagram itself.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { normalizeVersion, updateSnapshotArchitecture, versionFolder } from './artifacts.js';
import { commitSnapshot } from './git.js';
import { architectureArtifactPaths, drilldownArtifactPaths, readArchifyArtifact, readDrilldownArtifact } from './archify.js';
import { buildArchitectureContext, buildDrilldownContext } from './archify-context.js';
import { buildArchifyAuthoringPrompt } from './archify-prompt.js';
import { runScanFallback } from './archify-fallback.js';
import { resolveArchifyCli } from './archify-cli.js';
import { ARCHIFY_TOOL_NAME, createArchifyAuthoringTool } from './archify-agent.js';
import { runDirectAuthoring } from './archify-direct.js';
import { repositoryMeta } from './portrait.js';
import { isJobActive, jobKey, markJobActive, markJobDone } from './job-state.js';

const QUALITY = 'showcase';
const active = new Map();

function now() {
  return new Date().toISOString();
}

function durationMs(start, end = Date.now()) {
  const value = new Date(start).getTime();
  return Number.isFinite(value) ? Math.max(0, end - value) : null;
}

function modelMeta(selection) {
  if (!selection?.provider || !selection?.model) return null;
  return { provider: selection.provider, model: selection.model, reasoningEffort: selection.reasoningEffort || null };
}

async function resolveSelection(llm, modelSelection) {
  if (modelSelection?.provider && modelSelection?.model) return modelSelection;
  try {
    if (typeof llm?.resolveSelection === 'function') return await llm.resolveSelection(modelSelection);
    return llm?.selection?.() || null;
  } catch {
    return null;
  }
}

async function writeJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  await rename(tmp, file);
}

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

function createJob({ kind, project, version, nodeId = null, selection, statusPath, dir }) {
  const startedAt = now();
  const status = {
    kind,
    version: normalizeVersion(version),
    nodeId,
    status: 'queued',
    stage: 'queued',
    stageLabel: '排队',
    progress: 0,
    startedAt,
    updatedAt: startedAt,
    finishedAt: null,
    durationMs: null,
    model: modelMeta(selection),
    attempts: 0,
    source: 'archify+model',
    warning: null,
    error: null,
    stages: [],
    quality: QUALITY,
    artifact: 'architecture.html',
    candidate: 'candidate.json',
    componentCount: null,
    connectionCount: null,
    context: null,
  };
  return { kind, project, version: status.version, nodeId, status, statusPath, dir, selection };
}

async function save(ctx, patch = {}) {
  ctx.status = { ...ctx.status, ...patch, updatedAt: now() };
  if (ctx.status.startedAt) ctx.status.durationMs = durationMs(ctx.status.startedAt);
  await writeJson(ctx.statusPath, ctx.status);
  return ctx.status;
}

async function syncSnapshot(ctx, patch = {}) {
  if (ctx.kind !== 'architecture') return;
  const folder = versionFolder(ctx.version);
  await updateSnapshotArchitecture(ctx.project.path, ctx.version, {
    ...ctx.status,
    ...patch,
    folder,
    htmlPath: patch.htmlPath ?? (existsSync(path.join(ctx.dir, 'architecture.html')) ? path.join(ctx.dir, 'architecture.html') : null),
  }).catch(() => {});
}

async function beginStage(ctx, key, label, progress, details = null) {
  const stages = ctx.status.stages || [];
  const last = stages[stages.length - 1];
  if (last && !last.finishedAt) {
    last.finishedAt = now();
    last.durationMs = durationMs(last.startedAt);
    last.status = last.status || 'ok';
  }
  stages.push({ key, label, startedAt: now(), finishedAt: null, durationMs: null, status: 'running', ...(details ? { details } : {}) });
  await save(ctx, { status: 'running', stages, stage: key, stageLabel: label, progress });
  if (ctx.kind === 'architecture') await syncSnapshot(ctx);
}

async function endStage(ctx, ok = true, error = null, details = null) {
  const stages = ctx.status.stages || [];
  const last = stages[stages.length - 1];
  if (last) {
    last.finishedAt = now();
    last.durationMs = durationMs(last.startedAt);
    last.status = ok ? 'ok' : 'failed';
    if (error) last.error = String(error).slice(0, 400);
    if (details) last.details = { ...(last.details || {}), ...details };
  }
  await save(ctx, { stages });
}

async function finishReady(ctx, { candidate, render, source, warning = null }) {
  await endStage(ctx);
  const generatedAt = now();
  const finishedAt = now();
  const status = await save(ctx, {
    status: 'ready',
    stage: 'ready',
    stageLabel: '完成',
    progress: 100,
    generatedAt,
    finishedAt,
    durationMs: durationMs(ctx.status.startedAt),
    source,
    warning,
    error: null,
    componentCount: render.componentCount ?? candidate?.components?.length ?? null,
    connectionCount: render.connectionCount ?? candidate?.connections?.length ?? null,
    htmlPath: render.htmlPath,
    artifact: 'architecture.html',
    candidate: 'candidate.json',
  });
  if (ctx.kind === 'architecture') {
    await syncSnapshot(ctx, status);
    if (ctx.options?.commit) {
      const commit = await commitSnapshot(ctx.project.path, ctx.version, `chore(arcvista): architecture ${ctx.version}`).catch(() => ({ committed: false, reason: 'commit-failed' }));
      await save(ctx, { artifactCommit: commit });
    }
  }
}

async function failJob(ctx, error) {
  const finishedAt = now();
  const status = await save(ctx, {
    status: 'failed',
    stage: 'failed',
    stageLabel: '失败',
    progress: 100,
    finishedAt,
    durationMs: durationMs(ctx.status.startedAt),
    error: String(error || '生成失败').slice(0, 800),
  });
  if (ctx.kind === 'architecture') await syncSnapshot(ctx, { ...status, htmlPath: null });
}

function toolCallbacks(ctx) {
  return {
    async onAttempt({ call, command, components, connections, quality }) {
      await beginStage(ctx, `archify-${call}`, `Archify ${command}（第 ${call} 次）`, Math.min(94, 22 + call * 8), {
        note: '调用官方 Archify CLI；插件只落盘 candidate 并读取诊断，不覆盖模型布局。',
        input: `${components} 组件 / ${connections} 关系 · ${command} · quality ${quality}`,
      });
      await save(ctx, { attempts: call });
    },
    async onAttemptEnd({ ok, error, details }) {
      await endStage(ctx, ok, error || null, details);
    },
  };
}

async function runArchitecture(ctx, snapshot, llm, modelSelection) {
  try {
    // Fail before building the facts pack when the Archify sub-plugin is not
    // installed; the portrait cannot be produced without it.
    resolveArchifyCli();
    await beginStage(ctx, 'context', '收集架构上下文', 6, {
      note: '读取快照与项目文件，生成模型可用的事实包；这一步不调用模型。',
      input: `快照 ${ctx.version} · 模块 ${snapshot?.payload?.modules?.length || 0} · 接口 ${snapshot?.payload?.endpoints?.length || 0} · 模式 ${ctx.options?.contextMode === 'sources' ? '扫描事实 + 源码片段' : '扫描事实'}`,
    });
    const context = await buildArchitectureContext({ project: ctx.project, snapshot, options: ctx.options || {} });
    await save(ctx, { context: context.stats });
    await endStage(ctx, true, null, {
      output: `事实包 ${context.stats.characters || 0} 字符${context.stats.truncated ? '（已按上限截断）' : ''} · 文件路径 ${context.stats.files} · 配置 ${context.stats.configs} · 源码片段 ${context.stats.sources} · 证据路径 ${context.paths.length}`,
    });

    const selection = ctx.selection || await resolveSelection(llm, modelSelection);
    await save(ctx, { model: modelMeta(selection) });
    if (!llm) throw new Error('DSH LLM 服务不可用：插件宿主没有拿到 llm 服务。');
    if (!selection) throw new Error('DSH 没有选中的默认模型，且本次没有显式指定模型。请在 ArcVista 设置的“模型”里选择一个模型。');
    resolveArchifyCli();

    const repository = await repositoryMeta(ctx.project, snapshot);
    const prompt = await buildArchifyAuthoringPrompt({
      project: ctx.project,
      context,
      kind: 'architecture',
      customPrompt: ctx.options?.customPrompt || '',
    });
    const budgetMs = Math.max(60_000, Number(ctx.options?.modelTimeoutMs) || 900_000);
    const tool = createArchifyAuthoringTool({
      dir: ctx.dir,
      project: ctx.project,
      repository,
      quality: QUALITY,
      title: `${ctx.project.name} · 系统总体架构`,
      deadline: Date.now() + budgetMs,
      ...toolCallbacks(ctx),
    });

    await beginStage(ctx, 'model', 'DSH 模型编排（Archify 工具）', 18, {
      note: '插件直接驱动模型工具循环：模型写 candidate 并调用 archify，插件执行官方 CLI 并回填诊断。',
      input: `${selection.provider} / ${selection.model} · 工具 ${ARCHIFY_TOOL_NAME} · 预算 ${Math.round(budgetMs / 1000)}s`,
    });
    let direct;
    try {
      direct = await runDirectAuthoring({
        llm,
        selection,
        prompt,
        tool,
        maxTokens: Math.min(Number(ctx.options?.maxTokens) || 131_072, 262_144),
        timeoutMs: budgetMs,
      });
    } catch (error) {
      await endStage(ctx, false, String(error?.message || error), { output: `模型工具循环失败：${String(error?.message || error)}` });
      if (tool.state.lastSuccess) direct = { ok: true, calls: tool.state.calls };
      else throw error;
    }
    await endStage(ctx, direct.ok, direct.ok ? null : direct.error, {
      output: direct.ok
        ? `模型工具循环完成 · ${tool.state.calls} 次 Archify 调用`
        : `模型工具循环未完成：${direct.error || '没有可渲染结果'}`,
    });
    const success = tool.state.lastSuccess;
    if (!direct.ok || !success) {
      throw new Error(`系统画像未完成：${direct.error || tool.state.lastError || '模型未调用 archify 工具'}`);
    }
    await beginStage(ctx, 'archify-done', 'Archify 产物已生成', 96, {
      note: 'Archify CLI 已写出 architecture.html；插件收尾并写入版本状态。',
      input: `${success.componentCount} 组件 / ${success.connectionCount} 关系`,
    });
    await endStage(ctx, true, null, { output: 'candidate 已通过 Archify 校验，architecture.html 已生成。' });
    await finishReady(ctx, {
      candidate: success.candidate,
      render: { componentCount: success.componentCount, connectionCount: success.connectionCount, htmlPath: success.htmlPath },
      source: 'archify+model',
    });
  } catch (error) {
    const message = String(error?.message || error);
    if (error?.code === 'archify_missing') {
      await failJob(ctx, message);
      return;
    }
    const fallback = await runScanFallback({ dir: ctx.dir, project: ctx.project, snapshot, version: ctx.version })
      .catch((failure) => ({ ok: false, error: String(failure?.message || failure) }));
    if (fallback.ok) {
      await beginStage(ctx, 'scan-fallback', '扫描回退生成', 98, {
        note: '模型工具循环未完成，插件使用确定性扫描候选回退渲染，产物标记为 scan-fallback。',
        input: '事实包 → candidate.json → archify deliver --quality standard',
      });
      await endStage(ctx, true, null, { output: `扫描候选渲染通过 · ${fallback.componentCount} 组件 / ${fallback.connectionCount} 关系` });
      await finishReady(ctx, {
        candidate: fallback.candidate,
        render: { componentCount: fallback.componentCount, connectionCount: fallback.connectionCount, htmlPath: fallback.htmlPath },
        source: 'scan-fallback',
        warning: `Agent 系统画像未完成，已回退扫描图：${message}`.slice(0, 400),
      });
      return;
    }
    await failJob(ctx, `${message}；扫描回退失败：${fallback.error || '未知错误'}`);
  }
}

async function runDrilldown(ctx, snapshot, llm, modelSelection, nodeId, nodePath = []) {
  try {
    resolveArchifyCli();
    await beginStage(ctx, 'context', '读取主架构与节点上下文', 8);
    let parent = await readArchifyArtifact(ctx.project, { version: ctx.version });
    if (nodePath.length) {
      const parentNode = nodePath[nodePath.length - 1];
      parent = await readDrilldownArtifact(ctx.project, ctx.version, parentNode, nodePath.slice(0, -1));
    }
    if (!parent.available) throw new Error(nodePath.length ? '上游子架构尚未生成，无法继续下钻' : '主架构图尚未生成，无法下钻');
    const context = await buildDrilldownContext({
      project: ctx.project,
      snapshot,
      artifact: parent,
      nodeId,
      options: ctx.options || {},
    });
    await save(ctx, { context: context.stats, nodeLabel: context.node?.label || nodeId });
    await endStage(ctx, true, null, {
      output: `节点 ${context.node?.label || nodeId} · 接口 ${context.stats?.endpoints || 0} · 文件 ${context.stats?.files || 0} · 配置 ${context.stats?.configs || 0} · 源码片段 ${context.stats?.sources || 0}`,
    });

    const selection = ctx.selection || await resolveSelection(llm, modelSelection);
    await save(ctx, { model: modelMeta(selection) });
    if (!llm) throw new Error('DSH LLM 服务不可用：插件宿主没有拿到 llm 服务。');
    if (!selection) throw new Error('DSH 没有选中的默认模型，且本次没有显式指定模型。请在 ArcVista 设置的“模型”里选择一个模型。');
    resolveArchifyCli();

    const repository = await repositoryMeta(ctx.project, snapshot);
    const prompt = await buildArchifyAuthoringPrompt({
      project: ctx.project,
      context,
      kind: 'drilldown',
      node: context.node,
      customPrompt: ctx.options?.customPrompt || '',
    });
    const paths = drilldownArtifactPaths(ctx.project, ctx.version, nodeId, nodePath);
    const budgetMs = Math.max(60_000, Number(ctx.options?.modelTimeoutMs) || 900_000);
    const tool = createArchifyAuthoringTool({
      dir: paths.nodeDir,
      project: ctx.project,
      repository,
      quality: QUALITY,
      title: `${context.node?.label || nodeId} · 子架构`,
      subtitle: `下钻 · ${context.node?.kind || 'component'}`,
      detailPath: paths.detail,
      deadline: Date.now() + budgetMs,
      ...toolCallbacks(ctx),
    });

    await beginStage(ctx, 'model', 'DSH 模型编排下钻（Archify 工具）', 20, {
      note: '插件直接驱动模型工具循环：模型生成子架构与 detail，并通过 archify 工具校验。',
      input: `${selection.provider} / ${selection.model} · 工具 ${ARCHIFY_TOOL_NAME} · 预算 ${Math.round(budgetMs / 1000)}s`,
    });
    let direct;
    try {
      direct = await runDirectAuthoring({
        llm,
        selection,
        prompt,
        tool,
        maxTokens: Math.min(Number(ctx.options?.maxTokens) || 131_072, 262_144),
        timeoutMs: budgetMs,
      });
    } catch (error) {
      await endStage(ctx, false, String(error?.message || error), { output: `模型工具循环失败：${String(error?.message || error)}` });
      if (tool.state.lastSuccess) direct = { ok: true, calls: tool.state.calls };
      else throw error;
    }
    await endStage(ctx, direct.ok, direct.ok ? null : direct.error, {
      output: direct.ok ? `模型工具循环完成 · ${tool.state.calls} 次 Archify 调用` : `模型工具循环未完成：${direct.error || '没有可渲染结果'}`,
    });
    const success = tool.state.lastSuccess;
    if (!direct.ok || !success) {
      throw new Error(`下钻未完成：${direct.error || tool.state.lastError || '模型未调用 archify 工具'}`);
    }
    await beginStage(ctx, 'archify-done', 'Archify 子图已生成', 96, {
      note: '子架构与 detail 已落盘。',
      input: `${success.componentCount} 组件 / ${success.connectionCount} 关系`,
    });
    await endStage(ctx, true, null, { output: 'candidate 与 detail 已通过 Archify 校验。' });
    return await save(ctx, {
      status: 'ready',
      stage: 'ready',
      stageLabel: '完成',
      progress: 100,
      generatedAt: now(),
      finishedAt: now(),
      durationMs: durationMs(ctx.status.startedAt),
      source: 'archify+model',
      warning: null,
      componentCount: success.componentCount,
      connectionCount: success.connectionCount,
      htmlPath: success.htmlPath,
      detailPath: paths.detail,
      nodeLabel: context.node?.label || nodeId,
      nodeId: paths.nodeId,
    });
  } catch (error) {
    await failJob(ctx, String(error?.message || error));
  }
}

export async function startArchitectureJob({ project, snapshot, llm, modelSelection = null, options = {} }) {
  const version = normalizeVersion(options.version || snapshot?.version);
  const key = jobKey('architecture', project.id, version);
  if (active.has(key) || isJobActive(key)) {
    const paths = architectureArtifactPaths(project, version);
    const status = (await readJson(paths.status)) || { version, status: 'queued', stage: 'queued', stageLabel: '排队', startedAt: now(), progress: 0 };
    return { key, started: false, status };
  }
  const paths = architectureArtifactPaths(project, version);
  await mkdir(paths.dir, { recursive: true });
  const selection = await resolveSelection(llm, modelSelection);
  const ctx = createJob({
    kind: 'architecture',
    project,
    version,
    selection,
    statusPath: paths.status,
    dir: paths.dir,
  });
  ctx.options = options;
  ctx.snapshot = snapshot;
  markJobActive(key, { startedAt: Date.now() });
  active.set(key, ctx);
  try {
    await save(ctx, { status: 'queued', stage: 'queued', stageLabel: '排队', maxTokens: options.maxTokens || 262_144, modelTimeoutMs: options.modelTimeoutMs || 900_000 });
    await syncSnapshot(ctx);
  } catch (error) {
    active.delete(key);
    markJobDone(key);
    throw error;
  }
  const promise = runArchitecture(ctx, snapshot, llm, modelSelection)
    .catch(async (error) => { await failJob(ctx, error); })
    .finally(() => { active.delete(key); markJobDone(key); });
  ctx.promise = promise;
  return { key, started: true, status: ctx.status, promise };
}

export async function startDrilldownJob({ project, snapshot, llm, modelSelection = null, nodeId, nodePath = [], options = {} }) {
  const version = normalizeVersion(options.version || snapshot?.version);
  const safeNode = String(nodeId || '').trim();
  if (!safeNode) throw new Error('nodeId_required');
  const paths = drilldownArtifactPaths(project, version, safeNode, nodePath);
  const key = jobKey('drilldown', project.id, version, paths.nodeKey);
  if (active.has(key) || isJobActive(key)) {
    const status = (await readJson(paths.nodeStatus)) || { version, nodeId: safeNode, nodeKey: paths.nodeKey, nodePath: paths.nodePath, status: 'queued', stage: 'queued', stageLabel: '排队', startedAt: now(), progress: 0 };
    return { key, started: false, status };
  }
  await mkdir(paths.nodeDir, { recursive: true });
  const selection = await resolveSelection(llm, modelSelection);
  const ctx = createJob({
    kind: 'drilldown',
    project,
    version,
    nodeId: safeNode,
    nodeKey: paths.nodeKey,
    nodePath: paths.nodePath,
    selection,
    statusPath: paths.nodeStatus,
    dir: paths.nodeDir,
  });
  ctx.options = options;
  ctx.snapshot = snapshot;
  markJobActive(key, { startedAt: Date.now() });
  active.set(key, ctx);
  try {
    await save(ctx, { status: 'queued', stage: 'queued', stageLabel: '排队', nodeKey: paths.nodeKey, nodePath: paths.nodePath, maxTokens: options.maxTokens || 262_144, modelTimeoutMs: options.modelTimeoutMs || 900_000 });
  } catch (error) {
    active.delete(key);
    markJobDone(key);
    throw error;
  }
  const promise = runDrilldown(ctx, snapshot, llm, modelSelection, safeNode, paths.nodePath)
    .catch(async (error) => { await failJob(ctx, error); })
    .finally(() => { active.delete(key); markJobDone(key); });
  ctx.promise = promise;
  return { key, started: true, status: ctx.status, promise };
}

export function getJobPromise(key) {
  return active.get(key)?.promise || null;
}
