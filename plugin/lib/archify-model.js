/**
 * One-shot model drafting for Arcify authoring, with strict JSON parsing and
 * bounded retries. The caller validates/renders the candidate; this module only
 * talks to the DSH model and reports timing/usage metadata.
 */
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

function normalizeSelection(llm, modelSelection) {
  if (modelSelection?.provider && modelSelection?.model) return modelSelection;
  try {
    return llm?.selection?.() || null;
  } catch {
    return null;
  }
}

export async function draftArchitecture({ llm, modelSelection, prompt, timeoutMs = 900_000, maxTokens = 262_144, extra = '' }) {
  const current = normalizeSelection(llm, modelSelection);
  if (!llm || typeof llm.stream !== 'function' || !current) {
    const error = !llm || typeof llm.stream !== 'function'
      ? 'DSH LLM 服务不可用：插件宿主没有拿到 llm 服务，请确认 DSH 模型插件已启用并重启宿主。'
      : 'DSH 没有选中的默认模型，且本次没有显式指定模型。请在 ArcVista 设置的“模型”里选择一个模型。';
    return {
      ok: false,
      error,
      meta: { used: false, status: 'unavailable', provider: current?.provider || null, model: current?.model || null, durationMs: 0 },
    };
  }
  const started = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let text = '';
  let finished = false;
  try {
    const stream = llm.stream({
      provider: current.provider,
      model: current.model,
      reasoningEffort: current.reasoningEffort,
      system: prompt.system,
      messages: [{ role: 'user', content: [{ type: 'text', text: `${prompt.user}${extra ? `\n\n${extra}` : ''}` }] }],
      temperature: 0.2,
      maxTokens,
      signal: controller.signal,
    });
    for await (const chunk of stream) {
      if (chunk.type === 'text-delta') text += chunk.text;
      if (chunk.type === 'finish') {
        finished = true;
        if (chunk.reason?.kind === 'error' || chunk.reason?.kind === 'aborted') {
          const failure = chunk.reason?.failure;
          throw new Error(failure?.message || failure?.code || '模型调用失败');
        }
        if (chunk.reason?.kind === 'length' || chunk.reason?.kind === 'max-tokens') {
          throw new Error('模型输出达到 max-tokens 上限，没有生成完整 candidate；请换用输出上限更大的模型或重试。');
        }
        if (chunk.reason?.kind !== 'stop') throw new Error(`模型以 ${chunk.reason?.kind || 'unknown'} 结束`);
      }
    }
    if (!finished) throw new Error('模型流结束但没有 finish 事件');
    const parsed = extractJson(text);
    if (!parsed) throw new Error('模型没有返回合法 JSON 对象');
    const candidate = parsed.candidate && typeof parsed.candidate === 'object' ? parsed.candidate : parsed;
    if (!candidate || typeof candidate !== 'object' || candidate.diagram_type !== 'architecture' || !Array.isArray(candidate.components)) {
      throw new Error('模型输出不是 Archify architecture candidate');
    }
    return {
      ok: true,
      candidate,
      detail: parsed.detail && typeof parsed.detail === 'object' ? parsed.detail : null,
      raw: text,
      meta: {
        used: true,
        status: 'ok',
        provider: current.provider,
        model: current.model,
        reasoningEffort: current.reasoningEffort || null,
        durationMs: Date.now() - started,
        chars: text.length,
      },
    };
  } catch (error) {
    return {
      ok: false,
      error: String(error?.message || error).slice(0, 600),
      raw: text,
      meta: {
        used: true,
        status: controller.signal.aborted ? 'timeout' : 'failed',
        provider: current.provider,
        model: current.model,
        reasoningEffort: current.reasoningEffort || null,
        durationMs: Date.now() - started,
        chars: text.length,
      },
    };
  } finally {
    clearTimeout(timeout);
  }
}
