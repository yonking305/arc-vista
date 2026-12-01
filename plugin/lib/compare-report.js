/**
 * LLM-generated comparison report for two immutable snapshots.
 * Reports are cached under <project>/.arcvista/reports/ so the same pair can be
 * reopened without another model call.
 */
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

const REPORT_DIR = '.arcvista/reports';
const REPORT_VERSION = 1;

function versionKey(version) {
  return String(version || 'unknown').replace(/^#/, '').replace(/[^a-zA-Z0-9._-]/g, '_') || 'unknown';
}

function reportPath(projectPath, from, to) {
  return path.join(projectPath, REPORT_DIR, `compare-${versionKey(from)}-${versionKey(to)}.json`);
}

export async function readCompareReport(projectPath, from, to) {
  try {
    const data = JSON.parse(await readFile(reportPath(projectPath, from, to), 'utf8'));
    if (!data || data.status !== 'ready' || !data.report) return null;
    return data;
  } catch {
    return null;
  }
}

export async function listCompareReports(projectPath) {
  const dir = path.join(projectPath, REPORT_DIR);
  let files = [];
  try { files = await readdir(dir); } catch { return []; }
  const items = [];
  for (const file of files) {
    if (!file.startsWith('compare-') || !file.endsWith('.json')) continue;
    try {
      const data = JSON.parse(await readFile(path.join(dir, file), 'utf8'));
      if (data?.status === 'ready' && data.report) items.push(data);
    } catch { /* ignore broken cache entries */ }
  }
  return items.sort((a, b) => String(b.generatedAt || '').localeCompare(String(a.generatedAt || '')));
}

export async function saveCompareReport(projectPath, data) {
  const dir = path.join(projectPath, REPORT_DIR);
  await mkdir(dir, { recursive: true });
  const target = reportPath(projectPath, data.from, data.to);
  const temp = `${target}.${process.pid}.tmp`;
  await writeFile(temp, `${JSON.stringify({ ...data, reportVersion: REPORT_VERSION }, null, 2)}\n`, 'utf8');
  await rename(temp, target);
  return target;
}

function clean(value, limit) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, limit);
}

function list(value, limit = 8) {
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string' && item.trim()).map((item) => clean(item, 600)).slice(0, limit) : [];
}

function parseJson(text) {
  const raw = String(text || '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(raw.slice(start, end + 1)); } catch { return null; }
}

function compact(value, depth = 0) {
  if (depth > 3) return '[truncated]';
  if (typeof value === 'string') return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => compact(item, depth + 1));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).slice(0, 24).map(([key, entry]) => [key, compact(entry, depth + 1)]));
  }
  return value;
}

function buildPrompt(project, from, to, diff) {
  const facts = {
    project: project.name,
    from: {
      version: from.version,
      createdAt: from.createdAt,
      health: from.health,
      endpointCount: from.endpointCount,
      moduleCount: from.moduleCount,
      riskCount: from.riskCount,
      coverage: from.coverage,
      summary: from.summary,
    },
    to: {
      version: to.version,
      createdAt: to.createdAt,
      health: to.health,
      endpointCount: to.endpointCount,
      moduleCount: to.moduleCount,
      riskCount: to.riskCount,
      coverage: to.coverage,
      summary: to.summary,
    },
    delta: diff.delta,
    changes: compact(diff.changes),
  };
  const context = JSON.stringify(facts, null, 2).slice(0, 32_000);
  return [
    '你是严谨的系统版本对比分析师。请比较同一项目两个快照之间的变化，并输出一个 JSON 对象，不要输出 Markdown。',
    '只依据给出的快照事实，不要编造不存在的接口、模块、风险或业务。',
    '字段：',
    'title（中文标题，40字以内）、verdict（只能是 改善/持平/退化/需关注 之一）、summary（中文，120-220字）、',
    'highlights（3-6 条中文要点）、changes（最多12项，每项 {area: 接口|模块|风险|质量|架构, title, detail, impact: positive|neutral|negative}）、',
    'risks（0-6 条需要关注的中文风险）、recommendation（中文，给出下一步建议，120字以内）。',
    '优先解释变化对研发、发布和系统边界的影响；没有变化的维度不要强行编造。',
    '',
    '快照事实：',
    context,
  ].join('\n');
}

function normalize(data, from, to) {
  const verdicts = ['改善', '持平', '退化', '需关注'];
  const reports = data && typeof data === 'object' ? data : {};
  const changes = Array.isArray(reports.changes)
    ? reports.changes.filter((item) => item && typeof item === 'object').slice(0, 12).map((item) => ({
      area: clean(item.area, 30) || '架构',
      title: clean(item.title, 120) || '变化',
      detail: clean(item.detail, 800),
      impact: ['positive', 'neutral', 'negative'].includes(item.impact) ? item.impact : 'neutral',
    }))
    : [];
  return {
    title: clean(reports.title, 80) || `版本对比：${from.version} → ${to.version}`,
    verdict: verdicts.includes(reports.verdict) ? reports.verdict : '需关注',
    summary: clean(reports.summary, 1200),
    highlights: list(reports.highlights, 6),
    changes,
    risks: list(reports.risks, 6),
    recommendation: clean(reports.recommendation, 800),
  };
}

export async function generateCompareReport({ llm, project, from, to, diff, options = {} }) {
  if (!llm || typeof llm.stream !== 'function') {
    throw new Error('DSH LLM 服务不可用：插件宿主没有拿到 llm 服务。');
  }
  const model = await llm.resolveSelection?.(options.modelSelection);
  if (!model?.provider || !model?.model) {
    throw new Error('没有可用的 DSH 模型，请先在 DSH 设置中配置模型。');
  }
  const startedAt = Date.now();
  const started = new Date(startedAt).toISOString();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.min(Math.max(Number(options.timeoutMs) || 600_000, 30_000), 3_600_000));
  const maxTokens = Math.min(Math.max(Number(options.maxTokens) || 4_096, 1_024), 393_216);
  let text = '';
  let finished = false;
  try {
    const stream = llm.stream({
      provider: model.provider,
      model: model.model,
      reasoningEffort: model.reasoningEffort,
      system: '你是严谨的系统版本对比分析师。只输出请求的 JSON。',
      messages: [{ role: 'user', content: [{ type: 'text', text: buildPrompt(project, from, to, diff) }] }],
      temperature: 0.2,
      maxTokens,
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
    const parsed = parseJson(text);
    if (!parsed) throw new Error('模型没有返回合法的 JSON 对比报告');
    const report = normalize(parsed, from, to);
    return {
      status: 'ready',
      from: from.version,
      to: to.version,
      report,
      model: { provider: model.provider, model: model.model },
      generatedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
      startedAt: started,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export { reportPath };
