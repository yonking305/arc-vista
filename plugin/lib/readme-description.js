/**
 * Summarize a project README with the current DSH model for the import dialog.
 * The README is read-only and never persisted by this module.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { cleanDescriptionText } from './manifest.js';
import { TAG_CATALOG, normalizeProjectConfig } from './project-config.js';

const README_NAMES = ['README.md', 'readme.md', 'README.MD', 'Readme.md'];
const TYPE_ALIASES = {
  mixed: 'mixed',
  混合型: 'mixed',
  backend: 'backend',
  纯后端: 'backend',
  frontend: 'frontend',
  纯前端: 'frontend',
};

function fallbackConfig(detected = null) {
  const stack = Array.isArray(detected?.stack) ? detected.stack : [];
  const tags = stack.filter((tag) => TAG_CATALOG.includes(tag));
  const config = normalizeProjectConfig({ tags }, { detected });
  return { projectType: config.projectType, tags: config.tags };
}

function extractJson(text) {
  const raw = String(text || '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(raw.slice(start, end + 1)); } catch { return null; }
}

async function readReadme(root) {
  for (const name of README_NAMES) {
    try {
      const text = await readFile(path.join(root, name), 'utf8');
      if (text.trim()) return text;
    } catch { /* try the next spelling */ }
  }
  return null;
}

export async function describeReadme({ llm, root, name, detected = null, timeoutMs = 90_000, maxTokens = 700 }) {
  if (!root) throw new Error('project_path_required');
  const fallback = fallbackConfig(detected);
  const readme = await readReadme(root);
  if (!readme) return { available: false, reason: 'readme_missing', ...fallback };
  const source = cleanDescriptionText(readme).slice(0, 16_000);
  if (source.length < 20) return { available: false, reason: 'readme_empty', ...fallback };
  if (!llm || typeof llm.stream !== 'function') throw new Error('DSH LLM 服务不可用');
  const selection = await llm.resolveSelection?.();
  if (!selection?.provider || !selection?.model) throw new Error('没有可用的 DSH 模型，请先在 DSH 设置中配置模型。');
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(Math.max(Number(timeoutMs) || 90_000, 15_000), 300_000));
  let text = '';
  let finished = false;
  try {
    const stream = llm.stream({
      provider: selection.provider,
      model: selection.model,
      reasoningEffort: selection.reasoningEffort,
      system: '你是严谨的项目描述编辑。只输出请求的 JSON。',
      messages: [{ role: 'user', content: [{ type: 'text', text: [
        '请根据下面的 README 内容，为这个项目写一段中文描述，并判断项目类型与技术标签。',
        '项目类型只能是 mixed（混合型：多渠道前端 + 后端微服务）、backend（纯后端）、frontend（纯前端）。',
        `技术标签只能从以下目录选择：${TAG_CATALOG.join('、')}。`,
        '描述要求：80-160 字；说明项目解决的问题、主要能力与关键技术/形态；只依据 README，不要编造；不要 Markdown、HTML、徽章或链接。',
        '输出 JSON：{"description":"...","projectType":"mixed","tags":["React","Vite"]}',
        '',
        `项目目录名：${name || path.basename(root)}`,
        'README：',
        source,
      ].join('\n') }] }],
      temperature: 0.2,
      maxTokens: Math.min(Math.max(Number(maxTokens) || 700, 256), 8_000),
      signal: controller.signal,
    });
    for await (const chunk of stream) {
      if (chunk.type === 'text-delta') text += chunk.text;
      if (chunk.type === 'finish') {
        finished = true;
        if (chunk.reason?.kind === 'error' || chunk.reason?.kind === 'aborted') {
          throw new Error(chunk.reason.failure?.message || chunk.reason.failure?.code || '模型调用失败');
        }
        if (chunk.reason?.kind !== 'stop') throw new Error(`模型以 ${chunk.reason?.kind || 'unknown'} 结束`);
      }
    }
    if (!finished) throw new Error('模型流结束但没有 finish');
    const parsed = extractJson(text);
    const description = cleanDescriptionText(parsed?.description).slice(0, 320);
    if (!description) throw new Error('模型没有返回有效的项目描述');
    const config = normalizeProjectConfig({
      projectType: TYPE_ALIASES[parsed?.projectType] || parsed?.projectType,
      tags: parsed?.tags,
    }, { detected });
    const tags = config.tags.filter((tag) => TAG_CATALOG.includes(tag));
    return {
      available: true,
      description,
      projectType: config.projectType,
      tags: tags.length ? tags : fallback.tags,
      source: 'readme-llm',
      model: { provider: selection.provider, model: selection.model },
      durationMs: Date.now() - started,
    };
  } finally {
    clearTimeout(timer);
  }
}
