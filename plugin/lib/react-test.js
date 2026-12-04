/**
 * Lightweight end-to-end probe for the DSH ReAct path used by ArcVista.
 * It creates a scoped Agent, registers one echo tool, asks the model to call it,
 * and reports every step separately so the settings page can explain a fallback.
 */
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
  let toolCalled = false;
  let handle = null;
  let timeoutTimer = null;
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
        if (!agentTools?.register) throw new Error('scoped Agent 没有 tools 服务，无法注册 react_probe。');
        if (typeof agentTools.guard === 'function') agentTools.guard((exec) => exec.name === 'react_probe' ? undefined : 'ArcVista ReAct 自检只允许调用 react_probe');
        agentTools.register(tool);
        toolRegistered = true;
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
      durationMs: Date.now() - started,
    };
  }

  try {
    await handle.agent.followup({
      content: [{ type: 'text', text: '这是一次 ReAct 自检。请调用 react_probe 工具，value 传 "ok"，然后停止，不要输出别的。' }],
      source: { kind: 'arcvista' },
    });
    await Promise.race([
      handle.agent.whenIdle(),
      new Promise((_, reject) => {
        timeoutTimer = setTimeout(() => reject(new Error('ReAct 自检超时')), Math.max(1000, Number(timeoutMs) || 45_000));
      }),
    ]);
    return {
      ok: toolCalled,
      code: toolCalled ? 'ok' : 'tool_not_called',
      message: toolCalled
        ? `ReAct 可用：Agent 已创建，模型调用了 react_probe（${Date.now() - started}ms）。`
        : 'Agent 已创建但没有调用 react_probe；模型可能没有走工具循环。',
      services: { agents: true, tools: true },
      agentCreated: true,
      toolRegistered,
      toolCalled,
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
    await handle.dispose().catch(() => {});
  }
}
