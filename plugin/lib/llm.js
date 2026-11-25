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
  const llm = typeof ctx.get === 'function' ? ctx.get('llm') : undefined;
  const modelService = typeof ctx.get === 'function' ? ctx.get('agentDefaultModel') : undefined;

  function selection() {
    try {
      const current = modelService?.currentSelection?.();
      if (!current?.provider || !current?.model) return null;
      return current;
    } catch {
      return null;
    }
  }

  async function enrich(scan, options = {}) {
    const current = selection();
    if (!llm || !current) {
      return { skipped: true, meta: { used: false, status: 'unavailable', provider: null, model: null } };
    }
    const started = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs || 45_000);
    const endpointSample = (scan.endpoints || []).slice(0, 12).map((endpoint) => `${endpoint.method} ${endpoint.path}`).join('\n') || '(none)';
    const prompt = [
      '你是系统架构分析助手。只根据给出的扫描摘要输出一个 JSON 对象，不要输出 Markdown。',
      '字段：summary（中文，80字以内）、kind（项目类型，如 多项目组合/后端服务/前端应用/单体+小程序）、confidence（0-100）、dddLevel（DDD 采用程度）、risks（0-3 条中文风险字符串）。',
      '不要编造不存在的技术；不确定时降低 confidence。',
      '',
      `项目：${scan.name}`,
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
        maxTokens: 900,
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

  return { enrich, selection };
}
