/**
 * Model tool-call loop for ArcVista's Archify authoring.
 *
 * The DSH Host in this installation cannot dispatch tools registered by a
 * plugin-created scoped Agent, although direct `llm.stream` requests do expose
 * tool schemas and return tool-call chunks. This module therefore drives the
 * same authoring loop directly: the model authors the candidate, calls the
 * `archify` tool, receives the CLI diagnostics as a tool result, and iterates
 * until the tool reports a rendered artifact. ArcVista never authors the
 * candidate itself.
 */
import { randomUUID } from 'node:crypto';

const MAX_ROUNDS = 8;
const NUDGE = '你还没有调用 archify 工具。不要用自然语言回答，也不要把 candidate 作为最终文本：把 candidate 作为工具参数，立即调用 archify（先 command:"validate"，修正后再 command:"finalize" 或 "deliver"）。';

function textBlock(text) {
  return { type: 'text', text: String(text) };
}

function toolCallBlock(index, id, name, argumentsText) {
  return { type: 'tool-call', id: id || `call-${index + 1}`, name: name || 'archify', arguments: argumentsText };
}

function assistantMessage(selection, content) {
  return {
    id: randomUUID(),
    role: 'assistant',
    content,
    source: { kind: 'model', provider: selection.provider, model: selection.model },
  };
}

function toolResultMessage(callId, text, isError = false) {
  return {
    id: randomUUID(),
    role: 'tool',
    content: [textBlock(text)],
    source: { kind: 'tool', callId },
    toolCallId: callId,
    ...(isError ? { isError: true } : {}),
  };
}

/** Run one model request and collect its completed blocks. */
async function streamOnce({ llm, selection, prompt, messages, tools, maxTokens, signal }) {
  const stream = llm.stream({
    provider: selection.provider,
    model: selection.model,
    ...(selection.reasoningEffort ? { reasoningEffort: selection.reasoningEffort } : {}),
    system: prompt.system,
    messages,
    tools,
    temperature: 0.2,
    maxTokens,
    signal,
  });
  const blocks = [];
  let finish = null;
  for await (const chunk of stream) {
    if (chunk.type === 'block-end') blocks.push(chunk.block);
    else if (chunk.type === 'finish') {
      finish = chunk.reason;
      if (finish?.kind === 'error' || finish?.kind === 'aborted') {
        const failure = finish.failure;
        throw new Error(failure?.message || failure?.code || '模型请求失败');
      }
      if (finish?.kind === 'length' || finish?.kind === 'max-tokens') {
        throw new Error('模型输出达到 max-tokens 上限，candidate 不完整');
      }
    }
  }
  if (!finish) throw new Error('模型流结束但没有 finish 事件');
  return blocks;
}

/**
 * Run the authoring loop.
 * @returns { ok: true, calls } after the tool reports a rendered artifact, or
 *          { ok: false, error, calls } when the budget or model stalls.
 */
export async function runDirectAuthoring({ llm, selection, prompt, tool, maxTokens = 32_768, timeoutMs = 900_000 }) {
  if (!llm || typeof llm.stream !== 'function') throw new Error('DSH LLM 服务不可用');
  const deadline = Date.now() + Math.max(60_000, timeoutMs);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, deadline - Date.now()));
  const tools = [{
    name: tool.definition.name,
    description: tool.definition.description,
    parameters: tool.definition.parameters,
  }];
  const messages = [{ role: 'user', content: [textBlock(prompt.user)] }];
  let calls = 0;
  let nudged = false;
  try {
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      if (tool.state.lastSuccess) break;
      if (Date.now() >= deadline) throw new Error('模型总时长已用完');
      let blocks;
      try {
        blocks = await streamOnce({ llm, selection, prompt, messages, tools, maxTokens, signal: controller.signal });
      } catch (error) {
        throw new Error(`模型请求失败：${String(error?.message || error)}`);
      }
      const text = blocks.filter((block) => block.type === 'text').map((block) => block.text).join('');
      const toolCalls = blocks.filter((block) => block.type === 'tool-call');
      const assistantContent = [
        ...(text ? [textBlock(text)] : []),
        ...toolCalls,
      ];
      if (!toolCalls.length) {
        if (!nudged && Date.now() < deadline) {
          nudged = true;
          if (assistantContent.length) messages.push(assistantMessage(selection, assistantContent));
          messages.push({ role: 'user', content: [textBlock(NUDGE)] });
          continue;
        }
        throw new Error(text ? '模型只回复了文本，没有调用 archify 工具' : '模型没有调用 archify 工具');
      }
      messages.push(assistantMessage(selection, assistantContent));
      for (const call of toolCalls) {
        calls += 1;
        if (call.name && call.name !== tool.definition.name) {
          messages.push(toolResultMessage(call.id, JSON.stringify({ ok: false, error: `未知工具：${call.name}` }), true));
          continue;
        }
        let args;
        try {
          args = JSON.parse(call.arguments || '{}');
        } catch {
          messages.push(toolResultMessage(call.id, JSON.stringify({ ok: false, error: '工具参数不是合法 JSON' }), true));
          continue;
        }
        let result;
        try {
          result = await tool.definition.execute(args, {});
        } catch (error) {
          result = { ok: false, error: String(error?.message || error) };
        }
        const material = JSON.stringify(result ?? { ok: false, error: 'empty tool result' }).slice(0, 6000);
        messages.push(toolResultMessage(call.id, material, result?.ok === false));
        if (tool.state.lastSuccess) break;
      }
    }
    if (tool.state.lastSuccess) return { ok: true, calls };
    return { ok: false, calls, error: tool.state.lastError || '模型未通过 archify 工具完成校验' };
  } finally {
    clearTimeout(timer);
  }
}
