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

  return { enrich, enrichWiki, selection, resolveSelection, stream, listModels, available: () => Boolean(resolveLlm()) };
}
