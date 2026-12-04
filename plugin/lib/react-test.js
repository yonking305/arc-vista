/**
 * Lightweight end-to-end probe for the DSH ReAct path used by ArcVista.
 * It creates a scoped Agent, registers one echo tool, asks the model to call it,
 * and reports every step separately so the settings page can explain a fallback.
 */
async function probeToolTransport({ llm, selection, tool, timeoutMs }) {
  if (typeof llm?.stream !== 'function') return { ok: false, code: 'stream_unavailable', message: 'llm.stream 不可用' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, Number(timeoutMs) || 30_000));
  let text = '';
  let finished = false;
  try {
    const stream = llm.stream({
      provider: selection.provider,
      model: selection.model,
      ...(selection.reasoningEffort ? { reasoningEffort: selection.reasoningEffort } : {}),
      system: '这是一次工具传输探测。只回复 OK。',
      messages: [{ role: 'user', content: [{ type: 'text', text: '只回复 OK。' }] }],
      tools: [{ name: tool.name, description: tool.description, parameters: tool.parameters }],
      temperature: 0,
      maxTokens: 64,
      signal: controller.signal,
    });
    for await (const chunk of stream) {
      if (chunk.type === 'text-delta') text += chunk.text;
      if (chunk.type === 'finish') {
        finished = true;
        if (chunk.reason?.kind === 'error' || chunk.reason?.kind === 'aborted') {
          throw new Error(chunk.reason?.failure?.message || chunk.reason?.failure?.code || 'model request failed');
        }
      }
    }
    return { ok: finished, code: finished ? 'ok' : 'no_finish', message: finished ? '直接模型请求接受工具 schema。' : '直接模型请求没有 finish 事件。', text: text.slice(0, 80) };
  } catch (error) {
    return { ok: false, code: 'direct_transport_failed', message: String(error?.message || error).slice(0, 600) };
  } finally {
    clearTimeout(timer);
  }
}

export async function testReactRuntime({ llm, modelSelection = null, timeoutMs = 45_000 } = {}) {
  const started = Date.now();
  const runtime = typeof llm?.react === 'function' ? llm.react() : null;
  if (!runtime?.agents || typeof runtime.agents.create !== 'function') {
    return {
      ok: false,
      code: 'services_unavailable',
      message: 'Host 没有暴露 agents 服务，ArcVista ReAct 无法创建 Agent。',
      services: { agents: Boolean(runtime?.agents), tools: Boolean(runtime?.tools) },
      durationMs: Date.now() - started,
    };
  }

  let selection = modelSelection?.provider && modelSelection?.model ? modelSelection : null;
  if (!selection && typeof llm?.selection === 'function') {
    try { selection = llm.selection(); } catch { selection = null; }
  }
  if (!selection && typeof llm?.resolveSelection === 'function') {
    try { selection = await llm.resolveSelection(); } catch { selection = null; }
  }
  if (!selection?.provider || !selection?.model) {
    return {
      ok: false,
      code: 'model_unavailable',
      message: '没有可用的 DSH 模型选择，无法测试 ReAct。',
      services: { agents: true, tools: Boolean(runtime.tools) },
      durationMs: Date.now() - started,
    };
  }

  let toolRegistered = false;
  let toolVisible = false;
  let toolCalled = false;
  let restricted = false;
  let restrictionError = null;
  let globalToolCount = 0;
  let attempts = 0;
  let handle = null;
  let timeoutTimer = null;
  let requestFailure = null;
  const tool = {
    name: 'react_probe',
    description: 'Echo a short probe value back to confirm that the ReAct tool loop works.',
    parameters: {
      type: 'object',
      properties: { value: { type: 'string', description: 'A short probe value.' } },
      required: ['value'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    async execute(args) {
      toolCalled = true;
      return { ok: true, value: String(args?.value || 'probe').slice(0, 80), agent: 'react_probe' };
    },
  };

  const direct = await probeToolTransport({ llm, selection, tool, timeoutMs });
  if (!direct.ok) {
    return {
      ok: false,
      code: direct.code,
      message: `模型/工具请求在 Agent 之外就失败了：${direct.message}`,
      services: { agents: true, tools: Boolean(runtime.tools) },
      direct,
      durationMs: Date.now() - started,
    };
  }

  try {
    handle = await runtime.agents.create({
      sessionId: `arcvista-react-test-${Date.now()}`,
      agentOptions: {
        provider: selection.provider,
        model: selection.model,
        ...(selection.reasoningEffort ? { reasoningEffort: selection.reasoningEffort } : {}),
        maxTokens: 2048,
      },
      setup(agentCtx) {
        const agentTools = agentCtx?.tools || (typeof agentCtx?.get === 'function' ? agentCtx.get('tools') : null);
        if (typeof agentCtx?.on === 'function') agentCtx.on('agent/request-error', (payload, next) => { requestFailure = payload?.failure || payload?.error || null; return next(); });
        if (!agentTools?.register) throw new Error('scoped Agent 没有 tools 服务，无法注册 react_probe。');
        const systemPrompt = agentCtx.systemPrompt || (typeof agentCtx.get === 'function' ? agentCtx.get('systemPrompt') : null);
        if (systemPrompt?.section) systemPrompt.section({ name: 'arcvista-react-test', order: 500, text: '你是 ArcVista 的 ReAct 自检助手。必须使用提供的工具完成任务。' });
        let globalNames = [];
        try {
          globalNames = (agentTools.schemas?.() || []).map((schema) => schema.name).filter((name) => name !== 'react_probe' && name !== 'run_code');
        } catch { globalNames = []; }
        globalToolCount = globalNames.length;
        if (typeof agentTools.guard === 'function') agentTools.guard((exec) => exec.name === 'react_probe' ? undefined : 'ArcVista ReAct 自检只允许调用 react_probe');
        if (globalNames.length && typeof agentTools.restrict === 'function') {
          try { agentTools.restrict({ deny: globalNames }); restricted = true; } catch (error) { restrictionError = String(error?.message || error).slice(0, 400); }
        }
        agentTools.register(tool);
        toolRegistered = true;
        try { toolVisible = Boolean(agentTools.schemas?.().some((schema) => schema.name === 'react_probe')); } catch { /* diagnostics only */ }
      },
    });
  } catch (error) {
    return {
      ok: false,
      code: 'agent_create_failed',
      message: `Agent 创建/工具注册失败：${String(error?.message || error).replace(/\n?known global tools:[\s\S]*/i, '').slice(0, 600)}`,
      services: { agents: true, tools: Boolean(runtime.tools) },
      agentCreated: false,
      toolRegistered,
      toolVisible,
      toolCalled,
      restricted,
      restrictionError,
      globalToolCount,
      attempts,
      durationMs: Date.now() - started,
    };
  }

  const deadline = Date.now() + (Math.max(1000, Number(timeoutMs) || 45_000));
  const waitForIdle = async () => {
    if (timeoutTimer) clearTimeout(timeoutTimer);
    await Promise.race([
      handle.agent.whenIdle(),
      new Promise((_, reject) => {
        timeoutTimer = setTimeout(() => reject(new Error('ReAct 自检超时')), Math.max(1000, deadline - Date.now()));
      }),
    ]);
  };
  try {
    attempts += 1;
    await handle.agent.followup({
      content: [{ type: 'text', text: '这是一次 ReAct 自检。你必须使用工具调用，而不是自然语言回答：调用 react_probe，参数 {"value":"ok"}，然后停止。' }],
      source: { kind: 'arcvista' },
    });
    await waitForIdle();
    if (!toolCalled) {
      attempts += 1;
      await handle.agent.followup({
        content: [{ type: 'text', text: '你刚才没有调用工具。现在必须调用 react_probe，value 传 "ok"；不要解释，不要输出文本，直接发 tool call。' }],
        source: { kind: 'arcvista' },
      });
      await waitForIdle();
    }
    const failureText = requestFailure ? JSON.stringify(requestFailure).slice(0, 600) : '';
    return {
      ok: toolCalled,
      code: toolCalled ? 'ok' : requestFailure ? 'agent_request_failed' : 'tool_not_called',
      message: toolCalled
        ? `ReAct 可用：Agent 已创建，模型调用了 react_probe（${Date.now() - started}ms）。`
        : requestFailure
          ? `Agent 请求失败：${failureText || '未知模型请求错误'}`
          : `Agent 已创建但没有调用 react_probe${restricted ? '' : `；全局工具限制未生效${restrictionError ? `：${restrictionError}` : ''}`}。`, 
      services: { agents: true, tools: true },
      agentCreated: true,
      toolRegistered,
      toolVisible,
      toolCalled,
      restricted,
      restrictionError,
      globalToolCount,
      attempts,
      model: `${selection.provider} / ${selection.model}`,
      durationMs: Date.now() - started,
    };
  } catch (error) {
    try { await handle.agent.cancel({ kind: 'user' }); } catch { /* best effort */ }
    return {
      ok: false,
      code: 'agent_run_failed',
      message: `Agent 运行失败：${String(error?.message || error).slice(0, 600)}`,
      services: { agents: true, tools: true },
      agentCreated: true,
      toolRegistered,
      toolCalled,
      model: `${selection.provider} / ${selection.model}`,
      durationMs: Date.now() - started,
    };
  } finally {
    if (timeoutTimer) clearTimeout(timeoutTimer);
    try { await handle.dispose(); } catch { /* best effort */ }
  }
}
