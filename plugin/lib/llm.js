function extractJson(text) {
  const cleaned = String(text || '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

export function createLlmBridge(ctx) {
  // Resolve services lazily: the Host plugin may apply before the LLM/model
  // services are mounted, and the model task runs minutes later.
  const resolveLlm = () => {
    try { return typeof ctx.get === 'function' ? ctx.get('llm') : undefined; } catch { return undefined; }
  };
  const resolveService = (name) => {
    try {
      const service = typeof ctx.get === 'function' ? ctx.get(name) : undefined;
      return service ?? ctx[name];
    } catch {
      try { return ctx[name]; } catch { return undefined; }
    }
  };
  const resolveModelService = () => {
    try { return typeof ctx.get === 'function' ? ctx.get('agentDefaultModel') : undefined; } catch { return undefined; }
  };

  function selection() {
    try {
      const modelService = resolveModelService();
      const current = modelService?.currentSelection?.();
      if (!current?.provider || !current?.model) return null;
      return current;
    } catch {
      return null;
    }
  }

  function stream(options) {
    const service = resolveLlm();
    if (!service || typeof service.stream !== 'function') {
      throw new Error('DSH LLM 服务不可用：插件宿主没有拿到 llm 服务。');
    }
    return service.stream(options);
  }

  async function resolveSelection(explicit = null) {
    if (explicit?.provider && explicit?.model) return explicit;
    const selected = selection();
    if (selected) return selected;
    const llm = resolveLlm();
    if (!llm) return null;
    try {
      const providers = await llm.listProviders();
      for (const provider of providers || []) {
        const models = await llm.listModels(provider.id);
        const first = (models || [])[0];
        if (first?.id) return { provider: provider.id, model: first.id };
      }
    } catch {
      // Fall through to unavailable.
    }
    return null;
  }

  async function enrich(scan, options = {}) {
    const llm = resolveLlm();
    const current = await resolveSelection(options.modelSelection);
    if (!llm || !current) {
      return { skipped: true, meta: { used: false, status: 'unavailable', provider: null, model: null } };
    }
    const started = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), Math.min(Number(options.timeoutMs) || 45_000, 3_600_000));
    const endpointSample = (scan.endpoints || []).slice(0, 12).map((endpoint) => `${endpoint.method} ${endpoint.path}`).join('\n') || '(none)';
    const prompt = [
      '你是系统架构分析助手。只根据给出的扫描摘要输出一个 JSON 对象，不要输出 Markdown。',
      '字段：summary（中文，80字以内）、kind（项目类型，如 多项目组合/后端服务/前端应用/单体+小程序）、confidence（0-100）、dddLevel（DDD 采用程度）、risks（0-3 条中文风险字符串）。',
      '不要编造不存在的技术；不确定时降低 confidence。',
      '',
      `项目：${options.projectName || scan.name}`,
      `扫描类型：${scan.kind}`,
      `框架：${(scan.frameworks || []).join(', ') || 'unknown'}`,
      `单元：${(scan.units || []).map((unit) => `${unit.type}:${unit.name}`).join(', ')}`,
      `端点样本：\n${endpointSample}`,
      `已有风险：${(scan.risks || []).map((risk) => risk.title).join('；') || '无'}`,
      `README 摘要：${scan.readme || '(none)'}`,
    ].join('\n');

    let text = '';
    let finished = false;
    try {
      const stream = llm.stream({
        provider: current.provider,
        model: current.model,
        reasoningEffort: current.reasoningEffort,
        system: '你是严谨的软件架构分析器。只输出请求的 JSON。',
        messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
        temperature: 0.2,
        maxTokens: Math.min(Number(options.maxTokens) || 900, 393_216),
        signal: controller.signal,
      });
      for await (const chunk of stream) {
        if (chunk.type === 'text-delta') text += chunk.text;
        if (chunk.type === 'finish') {
          finished = true;
          if (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted') {
            const failure = chunk.reason.failure;
            throw new Error(failure?.message || failure?.code || 'model call failed');
          }
          if (chunk.reason.kind !== 'stop') throw new Error(`model finished with ${chunk.reason.kind}`);
        }
      }
      if (!finished) throw new Error('model stream ended without finish');
      const parsed = extractJson(text);
      if (!parsed) throw new Error('model returned no JSON object');
      const result = {
        summary: typeof parsed.summary === 'string' ? parsed.summary.slice(0, 240) : null,
        kind: typeof parsed.kind === 'string' ? parsed.kind.slice(0, 80) : null,
        confidence: Number.isFinite(Number(parsed.confidence)) ? Math.max(0, Math.min(100, Number(parsed.confidence))) : null,
        dddLevel: typeof parsed.dddLevel === 'string' ? parsed.dddLevel.slice(0, 80) : null,
        risks: Array.isArray(parsed.risks) ? parsed.risks.filter((item) => typeof item === 'string').slice(0, 3).map((item) => item.slice(0, 160)) : [],
        meta: {
          used: true,
          provider: current.provider,
          model: current.model,
          status: 'ok',
          durationMs: Date.now() - started,
        },
      };
      return result;
    } catch (error) {
      return {
        skipped: false,
        meta: {
          used: false,
          provider: current.provider,
          model: current.model,
          status: 'fallback',
          error: String(error?.message || error).slice(0, 300),
          durationMs: Date.now() - started,
        },
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  async function enrichWiki(wiki, scan, options = {}) {
    const llm = resolveLlm();
    const current = await resolveSelection(options.modelSelection);
    if (!llm || !current) {
      return { changed: false, meta: { used: false, status: 'unavailable', provider: null, model: null } };
    }
    const selected = (wiki?.articles || []).filter((article) => ['overview', 'interfaces', 'domain', 'risks', 'workflow'].includes(article.id));
    if (!selected.length) return { changed: false, meta: { used: false, status: 'no-articles', provider: current.provider, model: current.model } };
    const started = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), Math.min(Number(options.timeoutMs) || 45_000, 3_600_000));
    const prompt = [
      '你是业务知识编辑。根据给定的扫描事实与 Wiki 草稿，重写这 5 个条目的 summary 和 sections。',
      '只使用提供的事实，不编造接口、模块、依赖或业务规则；不确定的内容保持简短或删除。',
      '输出一个 JSON 对象，键为条目 id，值为：{"summary":"中文一句话","sections":[{"heading":"小节","paragraphs":["..."],"bullets":["..."]}]}。',
      '每个条目最多 4 个小节；paragraphs 最多 2 段；bullets 最多 6 条；不要输出 Markdown 代码围栏。',
      '',
      `项目：${options.projectName || scan.name}`,
      `类型：${scan.kind}`,
      `摘要：${scan.summary}`,
      `单元：${(scan.units || []).map((unit) => `${unit.type}:${unit.name}`).join(', ')}`,
      `风险：${(scan.risks || []).map((risk) => risk.title).join('；') || '无'}`,
      '',
      '现有条目：',
      JSON.stringify(selected.map((article) => ({ id: article.id, title: article.title, summary: article.summary, sections: article.sections }))),
    ].join('\n');

    let text = '';
    let finished = false;
    try {
      const stream = llm.stream({
        provider: current.provider,
        model: current.model,
        reasoningEffort: current.reasoningEffort,
        system: '你是严谨的业务 Wiki 编辑，只输出请求的 JSON。',
        messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
        temperature: 0.3,
        maxTokens: Math.min(Number(options.maxTokens) || 2_400, 393_216),
        signal: controller.signal,
      });
      for await (const chunk of stream) {
        if (chunk.type === 'text-delta') text += chunk.text;
        if (chunk.type === 'finish') {
          finished = true;
          if (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted') {
            const failure = chunk.reason.failure;
            throw new Error(failure?.message || failure?.code || 'model call failed');
          }
          if (chunk.reason.kind !== 'stop') throw new Error(`model finished with ${chunk.reason.kind}`);
        }
      }
      if (!finished) throw new Error('model stream ended without finish');
      const parsed = extractJson(text);
      if (!parsed) throw new Error('model returned no JSON object');
      let changed = false;
      for (const article of selected) {
        const rewrite = parsed[article.id];
        if (!rewrite || typeof rewrite !== 'object') continue;
        if (typeof rewrite.summary === 'string' && rewrite.summary.trim()) {
          article.summary = rewrite.summary.trim().slice(0, 320);
        }
        if (Array.isArray(rewrite.sections)) {
          const sections = rewrite.sections.slice(0, 4).map((section) => ({
            heading: String(section.heading || '').slice(0, 80),
            paragraphs: Array.isArray(section.paragraphs) ? section.paragraphs.filter((item) => typeof item === 'string').slice(0, 2).map((item) => item.slice(0, 500)) : [],
            bullets: Array.isArray(section.bullets) ? section.bullets.filter((item) => typeof item === 'string').slice(0, 6).map((item) => item.slice(0, 500)) : [],
          })).filter((section) => section.heading && (section.paragraphs.length || section.bullets.length));
          if (sections.length) {
            article.sections = sections;
            article.rewritten = true;
            changed = true;
          }
        }
      }
      return {
        changed,
        meta: {
          used: true,
          provider: current.provider,
          model: current.model,
          status: changed ? 'ok' : 'unchanged',
          durationMs: Date.now() - started,
        },
      };
    } catch (error) {
      return {
        changed: false,
        meta: {
          used: false,
          provider: current.provider,
          model: current.model,
          status: 'fallback',
          error: String(error?.message || error).slice(0, 300),
          durationMs: Date.now() - started,
        },
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  async function check(options = {}) {
    const llm = resolveLlm();
    const current = await resolveSelection(options.modelSelection);
    if (!llm || !current) {
      return { ok: false, provider: current?.provider || null, model: current?.model || null, error: 'model_unavailable', message: '当前没有可用的 DSH 模型。' };
    }
    const started = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), Math.min(Number(options.timeoutMs) || 30_000, 90_000));
    let text = '';
    let finished = false;
    try {
      const stream = llm.stream({
        provider: current.provider,
        model: current.model,
        reasoningEffort: current.reasoningEffort,
        system: '你是 ArcVista 的模型健康检查。只回复 OK。',
        messages: [{ role: 'user', content: [{ type: 'text', text: '只回复 OK。' }] }],
        temperature: 0,
        maxTokens: 64,
        signal: controller.signal,
      });
      for await (const chunk of stream) {
        if (chunk.type === 'text-delta') text += chunk.text;
        if (chunk.type === 'finish') {
          finished = true;
          if (chunk.reason?.kind === 'error' || chunk.reason?.kind === 'aborted') {
            const failure = chunk.reason.failure;
            throw new Error(failure?.message || failure?.code || 'model call failed');
          }
          if (chunk.reason?.kind !== 'stop') throw new Error(`model finished with ${chunk.reason?.kind || 'unknown'}`);
        }
      }
      if (!finished) throw new Error('model stream ended without finish');
      return { ok: true, provider: current.provider, model: current.model, latencyMs: Date.now() - started, text: text.slice(0, 120) };
    } catch (error) {
      return { ok: false, provider: current.provider, model: current.model, latencyMs: Date.now() - started, error: 'model_check_failed', message: String(error?.message || error).slice(0, 500) };
    } finally {
      clearTimeout(timeout);
    }
  }

  async function listModels() {
    const llm = resolveLlm();
    if (!llm) return { available: false, current: null, providers: [] };
    let providers = [];
    try { providers = await llm.listProviders(); } catch { providers = []; }
    const result = [];
    for (const provider of providers || []) {
      let models = [];
      try { models = await llm.listModels(provider.id); } catch { models = []; }
      result.push({
        id: provider.id,
        name: provider.name || provider.id,
        models: (models || []).map((model) => ({
          id: model.id,
          name: model.name || model.id,
          contextWindow: model.contextWindow || null,
          reasoning: model.reasoning || null,
        })),
      });
    }
    return { available: true, current: selection(), providers: result };
  }

  async function callJson({ prompt, system, maxTokens = 1200, options = {}, temperature = 0.2 }) {
    const llm = resolveLlm();
    const current = await resolveSelection(options.modelSelection);
    if (!llm || !current) {
      return { ok: false, meta: { used: false, status: 'unavailable', provider: null, model: null } };
    }
    const started = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), Math.min(Number(options.timeoutMs) || 60_000, 3_600_000));
    let text = '';
    let finished = false;
    try {
      const stream = llm.stream({
        provider: current.provider,
        model: current.model,
        reasoningEffort: current.reasoningEffort,
        system,
        messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
        temperature,
        maxTokens: Math.min(Number(maxTokens) || 1200, 393_216),
        signal: controller.signal,
      });
      for await (const chunk of stream) {
        if (chunk.type === 'text-delta') text += chunk.text;
        if (chunk.type === 'finish') {
          finished = true;
          if (chunk.reason.kind === 'error' || chunk.reason.kind === 'aborted') {
            throw new Error(chunk.reason.failure?.message || chunk.reason.failure?.code || 'model call failed');
          }
          if (chunk.reason.kind !== 'stop') throw new Error(`model finished with ${chunk.reason.kind}`);
        }
      }
      if (!finished) throw new Error('model stream ended without finish');
      const parsed = extractJson(text);
      if (!parsed) throw new Error('model returned no JSON object');
      return {
        ok: true,
        parsed,
        meta: { used: true, provider: current.provider, model: current.model, status: 'ok', durationMs: Date.now() - started },
      };
    } catch (error) {
      return {
        ok: false,
        parsed: null,
        meta: {
          used: false,
          provider: current.provider,
          model: current.model,
          status: 'fallback',
          error: String(error?.message || error).slice(0, 300),
          durationMs: Date.now() - started,
        },
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  function cleanFlags(value) {
    if (!Array.isArray(value)) return null;
    const out = [];
    for (const item of value) {
      const flag = String(item || '').trim();
      if (!flag || out.length >= 8) continue;
      if (['--force', '--verbose', '--no-stats', '--skip-agents-md'].includes(flag)) out.push(flag);
      else if (['--max-file-size', '--worker-timeout'].includes(flag)) {
        const next = value[value.indexOf(item) + 1];
        const number = Number(next);
        const min = flag === '--max-file-size' ? 64 : 5;
        const max = flag === '--max-file-size' ? 8192 : 600;
        if (Number.isFinite(number) && number >= min && number <= max) out.push(flag, String(Math.round(number)));
      }
    }
    return out;
  }

  async function planCodeGraph({ project, snapshot, runtime, previousError = null, previousFlags = [], options = {} }) {
    const prompt = [
      '你是 GitNexus 索引编排器。根据项目信息与上一次失败输出，选择这次 `gitnexus analyze` 的附加参数。',
      '只输出 JSON：{"flags":["--force"],"reason":"一句话中文原因"}。',
      '允许的 flags：--force、--verbose、--no-stats、--skip-agents-md、--max-file-size <64-8192>、--worker-timeout <5-600>。',
      '不要输出路径、--name、--index-only、--skip-git，也不要编造其他参数；首次索引默认使用 --force。',
      '如果上次失败与文件过大有关，可提高 --max-file-size；如果是 worker 超时，可提高 --worker-timeout；不确定就用 --force。',
      '',
      `项目：${project?.name || project?.id || 'project'}`,
      `GitNexus 版本：${runtime?.version || 'unknown'}（来源 ${runtime?.source || 'unknown'}）`,
      `快照版本：${snapshot?.version || '—'}`,
      `上一次参数：${previousFlags.length ? previousFlags.join(' ') : '(none)'}`,
      `上一次错误：${previousError ? String(previousError).slice(0, 1500) : '(none)'}`,
    ].join('\n');
    const result = await callJson({
      prompt,
      system: '你是严谨的索引编排器，只输出请求的 JSON。',
      maxTokens: 400,
      options: { ...options, timeoutMs: options.timeoutMs || options.modelTimeoutMs },
    });
    const flags = result.ok ? cleanFlags(result.parsed?.flags) : null;
    return {
      flags: flags?.length ? flags : ['--force'],
      reason: result.ok && typeof result.parsed?.reason === 'string' ? result.parsed.reason.slice(0, 200) : null,
      meta: result.meta,
    };
  }

  async function summarizeCodeGraph({ project, graph, stats, units = [], options = {} }) {
    const edges = (graph?.edges || []).slice(0, 24).map((edge) => {
      const from = units.find((unit) => unit.id === edge.from)?.name || edge.from;
      const to = units.find((unit) => unit.id === edge.to)?.name || edge.to;
      return `${from} -> ${to} (${edge.weight || 0})`;
    });
    const prompt = [
      '你是代码图谱解读助手。根据 GitNexus 的跨单元调用/导入统计，输出 JSON：',
      '{"summary":"2 句以内中文总结","hubs":[{"name":"单元名","why":"为什么是枢纽"}],"risks":["1-3 条中文依赖风险"],"reading":["1-3 条建议先读的单元"]}',
      '只使用给出的数据，不编造文件、接口或业务；没有数据就留空数组。',
      '',
      `项目：${project?.name || 'project'}`,
      `索引节点：${stats?.nodes ?? '—'}，边：${stats?.edges ?? '—'}，社区：${stats?.communities ?? '—'}`,
      `调用：${graph?.calls ?? 0}，导入：${graph?.imports ?? 0}，跨单元关系：${(graph?.edges || []).length}`,
      '主要跨单元关系：',
      edges.join('\n') || '(none)',
    ].join('\n');
    const result = await callJson({
      prompt,
      system: '你是严谨的代码依赖分析器，只输出请求的 JSON。',
      maxTokens: 900,
      options: { ...options, timeoutMs: options.timeoutMs || options.modelTimeoutMs },
    });
    if (!result.ok) return { summary: null, hubs: [], risks: [], reading: [], meta: result.meta };
    const strings = (value, limit = 4) => (Array.isArray(value) ? value.filter((item) => typeof item === 'string').slice(0, limit).map((item) => item.slice(0, 200)) : []);
    const hubs = Array.isArray(result.parsed?.hubs)
      ? result.parsed.hubs.filter((item) => item && typeof item.name === 'string').slice(0, 4).map((item) => ({ name: item.name.slice(0, 120), why: typeof item.why === 'string' ? item.why.slice(0, 200) : '' }))
      : [];
    return {
      summary: typeof result.parsed?.summary === 'string' ? result.parsed.summary.slice(0, 400) : null,
      hubs,
      risks: strings(result.parsed?.risks),
      reading: strings(result.parsed?.reading),
      meta: result.meta,
    };
  }

  const react = () => {
    const agents = resolveService('agents');
    const tools = resolveService('tools');
    return agents && typeof agents.create === 'function' ? { agents, tools } : null;
  };

  const agentPresets = () => resolveService('agentPresets');

  return { enrich, enrichWiki, selection, resolveSelection, stream, listModels, check, react, agentPresets, available: () => Boolean(resolveLlm()), planCodeGraph, summarizeCodeGraph };
}
