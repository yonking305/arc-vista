/**
 * Background jobs for the process module.
 *
 * Two long-running model tasks share this file: identifying candidate business
 * domains for a project, and generating one business flow. Live progress stays
 * in memory; every state transition is also persisted into the process store so
 * a host restart can be reported as `interrupted` instead of hanging forever.
 */
import { readSnapshots } from '../artifacts.js';
import { identifyFacts, flowFacts } from './facts.js';
import { normalizeGraph, validateGraph } from './flow.js';
import { buildFlowPrompt, buildIdentifyPrompt, sanitizeCandidates, sanitizeFlow } from './prompts.js';
import { generateWithArchify } from './archify-flow.js';
import { resolveArchifyCli } from '../archify-cli.js';

const IDENTIFY = 'identify';
const FLOW = 'flow';
const identifyJobs = new Map();
const flowJobs = new Map();

const now = () => new Date().toISOString();

function flowKey(projectId, businessId) {
  return `${projectId}::${businessId}`;
}

function elapsed(startedAt) {
  if (!startedAt) return 0;
  return Math.max(0, Date.now() - new Date(startedAt).getTime());
}

function jobView(job) {
  if (!job) return null;
  const stages = job.stages.map((stage) => ({
    ...stage,
    durationMs: stage.status === 'running' ? elapsed(stage.startedAt) : stage.durationMs,
  }));
  const current = stages[stages.length - 1] || null;
  return {
    kind: job.kind,
    generator: job.generator || 'model',
    status: job.status,
    progress: job.progress,
    stage: current?.key || job.status,
    stageLabel: current?.label || (job.status === 'queued' ? '等待开始' : ''),
    stages,
    model: job.model || null,
    error: job.error || null,
    startedAt: job.startedAt || null,
    finishedAt: job.finishedAt || null,
    durationMs: job.durationMs ?? null,
    elapsedMs: job.finishedAt ? job.durationMs || 0 : elapsed(job.startedAt),
    result: job.result || null,
  };
}

function makeJob(kind, extra = {}) {
  return {
    kind,
    generator: 'model',
    status: 'queued',
    progress: 0,
    stages: [],
    model: null,
    error: null,
    startedAt: null,
    finishedAt: null,
    durationMs: null,
    result: null,
    ...extra,
  };
}

function beginStage(job, key, label, progress) {
  job.stages.push({ key, label, status: 'running', startedAt: now(), finishedAt: null, durationMs: null, detail: null });
  job.progress = Math.max(job.progress, progress);
  return job.stages[job.stages.length - 1];
}

function endStage(job, status = 'done', detail = null, error = null) {
  const stage = job.stages[job.stages.length - 1];
  if (!stage) return;
  stage.status = status;
  stage.finishedAt = now();
  stage.durationMs = Math.max(0, new Date(stage.finishedAt).getTime() - new Date(stage.startedAt).getTime());
  if (detail) stage.detail = String(detail).slice(0, 200);
  if (error) stage.error = String(error).slice(0, 600);
}

function finish(job, status) {
  job.status = status;
  job.finishedAt = now();
  job.durationMs = job.startedAt ? Math.max(0, job.finishedAt ? new Date(job.finishedAt).getTime() - new Date(job.startedAt).getTime() : 0) : null;
  if (status === 'ready') job.progress = 100;
}

const TRUNCATION = /max[-_ ]?tokens|truncat|length/i;
const IDENTIFY_TOKEN_BUDGET = 16000;
const FLOW_TOKEN_BUDGET = 12000;
const TOKEN_CEILING = 32000;

/**
 * A model that runs out of output budget returns partial JSON. Retrying once
 * with a doubled budget is far cheaper than making the user guess a number.
 */
export async function callModelWithBudget(llm, { prompt, system, maxTokens, options, run = callModel }) {
  let budget = Number(maxTokens) || IDENTIFY_TOKEN_BUDGET;
  let result = await run(llm, { prompt, system, maxTokens: budget, options });
  let attempts = 1;
  while (!result?.ok && TRUNCATION.test(String(result?.meta?.error || '')) && budget < TOKEN_CEILING) {
    budget = Math.min(budget * 2, TOKEN_CEILING);
    result = await run(llm, { prompt, system, maxTokens: budget, options });
    attempts += 1;
  }
  // A model that answers in prose or returns an empty reply usually succeeds
  // on a second try; one retry beats making the user press 生成 again.
  if (!result?.ok && !TRUNCATION.test(String(result?.meta?.error || '')) && attempts < 2) {
    result = await run(llm, {
      prompt,
      system: `${system}\n只输出一个完整 JSON 对象，不要 markdown 代码块、不要解释或前言。`,
      maxTokens: budget,
      options,
    });
    attempts += 1;
  }
  return { result, attempts, budget };
}

async function callModel(llm, { prompt, system, maxTokens, options }) {
  if (!llm || typeof llm.callJson !== 'function') {
    return { ok: false, meta: { used: false, status: 'unavailable', provider: null, model: null, error: '当前没有可用的 DSH 模型。' } };
  }
  return llm.callJson({
    prompt,
    system,
    maxTokens,
    temperature: 0.2,
    options: {
      modelSelection: options?.modelSelection || null,
      timeoutMs: options?.modelTimeoutMs || options?.timeoutMs,
    },
  });
}

async function latestSnapshot(project) {
  const snapshots = await readSnapshots(project.path);
  return snapshots[0] || null;
}

/* ------------------------------------------------------------------ */
/* Identify                                                            */
/* ------------------------------------------------------------------ */

export async function getIdentifyState(project, store) {
  const index = await store.readIndex();
  const live = identifyJobs.get(project.id);
  const persisted = index.identify || {};
  const state = live ? jobView(live) : {
    kind: IDENTIFY,
    status: persisted.status || 'idle',
    progress: persisted.status === 'ready' ? 100 : 0,
    stage: null,
    stageLabel: null,
    stages: Array.isArray(persisted.stages) ? persisted.stages : [],
    model: persisted.model || null,
    error: persisted.error || null,
    startedAt: persisted.startedAt || null,
    finishedAt: persisted.finishedAt || null,
    durationMs: persisted.durationMs ?? null,
    elapsedMs: 0,
    result: null,
  };
  if (!live && (state.status === 'queued' || state.status === 'running')) {
    state.status = 'interrupted';
    state.error = state.error || '识别任务因宿主重启中断，请重新识别。';
  }
  state.candidateCount = index.candidates.filter((item) => item.state === 'new').length;
  state.identifiedAt = index.identifiedAt || null;
  return state;
}

export function isIdentifyRunning(projectId) {
  const job = identifyJobs.get(projectId);
  return Boolean(job && (job.status === 'queued' || job.status === 'running'));
}

export async function persistIdentifyState(store, job, extra = {}) {
  const view = jobView(job);
  await store.setIdentify({
    status: view.status,
    startedAt: view.startedAt,
    finishedAt: view.finishedAt,
    durationMs: view.durationMs,
    model: view.model,
    stages: view.stages,
    error: view.error,
    ...extra,
  }).catch(() => null);
}

export function startIdentifyJob({ project, store, llm, options = {}, deps = {} }) {
  const existing = identifyJobs.get(project.id);
  if (existing && (existing.status === 'queued' || existing.status === 'running')) {
    return { started: false, job: jobView(existing) };
  }
  const runModel = deps.callModel || callModel;
  const job = makeJob(IDENTIFY);
  identifyJobs.set(project.id, job);

  const execute = async () => {
    job.status = 'running';
    job.startedAt = now();
    await persistIdentifyState(store, job);

    beginStage(job, 'snapshot', '读取扫描事实', 8);
    const snapshot = await latestSnapshot(project);
    if (!snapshot) throw new Error('还没有快照。先完成一次分析，再识别业务流程。');
    endStage(job, 'done', snapshot.version);
    await persistIdentifyState(store, job);

    beginStage(job, 'facts', '组装事实包', 24);
    const facts = identifyFacts({ project, snapshot });
    endStage(job, 'done', `${facts.modules.length} 个模块 · ${facts.endpoints.length} 个接口`);
    await persistIdentifyState(store, job);

    beginStage(job, 'model', '模型识别业务域', 42);
    const { result, attempts, budget } = await callModelWithBudget(llm, {
      prompt: buildIdentifyPrompt(facts),
      system: '你是严谨的业务架构分析器，只输出请求的 JSON 对象。',
      maxTokens: options.maxTokens || IDENTIFY_TOKEN_BUDGET,
      options,
      run: runModel,
    });
    if (!result?.ok) {
      const reason = result?.meta?.error || '模型调用失败或不可用。';
      throw new Error(TRUNCATION.test(reason)
        ? `模型输出被截断（已重试到 ${budget} tokens）：${reason}`
        : reason);
    }
    job.model = result.meta?.model ? { provider: result.meta.provider, model: result.meta.model } : null;
    const candidates = sanitizeCandidates(result.parsed);
    if (!candidates.length) throw new Error('模型没有识别出可流程化的业务域，请确认该项目包含后端或业务代码后重试。');
    endStage(job, 'done', `${candidates.length} 个候选${attempts > 1 ? ` · ${attempts} 次尝试` : ''}`);
    await persistIdentifyState(store, job);

    beginStage(job, 'merge', '合并候选清单', 86);
    await store.applyIdentified(candidates, {
      status: 'running',
      model: job.model,
      durationMs: elapsed(job.startedAt),
    });
    endStage(job, 'done', `${candidates.length} 个候选`);
    finish(job, 'ready');
    job.result = { candidateCount: candidates.length };
    await persistIdentifyState(store, job, { identifiedAt: now() });
  };

  const fail = async (error) => {
    job.error = String(error?.message || error).slice(0, 2000);
    endStage(job, 'failed', null, job.error);
    finish(job, 'failed');
    await persistIdentifyState(store, job);
  };

  execute().catch(fail);
  return { started: true, job: jobView(job) };
}

export function clearIdentifyJob(projectId) {
  identifyJobs.delete(projectId);
}

/* ------------------------------------------------------------------ */
/* Flow generation                                                     */
/* ------------------------------------------------------------------ */

export async function getFlowState(project, store, businessId) {
  const key = flowKey(project.id, businessId);
  const live = flowJobs.get(key);
  if (live) return jobView(live);
  const record = await store.read(businessId);
  if (!record) return null;
  const flow = record.flow;
  const state = {
    kind: FLOW,
    status: flow.status,
    progress: flow.status === 'ready' ? 100 : 0,
    stage: null,
    stageLabel: null,
    stages: flow.stages || [],
    model: flow.model,
    error: flow.error,
    startedAt: flow.stages?.[0]?.startedAt || null,
    finishedAt: flow.generatedAt,
    durationMs: flow.durationMs,
    elapsedMs: 0,
    result: null,
    revision: flow.revision,
  };
  if (state.status === 'queued' || state.status === 'running') {
    state.status = 'interrupted';
    state.error = state.error || '生成任务因宿主重启中断，请重新生成。';
  }
  return state;
}

export function isFlowRunning(projectId, businessId) {
  const job = flowJobs.get(flowKey(projectId, businessId));
  return Boolean(job && (job.status === 'queued' || job.status === 'running'));
}

export function startFlowJob({ project, store, businessId, llm, options = {}, deps = {} }) {
  const key = flowKey(project.id, businessId);
  const existing = flowJobs.get(key);
  if (existing && (existing.status === 'queued' || existing.status === 'running')) {
    return { started: false, job: jobView(existing) };
  }
  const runModel = deps.callModel || callModel;
  const job = makeJob(FLOW);
  // Report the requested method immediately; execute() downgrades to "model"
  // if Archify turns out to be unavailable.
  job.generator = options.generator === 'model' ? 'model' : 'archify';
  flowJobs.set(key, job);

  const persist = async (patch) => {
    await store.setFlowState(businessId, patch).catch(() => null);
  };

  const execute = async () => {
    job.status = 'running';
    job.startedAt = now();
    await persist({ status: 'running', error: null, stages: job.stages });

    beginStage(job, 'snapshot', '读取快照', 8);
    const snapshot = await latestSnapshot(project);
    if (!snapshot) throw new Error('还没有快照。先完成一次分析，再生成流程图。');
    const business = await store.read(businessId);
    if (!business) throw new Error('业务不存在。');
    endStage(job, 'done', snapshot.version);
    await persist({ status: 'running', stages: job.stages });

    beginStage(job, 'facts', '收集业务事实', 26);
    const facts = await flowFacts({ project, snapshot, business, contextMode: options.contextMode || 'facts' });
    endStage(job, 'done', `${facts.files.length} 个文件${facts.snippets.length ? ` · ${facts.snippets.length} 段源码` : ''}`);
    await persist({ status: 'running', stages: job.stages });

    const requested = options.generator === 'model' ? 'model' : 'archify';
    // A module that depends on a missing sub-plugin must end here with a clear
    // error instead of silently degrading to another generator.
    if (requested === 'archify') {
      let archifyReady = false;
      let archifyError = null;
      try {
        archifyReady = typeof deps.archifyAvailable === 'function' ? Boolean(deps.archifyAvailable()) : Boolean(resolveArchifyCli());
      } catch (error) {
        archifyReady = false;
        archifyError = String(error?.message || error);
      }
      if (!archifyReady) {
        throw new Error(archifyError || '未安装 Arcvista 的 Archify 子插件，无法生成流程图。请在「插件」里安装并启用 archify 后重试。');
      }
    }
    const useArchify = requested === 'archify';
    const fallbackWarning = null;
    const closeRunningStage = (detail = null) => {
      const current = job.stages[job.stages.length - 1];
      if (current?.status === 'running') endStage(job, 'done', detail);
    };

    if (useArchify) {
      job.generator = 'archify';
      await persist({ status: 'running', stages: job.stages, generator: 'archify' });
      const generated = await generateWithArchify({
        project,
        business,
        facts,
        llm,
        options,
        runModel,
        run: deps.runArchify,
        maxRepairs: Number.isInteger(options.repairs) ? options.repairs : 8,
        onStage: async ({ key, label, progress }) => {
          closeRunningStage();
          beginStage(job, key, label, progress);
          await persist({ status: 'running', stages: job.stages, generator: 'archify' });
        },
      });
      closeRunningStage(`${generated.candidate.nodes.length} 个节点 · ${generated.candidate.edges.length} 条连线 · ${generated.attempts} 次尝试`);
      job.model = generated.model || job.model;
      await persist({ status: 'running', stages: job.stages, model: job.model, generator: 'archify' });

      beginStage(job, 'normalize', '校验流程图结构', 84);
      const validation = validateGraph(generated.graph);
      if (!validation.ok) throw new Error(`Archify 返回的流程图不合法：${validation.errors.join(' ')}`);
      const warnings = [
        ...(generated.graph.warnings || []),
        ...(generated.warnings || []),
        ...(validation.warnings || []),
        ...(fallbackWarning ? [fallbackWarning] : []),
      ];
      endStage(job, 'done', `${generated.graph.nodes.length} 个节点 · ${generated.graph.edges.length} 条连线`);
      await persist({ status: 'running', stages: job.stages, generator: 'archify' });

      beginStage(job, 'save', '写入业务流程图', 92);
      const durationMs = job.startedAt ? Math.max(0, Date.now() - new Date(job.startedAt).getTime()) : null;
      endStage(job, 'done', '已保存');
      const saved = await store.applyGeneratedGraph(businessId, generated.graph, {
        generatedAt: now(),
        durationMs,
        model: job.model,
        stages: job.stages,
        generator: 'archify',
        artifact: generated.artifact,
        candidateFile: generated.candidateFile,
        warning: warnings.join(' ') || null,
      });
      finish(job, 'ready');
      job.result = { revision: saved.flow.revision, nodeCount: saved.graph.nodes.length, warnings, artifact: saved.flow.artifact };
      await persist({ status: 'ready', stages: job.stages, model: job.model, error: null, generator: 'archify' });
      return;
    }

    job.generator = 'model';
    if (fallbackWarning) job.warning = fallbackWarning;
    beginStage(job, 'model', '模型生成流程', 48);
    const prompt = options.customPrompt
      ? `${buildFlowPrompt(facts)}\n\n补充要求（来自用户）：\n${String(options.customPrompt).slice(0, 2000)}`
      : buildFlowPrompt(facts);
    const { result, attempts, budget } = await callModelWithBudget(llm, {
      prompt,
      system: '你是严谨的业务流程建模助手，只输出请求的 JSON 对象。',
      maxTokens: options.maxTokens || FLOW_TOKEN_BUDGET,
      options,
      run: runModel,
    });
    if (!result?.ok) {
      const reason = result?.meta?.error || '模型调用失败或不可用。';
      throw new Error(TRUNCATION.test(reason)
        ? `模型输出被截断（已重试到 ${budget} tokens）：${reason}`
        : reason);
    }
    job.model = result.meta?.model ? { provider: result.meta.provider, model: result.meta.model } : null;
    endStage(job, 'done', `${job.model ? `${job.model.provider}/${job.model.model}` : 'model'}${attempts > 1 ? ` · ${attempts} 次尝试` : ''}`);
    await persist({ status: 'running', stages: job.stages, model: job.model, generator: 'model' });

    beginStage(job, 'normalize', '校验流程图结构', 76);
    const raw = sanitizeFlow(result.parsed);
    const normalized = normalizeGraph(raw);
    const validation = validateGraph(normalized);
    if (!validation.ok) throw new Error(`模型返回的流程图不合法：${validation.errors.join(' ')}`);
    const warnings = [...(normalized.warnings || []), ...(validation.warnings || []), ...(fallbackWarning ? [fallbackWarning] : [])];
    endStage(job, 'done', `${normalized.nodes.length} 个节点 · ${normalized.edges.length} 条连线${warnings.length ? ` · ${warnings.length} 条提示` : ''}`);
    await persist({ status: 'running', stages: job.stages });

    beginStage(job, 'save', '写入业务流程图', 92);
    const durationMs = job.startedAt ? Math.max(0, Date.now() - new Date(job.startedAt).getTime()) : null;
    endStage(job, 'done', '已保存');
    const saved = await store.applyGeneratedGraph(businessId, normalized, {
      generatedAt: now(),
      durationMs,
      model: job.model,
      stages: job.stages,
      generator: 'model',
      warning: warnings.join(' ') || null,
    });
    finish(job, 'ready');
    job.result = { revision: saved.flow.revision, nodeCount: saved.graph.nodes.length, warnings };
    await persist({ status: 'ready', stages: job.stages, model: job.model, error: null, generator: 'model' });
  };

  const fail = async (error) => {
    job.error = String(error?.message || error).slice(0, 2000);
    endStage(job, 'failed', null, job.error);
    finish(job, 'failed');
    await persist({ status: 'failed', error: job.error, stages: job.stages });
  };

  execute().catch(fail);
  return { started: true, job: jobView(job) };
}

export function clearFlowJob(projectId, businessId) {
  flowJobs.delete(flowKey(projectId, businessId));
}

export const JOB_KINDS = { IDENTIFY, FLOW };
