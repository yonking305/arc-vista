/**
 * Long-running Archify authoring jobs. A job is started after the snapshot is
 * written, updates a versioned status file on every stage, and finally renders a
 * versioned artifact. The UI polls the status file; nothing blocks analysis.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { normalizeVersion, updateSnapshotArchitecture, versionFolder } from './artifacts.js';
import { commitSnapshot } from './git.js';
import { architectureArtifactPaths, drilldownArtifactPaths, readArchifyArtifact } from './archify.js';
import { buildArchitectureContext, buildDrilldownContext, readReferenceCandidate } from './archify-context.js';
import { buildArchitecturePrompt, buildDrilldownPrompt } from './archify-prompt.js';
import { draftArchitecture } from './archify-model.js';
import {
  buildCandidate,
  ensureCandidateLayout,
  renderCandidateArtifact,
  renderCandidateAt,
  repositoryMeta,
  sanitizeCandidate,
} from './portrait.js';
import { isJobActive, jobKey, markJobActive, markJobDone } from './job-state.js';

const QUALITY = 'showcase';
const active = new Map();

function isTokenLimit(error) {
  return /max[- ]?tokens|length|too many tokens|max(?:imum)?.*token|invalid.*max/i.test(String(error || ''));
}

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
    source: kind === 'drilldown' ? 'archify+model' : 'archify+model',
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

async function beginStage(ctx, key, label, progress) {
  const stages = ctx.status.stages || [];
  const last = stages[stages.length - 1];
  if (last && !last.finishedAt) {
    last.finishedAt = now();
    last.durationMs = durationMs(last.startedAt);
    last.status = last.status || 'ok';
  }
  stages.push({ key, label, startedAt: now(), finishedAt: null, durationMs: null, status: 'running' });
  await save(ctx, { status: 'running', stages, stage: key, stageLabel: label, progress });
  if (ctx.kind === 'architecture') await syncSnapshot(ctx);
}

async function endStage(ctx, ok = true, error = null) {
  const stages = ctx.status.stages || [];
  const last = stages[stages.length - 1];
  if (last) {
    last.finishedAt = now();
    last.durationMs = durationMs(last.startedAt);
    last.status = ok ? 'ok' : 'failed';
    if (error) last.error = String(error).slice(0, 400);
  }
  await save(ctx, { stages });
}

function ensureMeta(candidate, project, node = null) {
  if (!candidate || typeof candidate !== 'object') return candidate;
  if (!candidate.meta || typeof candidate.meta !== 'object') candidate.meta = {};
  candidate.meta.title = node ? `${node.label || node.id} · 子架构` : `${project.name} · 系统总体架构`;
  candidate.meta.subtitle = node ? `下钻 · ${node.kind || 'component'}` : `${candidate.components?.length || 0} 个组件 · ${candidate.connections?.length || 0} 条关系`;
  candidate.meta.quality_profile = QUALITY;
  candidate.meta.output = 'architecture.html';
  candidate.meta.locale = candidate.meta.locale || 'zh-CN';
  return candidate;
}

async function fallbackReference(ctx, snapshot, warning) {
  try {
    const reference = await readReferenceCandidate(ctx.project.path);
    if (!reference?.components?.length) return false;
    const repository = await repositoryMeta(ctx.project, snapshot);
    const candidate = ensureCandidateLayout(ensureMeta(sanitizeCandidate(JSON.parse(JSON.stringify(reference)), ctx.project, repository), ctx.project));
    if (!candidate?.components?.length) return false;
    await beginStage(ctx, 'reference', '渲染项目已有 Archify 参考图', 90);
    const render = await renderCandidateArtifact({ project: ctx.project, candidate, version: ctx.version, quality: QUALITY, repoRoot: true });
    await endStage(ctx, render.ok, render.error);
    if (!render.ok) return false;
    await finishReady(ctx, {
      candidate,
      render,
      source: 'reference-fallback',
      warning: `${warning}；已回退到项目已有 Archify 参考图。`,
    });
    return true;
  } catch {
    return false;
  }
}

async function fallbackArchitecture(ctx, snapshot) {
  await beginStage(ctx, 'fallback', '回退扫描架构图', 88);
  const repository = await repositoryMeta(ctx.project, snapshot);
  const candidate = ensureMeta(
    sanitizeCandidate(buildCandidate(ctx.project, snapshot), ctx.project, repository),
    ctx.project,
  );
  const render = await renderCandidateArtifact({
    project: ctx.project,
    candidate,
    version: ctx.version,
    quality: 'standard',
    repoRoot: true,
  });
  await endStage(ctx, render.ok, render.error);
  if (!render.ok) throw new Error(render.error || '回退架构图渲染失败');
  return { candidate, render, source: 'scan-fallback' };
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

async function runArchitecture(ctx, snapshot, llm, modelSelection) {
  let candidate = null;
  let render = null;
  let warning = null;
  let source = 'archify+model';
  try {
    await beginStage(ctx, 'context', '收集架构上下文', 6);
    const context = await buildArchitectureContext({ project: ctx.project, snapshot, options: ctx.options || {} });
    await save(ctx, { context: context.stats });
    await endStage(ctx);

    const selection = ctx.selection || await resolveSelection(llm, modelSelection);
    await save(ctx, { model: modelMeta(selection) });

    if (!llm || !selection) {
      warning = '模型不可用，已回退项目已有 Archify 参考图';
      if (await fallbackReference(ctx, snapshot, warning)) return;
      warning = '模型不可用，已回退扫描结构图';
      const fallback = await fallbackArchitecture(ctx, snapshot);
      candidate = fallback.candidate;
      render = fallback.render;
      source = 'scan-fallback';
    } else {
      const prompt = await buildArchitecturePrompt({
        project: ctx.project,
        context,
        customPrompt: ctx.options?.customPrompt || '',
      });
      await beginStage(ctx, 'model', 'DSH 模型分析', 18);
      let draft = await draftArchitecture({
        llm,
        modelSelection: selection,
        prompt,
        timeoutMs: ctx.options?.modelTimeoutMs || 300_000,
        maxTokens: ctx.options?.maxTokens || 32_000,
      });
      ctx.status.attempts = (ctx.status.attempts || 0) + 1;
      if (!draft.ok && draft.raw) {
        await writeFile(path.join(ctx.dir, 'model-output.txt'), draft.raw, 'utf8').catch(() => {});
      }
      await save(ctx, {
        attempts: ctx.status.attempts,
        model: { ...(modelMeta(selection) || {}), durationMs: draft.meta?.durationMs ?? null, status: draft.meta?.status || null },
        warning: draft.ok ? null : draft.error,
      });
      await endStage(ctx, draft.ok, draft.ok ? null : draft.error);
      if (!draft.ok && isTokenLimit(draft.error)) {
        await beginStage(ctx, 'model-compact', '模型压缩输出重试', 34);
        const compactPrompt = await buildArchitecturePrompt({
          project: ctx.project,
          context,
          customPrompt: ctx.options?.customPrompt || '',
          compact: true,
        });
        draft = await draftArchitecture({
          llm,
          modelSelection: selection,
          prompt: compactPrompt,
          timeoutMs: 240_000,
          maxTokens: 16_000,
        });
        ctx.status.attempts = (ctx.status.attempts || 0) + 1;
        if (!draft.ok && draft.raw) {
          await writeFile(path.join(ctx.dir, 'model-output-compact.txt'), draft.raw, 'utf8').catch(() => {});
        }
        await save(ctx, {
          attempts: ctx.status.attempts,
          model: { ...(modelMeta(selection) || {}), durationMs: draft.meta?.durationMs ?? null, status: draft.meta?.status || null },
          warning: draft.ok ? null : draft.error,
        });
        await endStage(ctx, draft.ok, draft.ok ? null : draft.error);
      }
      if (!draft.ok) throw new Error(draft.error || '模型没有返回 candidate');

      candidate = draft.candidate;
      const repository = await repositoryMeta(ctx.project, snapshot);
      candidate = ensureCandidateLayout(ensureMeta(sanitizeCandidate(candidate, ctx.project, repository), ctx.project));
      if (!candidate?.components?.length) throw new Error('candidate.components 为空');

      await beginStage(ctx, 'render', 'Archify 渲染与校验', 78);
      render = await renderCandidateArtifact({ project: ctx.project, candidate, version: ctx.version, quality: QUALITY, repoRoot: true });
      await endStage(ctx, render.ok, render.error);

      let repairs = 0;
      while (!render.ok && repairs < 2) {
        repairs += 1;
        await beginStage(ctx, `repair-${repairs}`, `模型修复布局（${repairs}/2）`, 80 + repairs * 4);
        const extra = [
          `上一次 Archify 渲染失败：${render.error}`,
          '请只输出修正后的完整 JSON（candidate）。保留事实与来源，优先减少重叠、修正字段或 layout；不要删掉关键服务。',
          '上一版 candidate：',
          JSON.stringify(candidate).slice(0, 14_000),
        ].join('\n');
        const repaired = await draftArchitecture({
          llm,
          modelSelection: selection,
          prompt,
          extra,
          timeoutMs: ctx.options?.modelTimeoutMs || 300_000,
          maxTokens: ctx.options?.maxTokens || 32_000,
        });
        ctx.status.attempts = (ctx.status.attempts || 0) + 1;
        await save(ctx, { attempts: ctx.status.attempts });
        if (!repaired.ok) {
          await endStage(ctx, false, repaired.error);
          throw new Error(repaired.error || '模型修复失败');
        }
        candidate = ensureCandidateLayout(ensureMeta(sanitizeCandidate(repaired.candidate, ctx.project, repository), ctx.project));
        render = await renderCandidateArtifact({ project: ctx.project, candidate, version: ctx.version, quality: QUALITY, repoRoot: true });
        await endStage(ctx, render.ok, render.error);
      }
      if (!render.ok) throw new Error(render.error || 'Archify 渲染失败');
    }

    await finishReady(ctx, { candidate, render, source, warning: warning || render.warning || null });
  } catch (error) {
    if (source !== 'scan-fallback') {
      try {
        warning = `模型分析失败：${String(error?.message || error).slice(0, 300)}`;
        if (await fallbackReference(ctx, snapshot, warning)) return;
        const fallback = await fallbackArchitecture(ctx, snapshot);
        await finishReady(ctx, { ...fallback, warning });
        return;
      } catch (fallbackError) {
        await failJob(ctx, `${error?.message || error}；回退扫描图也失败：${fallbackError?.message || fallbackError}`);
        return;
      }
    }
    await failJob(ctx, error);
  }
}

async function runDrilldown(ctx, snapshot, llm, modelSelection, nodeId) {
  try {
    await beginStage(ctx, 'context', '读取主架构与节点上下文', 8);
    const main = await readArchifyArtifact(ctx.project, { version: ctx.version });
    if (!main.available) throw new Error('主架构图尚未生成，无法下钻');
    const context = await buildDrilldownContext({
      project: ctx.project,
      snapshot,
      artifact: main,
      nodeId,
      options: ctx.options || {},
    });
    await save(ctx, { context: context.stats, nodeLabel: context.node?.label || nodeId });
    await endStage(ctx);

    const selection = ctx.selection || await resolveSelection(llm, modelSelection);
    await save(ctx, { model: modelMeta(selection) });
    if (!llm || !selection) throw new Error('模型不可用，无法生成下钻子架构与详情');

    const prompt = await buildDrilldownPrompt({ project: ctx.project, context, customPrompt: ctx.options?.customPrompt || '' });
    await beginStage(ctx, 'model', 'DSH 模型分析下钻节点', 20);
    let draft = await draftArchitecture({
      llm,
      modelSelection: selection,
      prompt,
      timeoutMs: ctx.options?.modelTimeoutMs || 300_000,
      maxTokens: ctx.options?.maxTokens || 32_000,
    });
    ctx.status.attempts = (ctx.status.attempts || 0) + 1;
    await save(ctx, {
      attempts: ctx.status.attempts,
      model: { ...(modelMeta(selection) || {}), durationMs: draft.meta?.durationMs ?? null, status: draft.meta?.status || null },
      warning: draft.ok ? null : draft.error,
    });
    await endStage(ctx, draft.ok, draft.ok ? null : draft.error);
    if (!draft.ok) throw new Error(draft.error || '模型没有返回下钻结果');

    const repository = await repositoryMeta(ctx.project, snapshot);
    let candidate = ensureCandidateLayout(ensureMeta(sanitizeCandidate(draft.candidate, ctx.project, repository), ctx.project, context.node));
    if (!candidate?.components?.length) throw new Error('下钻 candidate 为空');
    const paths = drilldownArtifactPaths(ctx.project, ctx.version, nodeId);

    await beginStage(ctx, 'render', 'Archify 渲染下钻子图', 80);
    let render = await renderCandidateAt({
      dir: paths.nodeDir,
      project: ctx.project,
      candidate,
      quality: QUALITY,
      repoRoot: true,
    });
    await endStage(ctx, render.ok, render.error);

    let repairs = 0;
    while (!render.ok && repairs < 2) {
      repairs += 1;
      await beginStage(ctx, `repair-${repairs}`, `模型修复下钻布局（${repairs}/2）`, 82 + repairs * 3);
      const extra = [
        `上一次 Archify 渲染失败：${render.error}`,
        '请只输出修正后的完整 JSON（candidate + detail）。保留事实与来源，优先减少重叠、修正字段。',
        '上一版 candidate：',
        JSON.stringify(candidate).slice(0, 10_000),
      ].join('\n');
      const repaired = await draftArchitecture({
        llm,
        modelSelection: selection,
        prompt,
        extra,
        timeoutMs: ctx.options?.modelTimeoutMs || 300_000,
        maxTokens: ctx.options?.maxTokens || 32_000,
      });
      ctx.status.attempts = (ctx.status.attempts || 0) + 1;
      await save(ctx, { attempts: ctx.status.attempts });
      if (!repaired.ok) {
        await endStage(ctx, false, repaired.error);
        throw new Error(repaired.error || '下钻修复失败');
      }
      candidate = ensureCandidateLayout(ensureMeta(sanitizeCandidate(repaired.candidate, ctx.project, repository), ctx.project, context.node));
      render = await renderCandidateAt({ dir: paths.nodeDir, project: ctx.project, candidate, quality: QUALITY, repoRoot: true });
      await endStage(ctx, render.ok, render.error);
    }
    if (!render.ok) throw new Error(render.error || '下钻子图渲染失败');

    const detail = sanitizeDetail(draft.detail, ctx.project, repository);
    await writeJson(paths.detail, detail);

    await endStage(ctx);
    const status = await save(ctx, {
      status: 'ready',
      stage: 'ready',
      stageLabel: '完成',
      progress: 100,
      generatedAt: now(),
      finishedAt: now(),
      durationMs: durationMs(ctx.status.startedAt),
      source: 'archify+model',
      warning: render.warning || null,
      componentCount: render.componentCount,
      connectionCount: render.connectionCount,
      htmlPath: render.htmlPath,
      detailPath: paths.detail,
      nodeLabel: context.node?.label || nodeId,
      nodeId: paths.nodeId,
    });
    return status;
  } catch (error) {
    await failJob(ctx, error);
  }
}

function sanitizeDetail(detail, project, repository) {
  const clean = detail && typeof detail === 'object' ? detail : {};
  const text = (value, limit = 500) => (typeof value === 'string' ? value.slice(0, limit) : '');
  const strings = (value, limit = 8) => (Array.isArray(value) ? value.filter((item) => typeof item === 'string').slice(0, limit).map((item) => item.slice(0, 500)) : []);
  const evidence = [];
  for (const item of Array.isArray(clean.evidence) ? clean.evidence.slice(0, 12) : []) {
    const rel = String(item?.path || '').replace(/\\/g, '/');
    if (!rel || !existsSync(path.join(project.path, rel))) continue;
    const line = Number(item.line) || null;
    const end = Number(item.end_line ?? item.endLine) || null;
    let href = null;
    if (repository?.url) {
      const base = repository.url.replace(/\.git$/i, '');
      href = `${base}/blob/${repository.revision || 'HEAD'}/${rel}${line ? `#L${line}${end ? `-${end}` : ''}` : ''}`;
    }
    evidence.push({ path: rel, line, endLine: end, label: text(item.label, 100), href });
  }
  return {
    summary: text(clean.summary, 600),
    responsibilities: strings(clean.responsibilities, 10),
    entrypoints: (Array.isArray(clean.entrypoints) ? clean.entrypoints : []).slice(0, 20).map((item) => ({
      method: text(item?.method, 12),
      path: text(item?.path, 240),
      auth: text(item?.auth, 40),
    })).filter((item) => item.path),
    data: (Array.isArray(clean.data) ? clean.data : []).slice(0, 12).map((item) => ({ name: text(item?.name, 120), tech: text(item?.tech, 120) })).filter((item) => item.name),
    dependencies: (Array.isArray(clean.dependencies) ? clean.dependencies : []).slice(0, 20).map((item) => ({
      name: text(item?.name, 120),
      direction: /upstream/i.test(String(item?.direction)) ? 'upstream' : 'downstream',
      label: text(item?.label, 160),
    })).filter((item) => item.name),
    risks: strings(clean.risks, 10),
    evidence,
    generatedAt: now(),
  };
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
    await save(ctx, { status: 'queued', stage: 'queued', stageLabel: '排队' });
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

export async function startDrilldownJob({ project, snapshot, llm, modelSelection = null, nodeId, options = {} }) {
  const version = normalizeVersion(options.version || snapshot?.version);
  const safeNode = String(nodeId || '').trim();
  if (!safeNode) throw new Error('nodeId_required');
  const paths = drilldownArtifactPaths(project, version, safeNode);
  const key = jobKey('drilldown', project.id, version, safeNode);
  if (active.has(key) || isJobActive(key)) {
    const status = (await readJson(paths.nodeStatus)) || { version, nodeId: safeNode, status: 'queued', stage: 'queued', stageLabel: '排队', startedAt: now(), progress: 0 };
    return { key, started: false, status };
  }
  await mkdir(paths.nodeDir, { recursive: true });
  const selection = await resolveSelection(llm, modelSelection);
  const ctx = createJob({
    kind: 'drilldown',
    project,
    version,
    nodeId: safeNode,
    selection,
    statusPath: paths.nodeStatus,
    dir: paths.nodeDir,
  });
  ctx.options = options;
  ctx.snapshot = snapshot;
  markJobActive(key, { startedAt: Date.now() });
  active.set(key, ctx);
  try {
    await save(ctx, { status: 'queued', stage: 'queued', stageLabel: '排队' });
  } catch (error) {
    active.delete(key);
    markJobDone(key);
    throw error;
  }
  const promise = runDrilldown(ctx, snapshot, llm, modelSelection, safeNode)
    .catch(async (error) => { await failJob(ctx, error); })
    .finally(() => { active.delete(key); markJobDone(key); });
  ctx.promise = promise;
  return { key, started: true, status: ctx.status, promise };
}

export function getJobPromise(key) {
  return active.get(key)?.promise || null;
}
