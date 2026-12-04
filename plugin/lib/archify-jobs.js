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
import { architectureArtifactPaths, drilldownArtifactPaths, readArchifyArtifact, readDrilldownArtifact } from './archify.js';
import { buildArchitectureContext, buildDrilldownContext } from './archify-context.js';
import { buildArchitecturePrompt, buildDrilldownPrompt } from './archify-prompt.js';
import { draftArchitecture } from './archify-model.js';
import {
  applyLayeredLayout,
  ensureCandidateLayout,
  renderCandidateArtifact,
  renderCandidateAt,
  repositoryMeta,
  sanitizeCandidate,
} from './portrait.js';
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

function isSchemaFailure(message) {
  const text = String(message || '');
  return /schema validation failed/i.test(text)
    || /additional properties|allowed values/i.test(text)
    || /\/(?:meta|cards|components|connections|boundaries|legend|views)\b[^\n]*(?:must|required|invalid)/i.test(text);
}

function candidateStats(candidate) {
  return {
    components: Array.isArray(candidate?.components) ? candidate.components.length : 0,
    connections: Array.isArray(candidate?.connections) ? candidate.connections.length : 0,
    cards: Array.isArray(candidate?.cards) ? candidate.cards.length : 0,
    sources: Array.isArray(candidate?.components) ? candidate.components.reduce((count, item) => count + (item.sources?.length || 0), 0) : 0,
  };
}

async function markReactUnavailable(ctx, error, kind) {
  const message = String(error || 'agent service unavailable').replace(/\n?known global tools:[\s\S]*/i, '').slice(0, 600);
  ctx.status.warning = kind === 'drilldown'
    ? `真正的 DSH ReAct 不可用，已回退到一次性下钻流程：${message}`
    : `真正的 DSH ReAct 不可用，已回退到一次性模型流程：${message}`;
  ctx.logger?.warn?.('ArcVista ReAct %s fallback: %s', kind, message);
  await beginStage(ctx, 'react-check', 'DSH ReAct 可用性检查', 10, {
    note: '检查 Host 是否提供 agents/tools 服务，以及 scoped Agent 是否能注册 Archify 工具。',
    input: 'agents.create + agentCtx.tools.register',
  });
  await endStage(ctx, false, message, {
    output: `ReAct 不可用：${message} · 已回退到${kind === 'drilldown' ? '一次性下钻' : '一次性模型'}流程`,
  });
}

function configureAgentTools(agentTools, tool, toolName, systemText = '', systemPrompt = null) {
  if (!agentTools?.register) throw new Error('DSH Agent 没有 tools 服务，无法注册 Archify 工具。');
  let globalNames = [];
  try {
    globalNames = (agentTools.schemas?.() || []).map((schema) => schema.name).filter((name) => name !== toolName && name !== 'run_code');
  } catch {
    globalNames = [];
  }
  if (typeof agentTools.guard === 'function') {
    agentTools.guard((exec) => exec.name === toolName ? undefined : `ArcVista ReAct 只允许调用 ${toolName}`);
  }
  if (systemText && systemPrompt?.section) {
    systemPrompt.section({ name: 'arcvista-react-authoring', order: 500, text: systemText });
  }
  if (globalNames.length && typeof agentTools.restrict === 'function') {
    try { agentTools.restrict({ deny: globalNames }); } catch { /* guard still blocks non-ArcVista calls */ }
  }
  agentTools.register(tool);
}

async function runArchitectureReact(ctx, snapshot, llm, modelSelection, { context, prompt, selection, repository }) {
  if (process.env.ARCVISTA_REACT === '0') return { handled: false };
  const runtime = typeof llm?.react === 'function' ? llm.react() : null;
  if (!runtime?.agents || typeof runtime.agents.create !== 'function') return { handled: false };

  const maxCalls = 6;
  const budgetMs = Math.max(60_000, Number(ctx.options?.modelTimeoutMs) || 900_000);
  const deadline = Date.now() + budgetMs;
  let calls = 0;
  let lastSuccess = null;
  let lastError = '';
  let handle = null;
  let timeoutTimer = null;

  const toolName = 'archify_render_candidate';
  const tool = {
    name: toolName,
    description: 'Validate and render one complete Archify architecture candidate. Returns compact schema/layout diagnostics; call again with a revised candidate until ok=true, then stop.',
    parameters: {
      type: 'object',
      properties: {
        candidate: { type: 'object', description: 'A complete Archify architecture candidate JSON object.' },
      },
      required: ['candidate'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value).slice(0, 6000) }],
    },
    async execute(args) {
      calls += 1;
      if (calls > maxCalls) return { ok: false, error: 'tool_call_budget_exhausted', message: `最多调用 ${maxCalls} 次 ${toolName}` };
      if (Date.now() >= deadline) return { ok: false, error: 'react_timeout', message: 'ReAct 总时长已用完' };
      if (lastSuccess) return { ok: true, alreadyReady: true, message: '当前 candidate 已经渲染成功，不需要再调用工具。' };
      const raw = args?.candidate;
      if (!raw || typeof raw !== 'object' || !Array.isArray(raw.components)) {
        return { ok: false, error: 'candidate_invalid', message: 'candidate 必须包含 components 数组。' };
      }
      let copy;
      try {
        copy = JSON.parse(JSON.stringify(raw));
      } catch {
        return { ok: false, error: 'candidate_unserializable', message: 'candidate 必须是可序列化 JSON。' };
      }
      const candidate = ensureCandidateLayout(ensureMeta(sanitizeCandidate(copy, ctx.project, repository), ctx.project), { force: true });
      if (!candidate?.components?.length) return { ok: false, error: 'candidate_empty', message: 'candidate.components 为空。' };
      const stats = candidateStats(candidate);
      await beginStage(ctx, `react-${calls}`, `Archify 渲染与校验（ReAct ${calls}）`, Math.min(94, 22 + calls * 8), {
        note: '模型调用 Archify 工具；插件清理 candidate、强制分层布局并运行 Archify 校验。',
        input: `${stats.components} 组件 / ${stats.connections} 关系 / ${stats.cards} 卡片 · 剩余 ${Math.max(0, Math.round((deadline - Date.now()) / 1000))}s`,
      });
      let render;
      try {
        render = await renderCandidateArtifact({ project: ctx.project, candidate, version: ctx.version, quality: QUALITY, repoRoot: true });
      } catch (error) {
        lastError = String(error?.message || error);
        await endStage(ctx, false, lastError, { output: `Archify 调用异常：${lastError}` });
        return { ok: false, error: lastError };
      }
      if (render.ok) {
        lastSuccess = { candidate, render };
        await endStage(ctx, true, null, { output: `渲染通过 · ${render.componentCount} 组件 / ${render.connectionCount} 关系 · architecture.html 已生成` });
        return { ok: true, componentCount: render.componentCount, connectionCount: render.connectionCount, mode: render.mode || (stats.sources ? 'finalize' : 'deliver') };
      }
      lastError = render.error || 'Archify 校验未通过';
      await endStage(ctx, false, lastError, { output: `校验未通过，未生成 HTML：${lastError}` });
      return { ok: false, error: lastError, components: stats.components, connections: stats.connections };
    },
  };

  const reactPrompt = [
    prompt.user,
    '# ReAct 工具使用',
    `你有且只有一个工具：${toolName}。`,
    '每次修改 candidate 后必须调用它，让 Archify 做 schema、布局、路由和几何校验。',
    '不要直接输出 candidate JSON 作为最终答案；工具返回 ok=true 后停止调用，并简要说明已完成。',
    '工具返回诊断时，只修改相关节点/连接/标签；保留事实、来源和关系方向。',
    `最多 ${maxCalls} 次工具调用，总时长约 ${Math.round(budgetMs / 1000)} 秒。`,
  ].join('\n\n');

  const promptChars = reactPrompt.length;
  try {
    handle = await runtime.agents.create({
      sessionId: `arcvista-arch-${String(ctx.project.id).replace(/[^a-zA-Z0-9_-]/g, '-')}-${String(ctx.version).replace(/[^a-zA-Z0-9_-]/g, '-')}-${Date.now()}`,
      agentOptions: {
        provider: selection.provider,
        model: selection.model,
        ...(selection.reasoningEffort ? { reasoningEffort: selection.reasoningEffort } : {}),
        maxTokens: Math.min(Number(ctx.options?.maxTokens) || 262_144, 65_536),
      },
      setup(agentCtx) {
        const agentTools = agentCtx?.tools || (typeof agentCtx?.get === 'function' ? agentCtx.get('tools') : null);
        const systemPrompt = agentCtx.systemPrompt || (typeof agentCtx.get === 'function' ? agentCtx.get('systemPrompt') : null);
        configureAgentTools(agentTools, tool, toolName, prompt.system, systemPrompt);
      },
    });
  } catch (error) {
    return { handled: false, unavailable: true, error: String(error?.message || error) };
  }

  await beginStage(ctx, 'model', 'DSH Agent 分析（ReAct）', 18, {
    note: 'DSH Agent 自己决定何时调用 Archify 工具、如何根据诊断修改 candidate；插件只提供受控工具和总时长上限。',
    input: `${selection.provider} / ${selection.model} · prompt ${promptChars} 字符 · 工具 ${toolName} · 最多 ${maxCalls} 次 · 预算 ${Math.round(budgetMs / 1000)}s`,
  });

  try {
    await handle.agent.followup({ content: [{ type: 'text', text: reactPrompt }], source: { kind: 'arcvista' } });
    await Promise.race([
      handle.agent.whenIdle(),
      new Promise((_, reject) => {
        timeoutTimer = setTimeout(() => reject(new Error('ReAct 总时长已用完')), Math.max(1000, deadline - Date.now()));
      }),
    ]);
    if (lastSuccess) {
      await beginStage(ctx, 'react-done', 'ReAct 完成', 96, {
        note: 'Agent 已调用 Archify 并得到可渲染结果；插件收尾并写入版本状态。',
        input: `${calls} 次工具调用 · ${lastSuccess.render.componentCount} 组件 / ${lastSuccess.render.connectionCount} 关系`,
      });
      await endStage(ctx, true, null, { output: 'candidate 已通过 Archify 校验，architecture.html 已生成。' });
      await finishReady(ctx, { candidate: lastSuccess.candidate, render: lastSuccess.render, source: 'archify+react' });
      return { handled: true };
    }
    const message = lastError || 'DSH Agent 没有返回可渲染的 candidate（可能没有调用 Archify 工具）。';
    await endStage(ctx, false, message, { output: `${calls} 次工具调用，未得到 ok=true。` });
    throw new Error(`ReAct 未完成：${message}`);
  } catch (error) {
    const message = String(error?.message || error);
    if (/总时长已用完/.test(message)) {
      try { await handle.agent.cancel({ kind: 'user' }); } catch { /* best effort */ }
    }
    throw error;
  } finally {
    if (timeoutTimer) clearTimeout(timeoutTimer);
    try { await handle.dispose(); } catch { /* best effort */ }
  }
}

async function runArchitecture(ctx, snapshot, llm, modelSelection) {
  let candidate = null;
  let render = null;
  const modelBudgetMs = Math.max(60_000, Number(ctx.options?.modelTimeoutMs) || 900_000);
  const repairDeadline = Date.now() + modelBudgetMs;
  const maxRepairs = 4;
  try {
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
    if (!llm || typeof llm.stream !== 'function') {
      throw new Error('DSH LLM 服务不可用：插件宿主没有拿到 llm 服务。');
    }
    if (!selection) {
      throw new Error('DSH 没有选中的默认模型，且本次没有显式指定模型。请在 ArcVista 设置的“模型”里选择一个模型。');
    }

    const repository = await repositoryMeta(ctx.project, snapshot);
    const prompt = await buildArchitecturePrompt({
      project: ctx.project,
      context,
      customPrompt: ctx.options?.customPrompt || '',
    });
    let reactResult = null;
    try {
      reactResult = await runArchitectureReact(ctx, snapshot, llm, modelSelection, { context, prompt, selection, repository });
    } catch (error) {
      reactResult = { failed: true, error: String(error?.message || error) };
    }
    if (reactResult?.handled) return;
    const fallbackWarning = reactResult?.unavailable
      ? `真正的 DSH ReAct 不可用，已回退到一次性模型流程：${reactResult.error || 'agent service unavailable'}`
      : reactResult?.failed
        ? `DSH ReAct 未完成，已回退到一次性模型流程：${reactResult.error || 'agent did not finish'}`
        : null;
    if (fallbackWarning) {
      ctx.status.warning = fallbackWarning;
      if (reactResult?.unavailable) await markReactUnavailable(ctx, reactResult.error, 'architecture');
    }
    const promptChars = (prompt?.system?.length || 0) + (prompt?.user?.length || 0);
    await beginStage(ctx, 'model', 'DSH 模型分析', 18, {
      note: 'DSH 模型按 Archify schema 生成候选 JSON；模型只产出 candidate，不直接画图。',
      input: `${selection.provider} / ${selection.model} · prompt ${promptChars} 字符 · maxTokens ${ctx.options?.maxTokens || 262_144} · 超时 ${Math.round((ctx.options?.modelTimeoutMs || 900_000) / 1000)}s`,
    });
    const draft = await draftArchitecture({
      llm,
      modelSelection: selection,
      prompt,
      timeoutMs: Math.max(30_000, Math.min(modelBudgetMs, repairDeadline - Date.now())),
      maxTokens: ctx.options?.maxTokens || 262_144,
    });
    ctx.status.attempts = (ctx.status.attempts || 0) + 1;
    if (!draft.ok && draft.raw) {
      await writeFile(path.join(ctx.dir, 'model-output.txt'), draft.raw, 'utf8').catch(() => {});
    }
    await save(ctx, {
      attempts: ctx.status.attempts,
      model: { ...(modelMeta(selection) || {}), durationMs: draft.meta?.durationMs ?? null, status: draft.meta?.status || null },
      warning: draft.ok ? fallbackWarning : draft.error,
    });
    const draftStats = candidateStats(draft.candidate);
    await endStage(ctx, draft.ok, draft.ok ? null : draft.error, draft.ok
      ? { output: `candidate ${draftStats.components} 组件 / ${draftStats.connections} 关系 / ${draftStats.cards} 卡片 · 模型输出 ${draft.meta?.chars || 0} 字符 · ${draft.meta?.durationMs || 0}ms` }
      : { output: `未返回可用 candidate：${draft.error || '未知错误'}${draft.meta?.chars ? ` · 模型输出 ${draft.meta.chars} 字符` : ''}` });
    if (!draft.ok) throw new Error(`模型调用失败：${draft.error || '没有返回 candidate'}`);

    candidate = draft.candidate;
    candidate = ensureCandidateLayout(ensureMeta(sanitizeCandidate(candidate, ctx.project, repository), ctx.project), { force: true });
    if (!candidate?.components?.length) throw new Error('模型返回的 candidate.components 为空。');

    const renderInput = candidateStats(candidate);
    const renderMode = renderInput.sources ? 'finalize' : 'deliver';
    await beginStage(ctx, 'render', 'Archify 渲染与校验', 78, {
      note: 'Archify 先做 schema 校验，再做布局、连线路由和几何校验；全部通过才写出 architecture.html。',
      input: `candidate ${renderInput.components} 组件 / ${renderInput.connections} 关系 / ${renderInput.cards} 卡片 · 来源 ${renderInput.sources} · ${renderMode} · quality ${QUALITY}`,
    });
    render = await renderCandidateArtifact({ project: ctx.project, candidate, version: ctx.version, quality: QUALITY, repoRoot: true });
    await endStage(ctx, render.ok, render.error, render.ok
      ? { output: `schema / 布局 / 路由 / 几何校验通过 · 已生成 architecture.html · ${render.componentCount} 组件 / ${render.connectionCount} 关系` }
      : { output: `校验未通过，未生成 HTML：${render.error}` });

    if (!render.ok && isSchemaFailure(render.error)) {
      throw new Error(`Archify schema 校验失败，已停止布局重试：${render.error}`);
    }

    if (!render.ok) {
      await beginStage(ctx, 'autoroute', 'Archify 自动重排布局', 82, {
        note: '不调用模型。删除模型手工写的连线路由，按客户端/网关/服务/外部/数据分层重新计算 pos/size，再交给 Archify 自动路由。',
        input: `渲染错误：${render.error} · candidate ${candidateStats(candidate).components} 组件 / ${candidateStats(candidate).connections} 关系`,
      });
      for (const connection of candidate.connections || []) {
        delete connection.fromSide;
        delete connection.toSide;
        delete connection.route;
        delete connection.via;
        delete connection.waypoints;
      }
      applyLayeredLayout(candidate.components);
      render = await renderCandidateArtifact({ project: ctx.project, candidate, version: ctx.version, quality: QUALITY, repoRoot: true });
      await endStage(ctx, render.ok, render.error, {
        output: `已按 6/4 列分层重排 ${candidateStats(candidate).components} 个组件并清空手工路由 · 重新渲染${render.ok ? '通过' : `仍失败：${render.error}`}`,
      });
    }

    const renderFailure = render.error;
    let repairs = 0;
    while (!render.ok && repairs < maxRepairs) {
      const remainingMs = repairDeadline - Date.now();
      if (remainingMs < 15_000) break;
      repairs += 1;
      const beforeRepair = candidateStats(candidate);
      await beginStage(ctx, `repair-${repairs}`, `模型修复布局（${repairs}/${maxRepairs}）`, Math.min(94, 80 + repairs * 3), {
        note: '把校验错误和当前 candidate 发给 DSH 模型，只让它修布局/字段，不再附带完整项目上下文。',
        input: `第 ${repairs} 次修复 · ${beforeRepair.components} 组件 / ${beforeRepair.connections} 关系 · 剩余 ${Math.round(remainingMs / 1000)}s · 错误：${render.error}`,
      });
      const repairPrompt = {
        system: '你是 Archify 架构图布局修复器。只输出修正后的 architecture candidate JSON，不要解释。',
        user: [
          `Archify 校验失败：${render.error}`,
          '只修复布局/字段问题，保留组件事实与来源，不引用任何已有图。',
          '删除 fromSide/toSide/route/via；组件保持 12-18 个、关系 18-28 条；基础设施合并为平台节点；按客户端/网关/服务/平台分层设置 pos/size；减少非主干连接，不要删除关键服务。',
          '上一版 candidate：',
          JSON.stringify(candidate).slice(0, 16_000),
        ].join('\n'),
      };
      const repaired = await draftArchitecture({
        llm,
        modelSelection: selection,
        prompt: repairPrompt,
        timeoutMs: Math.max(10_000, Math.min(remainingMs, 300_000)),
        maxTokens: Math.min(ctx.options?.maxTokens || 32_768, 32_768),
      });
      ctx.status.attempts = (ctx.status.attempts || 0) + 1;
      await save(ctx, { attempts: ctx.status.attempts });
      if (!repaired.ok) {
        await endStage(ctx, false, repaired.error, { output: `模型没有返回可用 candidate：${repaired.error || '未知错误'}` });
        throw new Error(`Archify 渲染失败：${renderFailure}；模型修复失败：${repaired.error || '没有返回 candidate'}`);
      }
      candidate = ensureCandidateLayout(ensureMeta(sanitizeCandidate(repaired.candidate, ctx.project, repository), ctx.project), { force: true });
      const afterRepair = candidateStats(candidate);
      render = await renderCandidateArtifact({ project: ctx.project, candidate, version: ctx.version, quality: QUALITY, repoRoot: true });
      await endStage(ctx, render.ok, render.error, {
        output: `模型返回 ${afterRepair.components} 组件 / ${afterRepair.connections} 关系（修复前 ${beforeRepair.components}/${beforeRepair.connections}）· 重新渲染${render.ok ? '通过' : `失败：${render.error}`}`,
      });
    }
    if (!render.ok) {
      const timedOut = Date.now() >= repairDeadline - 15_000;
      throw new Error(`Archify 渲染失败：${render.error || '布局校验未通过'}${timedOut ? '；模型修复总时长已用完' : ''}`);
    }

    await finishReady(ctx, { candidate, render, source: 'archify+model', warning: fallbackWarning || render.warning || null });
  } catch (error) {
    await failJob(ctx, String(error?.message || error).slice(0, 800));
  }
}

async function runDrilldownReact(ctx, snapshot, llm, modelSelection, { context, prompt, selection, repository, nodeId, nodePath, paths }) {
  if (process.env.ARCVISTA_REACT === '0') return { handled: false };
  const runtime = typeof llm?.react === 'function' ? llm.react() : null;
  if (!runtime?.agents || typeof runtime.agents.create !== 'function') return { handled: false };

  const maxCalls = 6;
  const budgetMs = Math.max(60_000, Number(ctx.options?.modelTimeoutMs) || 900_000);
  const deadline = Date.now() + budgetMs;
  let calls = 0;
  let lastSuccess = null;
  let lastError = '';
  let handle = null;
  let timeoutTimer = null;
  const toolName = 'archify_render_drilldown';

  const tool = {
    name: toolName,
    description: 'Validate and render one complete Archify drilldown candidate and its node detail. Returns compact diagnostics; call again with a revised candidate/detail until ok=true, then stop.',
    parameters: {
      type: 'object',
      properties: {
        candidate: { type: 'object', description: 'A complete Archify architecture candidate for the drilldown node.' },
        detail: { type: 'object', description: 'The matching node detail object.' },
      },
      required: ['candidate', 'detail'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value).slice(0, 6000) }],
    },
    async execute(args) {
      calls += 1;
      if (calls > maxCalls) return { ok: false, error: 'tool_call_budget_exhausted', message: `最多调用 ${maxCalls} 次 ${toolName}` };
      if (Date.now() >= deadline) return { ok: false, error: 'react_timeout', message: 'ReAct 总时长已用完' };
      if (lastSuccess) return { ok: true, alreadyReady: true, message: '当前下钻 candidate 已经渲染成功，不需要再调用工具。' };
      const raw = args?.candidate;
      if (!raw || typeof raw !== 'object' || !Array.isArray(raw.components)) {
        return { ok: false, error: 'candidate_invalid', message: 'candidate 必须包含 components 数组。' };
      }
      let candidateCopy;
      let detailCopy;
      try {
        candidateCopy = JSON.parse(JSON.stringify(raw));
        detailCopy = args?.detail && typeof args.detail === 'object' ? JSON.parse(JSON.stringify(args.detail)) : {};
      } catch {
        return { ok: false, error: 'candidate_unserializable', message: 'candidate/detail 必须是可序列化 JSON。' };
      }
      const candidate = ensureCandidateLayout(ensureMeta(sanitizeCandidate(candidateCopy, ctx.project, repository), ctx.project, context.node), { force: true });
      if (!candidate?.components?.length) return { ok: false, error: 'candidate_empty', message: 'candidate.components 为空。' };
      const stats = candidateStats(candidate);
      await beginStage(ctx, `react-${calls}`, `Archify 下钻渲染与校验（ReAct ${calls}）`, Math.min(94, 24 + calls * 8), {
        note: '模型调用 Archify 下钻工具；插件清理 candidate/detail、强制分层布局并渲染子图。',
        input: `${stats.components} 组件 / ${stats.connections} 关系 · 子图 ${context.node?.label || nodeId} · 剩余 ${Math.max(0, Math.round((deadline - Date.now()) / 1000))}s`,
      });
      let render;
      try {
        render = await renderCandidateAt({
          dir: paths.nodeDir,
          project: ctx.project,
          candidate,
          quality: QUALITY,
          repoRoot: true,
        });
      } catch (error) {
        lastError = String(error?.message || error);
        await endStage(ctx, false, lastError, { output: `Archify 调用异常：${lastError}` });
        return { ok: false, error: lastError };
      }
      if (render.ok) {
        const detail = sanitizeDetail(detailCopy, ctx.project, repository);
        lastSuccess = { candidate, render, detail };
        await endStage(ctx, true, null, { output: `子图渲染通过 · ${render.componentCount} 组件 / ${render.connectionCount} 关系 · detail 已就绪` });
        return { ok: true, componentCount: render.componentCount, connectionCount: render.connectionCount };
      }
      lastError = render.error || 'Archify 下钻校验未通过';
      await endStage(ctx, false, lastError, { output: `子图校验未通过：${lastError}` });
      return { ok: false, error: lastError, components: stats.components, connections: stats.connections };
    },
  };

  const reactPrompt = [
    prompt.user,
    '# ReAct 工具使用',
    `你有且只有一个工具：${toolName}。`,
    '每次修改 candidate 或 detail 后必须调用它，让 Archify 校验子图并接受 detail。',
    '不要直接输出 candidate JSON 作为最终答案；工具返回 ok=true 后停止调用。',
    '工具返回诊断时只修改相关节点/连接/标签，保留事实、来源、关系方向与 detail 证据。',
    `最多 ${maxCalls} 次工具调用，总时长约 ${Math.round(budgetMs / 1000)} 秒。`,
  ].join('\n\n');

  try {
    handle = await runtime.agents.create({
      sessionId: `arcvista-drill-${String(ctx.project.id).replace(/[^a-zA-Z0-9_-]/g, '-')}-${String(ctx.version).replace(/[^a-zA-Z0-9_-]/g, '-')}-${Date.now()}`,
      agentOptions: {
        provider: selection.provider,
        model: selection.model,
        ...(selection.reasoningEffort ? { reasoningEffort: selection.reasoningEffort } : {}),
        maxTokens: Math.min(Number(ctx.options?.maxTokens) || 262_144, 65_536),
      },
      setup(agentCtx) {
        const agentTools = agentCtx?.tools || (typeof agentCtx?.get === 'function' ? agentCtx.get('tools') : null);
        const systemPrompt = agentCtx.systemPrompt || (typeof agentCtx.get === 'function' ? agentCtx.get('systemPrompt') : null);
        configureAgentTools(agentTools, tool, toolName, prompt.system, systemPrompt);
      },
    });
  } catch (error) {
    return { handled: false, unavailable: true, error: String(error?.message || error) };
  }

  await beginStage(ctx, 'model', 'DSH Agent 分析下钻（ReAct）', 20, {
    note: 'DSH Agent 自己决定何时调用 Archify 下钻工具、如何根据诊断修改子图与 detail；插件只提供受控工具和总时长上限。',
    input: `${selection.provider} / ${selection.model} · prompt ${reactPrompt.length} 字符 · 工具 ${toolName} · 最多 ${maxCalls} 次 · 预算 ${Math.round(budgetMs / 1000)}s`,
  });

  try {
    await handle.agent.followup({ content: [{ type: 'text', text: reactPrompt }], source: { kind: 'arcvista' } });
    await Promise.race([
      handle.agent.whenIdle(),
      new Promise((_, reject) => {
        timeoutTimer = setTimeout(() => reject(new Error('ReAct 总时长已用完')), Math.max(1000, deadline - Date.now()));
      }),
    ]);
    if (lastSuccess) {
      await beginStage(ctx, 'react-done', 'ReAct 完成', 96, {
        note: 'Agent 已生成可渲染的下钻子图与 detail；插件写入版本状态。',
        input: `${calls} 次工具调用 · ${lastSuccess.render.componentCount} 组件 / ${lastSuccess.render.connectionCount} 关系`,
      });
      await endStage(ctx, true, null, { output: 'candidate 与 detail 已通过 Archify 下钻校验。' });
      await writeJson(paths.detail, lastSuccess.detail);
      const status = await save(ctx, {
        status: 'ready',
        stage: 'ready',
        stageLabel: '完成',
        progress: 100,
        generatedAt: now(),
        finishedAt: now(),
        durationMs: durationMs(ctx.status.startedAt),
        source: 'archify+react',
        warning: lastSuccess.render.warning || null,
        componentCount: lastSuccess.render.componentCount,
        connectionCount: lastSuccess.render.connectionCount,
        htmlPath: lastSuccess.render.htmlPath,
        detailPath: paths.detail,
        nodeLabel: context.node?.label || nodeId,
        nodeId: paths.nodeId,
      });
      return { handled: true, status };
    }
    const message = lastError || 'DSH Agent 没有返回可渲染的下钻 candidate（可能没有调用 Archify 工具）。';
    await endStage(ctx, false, message, { output: `${calls} 次工具调用，未得到 ok=true。` });
    throw new Error(`ReAct 下钻未完成：${message}`);
  } catch (error) {
    if (/总时长已用完/.test(String(error?.message || error))) {
      try { await handle.agent.cancel({ kind: 'user' }); } catch { /* best effort */ }
    }
    throw error;
  } finally {
    if (timeoutTimer) clearTimeout(timeoutTimer);
    try { await handle.dispose(); } catch { /* best effort */ }
  }
}

async function runDrilldown(ctx, snapshot, llm, modelSelection, nodeId, nodePath = []) {
  try {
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
    if (!llm || !selection) throw new Error('模型不可用，无法生成下钻子架构与详情');

    const repository = await repositoryMeta(ctx.project, snapshot);
    const paths = drilldownArtifactPaths(ctx.project, ctx.version, nodeId, nodePath);
    const prompt = await buildDrilldownPrompt({ project: ctx.project, context, customPrompt: ctx.options?.customPrompt || '' });
    let reactResult = null;
    try {
      reactResult = await runDrilldownReact(ctx, snapshot, llm, modelSelection, { context, prompt, selection, repository, nodeId, nodePath, paths });
    } catch (error) {
      reactResult = { failed: true, error: String(error?.message || error) };
    }
    if (reactResult?.handled) return reactResult.status;
    const fallbackWarning = reactResult?.unavailable
      ? `真正的 DSH ReAct 不可用，已回退到一次性下钻流程：${reactResult.error || 'agent service unavailable'}`
      : reactResult?.failed
        ? `DSH ReAct 下钻未完成，已回退到一次性流程：${reactResult.error || 'agent did not finish'}`
        : null;
    if (fallbackWarning) {
      ctx.status.warning = fallbackWarning;
      if (reactResult?.unavailable) await markReactUnavailable(ctx, reactResult.error, 'drilldown');
    }
    await beginStage(ctx, 'model', 'DSH 模型分析下钻节点', 20);
    let draft = await draftArchitecture({
      llm,
      modelSelection: selection,
      prompt,
      timeoutMs: ctx.options?.modelTimeoutMs || 900_000,
      maxTokens: ctx.options?.maxTokens || 262_144,
    });
    ctx.status.attempts = (ctx.status.attempts || 0) + 1;
    await save(ctx, {
      attempts: ctx.status.attempts,
      model: { ...(modelMeta(selection) || {}), durationMs: draft.meta?.durationMs ?? null, status: draft.meta?.status || null },
      warning: draft.ok ? fallbackWarning : draft.error,
    });
    await endStage(ctx, draft.ok, draft.ok ? null : draft.error);
    if (!draft.ok) throw new Error(draft.error || '模型没有返回下钻结果');

    let candidate = ensureCandidateLayout(ensureMeta(sanitizeCandidate(draft.candidate, ctx.project, repository), ctx.project, context.node), { force: true });
    if (!candidate?.components?.length) throw new Error('下钻 candidate 为空');

    await beginStage(ctx, 'render', 'Archify 渲染下钻子图', 80);
    let render = await renderCandidateAt({
      dir: paths.nodeDir,
      project: ctx.project,
      candidate,
      quality: QUALITY,
      repoRoot: true,
    });
    await endStage(ctx, render.ok, render.error);

    const renderFailure = render.error;
    let repairs = 0;
    while (!render.ok && repairs < 2) {
      repairs += 1;
      await beginStage(ctx, `repair-${repairs}`, `模型修复下钻布局（${repairs}/2）`, 82 + repairs * 3);
      const repairPrompt = {
        system: '你是 Archify 子架构布局修复器。只输出修正后的 candidate JSON，不要解释。',
        user: [
          `Archify 校验失败：${render.error}`,
          '只修复布局/字段问题，保留事实与来源；优先减少重叠。',
          '删除 fromSide/toSide/route/via；组件保持 8-14 个；按分层设置 pos/size。',
          '上一版 candidate：',
          JSON.stringify(candidate).slice(0, 12_000),
        ].join('\n'),
      };
      const repaired = await draftArchitecture({
        llm,
        modelSelection: selection,
        prompt: repairPrompt,
        timeoutMs: ctx.options?.modelTimeoutMs || 900_000,
        maxTokens: Math.min(ctx.options?.maxTokens || 24_576, 24_576),
      });
      ctx.status.attempts = (ctx.status.attempts || 0) + 1;
      await save(ctx, { attempts: ctx.status.attempts });
      if (!repaired.ok) {
        await endStage(ctx, false, repaired.error);
        throw new Error(repaired.error || '下钻修复失败');
      }
      candidate = ensureCandidateLayout(ensureMeta(sanitizeCandidate(repaired.candidate, ctx.project, repository), ctx.project, context.node), { force: true });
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
      warning: fallbackWarning || render.warning || null,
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
