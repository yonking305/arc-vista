/**
 * Commit impact analysis: compare two git commits, hand the diff to the DSH
 * model, and store a structured report (functional points, frontend/backend
 * changes, SQL, endpoints, risks, recommendations, process changes).
 *
 * No sub-plugin is required; git is invoked through the same execSafe helper
 * the rest of ArcVista uses.
 */
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execSafe } from './util.js';
import { readSnapshots } from './artifacts.js';

export const IMPACT_DIR = path.join('.arcvista', 'impact');
const REPORT_DIR = path.join(IMPACT_DIR, 'reports');
const REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const MAX_FILES = 400;
const MAX_COMMITS = 60;
const MAX_PATCH_CHARS = 60_000;
const DEFAULT_TOKEN_BUDGET = 16_000;
const TOKEN_CEILING = 32_000;
const SECTION_KEYS = ['features', 'frontend', 'backend', 'database', 'endpoints', 'risks', 'recommendations', 'process'];
const SEVERITIES = new Set(['high', 'medium', 'low']);
const TRUNCATION = /max[-_ ]?tokens|truncat|length/i;

const jobs = new Map();

function gitError(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function runGit(root, args, options = {}) {
  return execSafe('git', ['-C', root, ...args], {
    timeout: options.timeout ?? 20_000,
    maxBuffer: options.maxBuffer ?? 16 * 1024 * 1024,
  });
}

export function validateImpactRef(value) {
  const ref = String(value ?? '').trim();
  if (!ref || ref.length > 200 || ref.startsWith('-') || !REF_PATTERN.test(ref)) {
    throw gitError('无效的分支或提交名。', 'invalid_branch');
  }
  return ref;
}

async function resolveCommit(root, ref) {
  const name = validateImpactRef(ref);
  const result = await runGit(root, ['rev-parse', '--verify', '--quiet', `${name}^{commit}`]);
  if (!result.ok || !result.stdout) throw gitError(`找不到分支或提交：${name}`, 'unknown_branch');
  return result.stdout;
}

/** List local and remote branches with their tip commit and subject. */
export async function listImpactBranches(root) {
  const inside = await runGit(root, ['rev-parse', '--is-inside-work-tree']);
  if (!inside.ok || inside.stdout !== 'true') throw gitError('当前项目不是 Git 仓库，无法比较分支。', 'not_git_repo');
  const current = await runGit(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const format = '%(refname:short)\t%(objectname:short)\t%(committerdate:iso-strict)\t%(subject)\t%(HEAD)\t%(refname)';
  const refs = await runGit(root, ['for-each-ref', `--format=${format}`, 'refs/heads', 'refs/remotes']);
  const branches = [];
  const seen = new Set();
  for (const line of (refs.stdout || '').split('\n')) {
    if (!line.trim()) continue;
    const [name, commit, date, subject, head, fullName] = line.split('\t');
    if (!name || name.endsWith('/HEAD')) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    branches.push({
      name,
      commit: commit || null,
      date: date || null,
      subject: subject || '',
      current: head === '*',
      remote: String(fullName || '').startsWith('refs/remotes/'),
    });
  }
  branches.sort((a, b) => (Number(b.current) - Number(a.current)) || a.name.localeCompare(b.name));
  return { isRepo: true, branches, currentBranch: current.ok && current.stdout && current.stdout !== 'HEAD' ? current.stdout : null };
}

function parseNameStatus(text) {
  const rows = [];
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) continue;
    const parts = line.split('\t');
    const rawStatus = parts[0] || '';
    const status = rawStatus[0] || 'M';
    let pathValue = parts[parts.length - 1] || '';
    if ((status === 'R' || status === 'C') && parts.length >= 3) pathValue = parts[2];
    if (pathValue) rows.push({ path: pathValue, status });
  }
  return rows;
}

function parseNumstat(text) {
  const map = new Map();
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) continue;
    const parts = line.split('\t');
    if (parts.length < 3) continue;
    const additions = parts[0] === '-' ? null : Number(parts[0]);
    const deletions = parts[1] === '-' ? null : Number(parts[1]);
    let file = parts.slice(2).join('\t');
    const arrow = file.lastIndexOf(' => ');
    if (arrow >= 0) {
      const tail = file.slice(arrow + 4);
      file = tail.replace(/[{}]/g, '').trim();
    }
    map.set(file, { additions, deletions });
  }
  return map;
}

function parseCommits(text) {
  return String(text || '').split('\n').filter(Boolean).map((line) => {
    const [hash, author, subject, date] = line.split('\t');
    return { hash, author, subject, date };
  });
}

/**
 * Compare two commit-ish refs (branch, tag or commit hash).
 * The diff is the direct tree change from the base commit to the head commit.
 */
export async function collectImpactDiff(root, baseRef, headRef) {
  const baseName = validateImpactRef(baseRef);
  const headName = validateImpactRef(headRef);
  if (baseName === headName) throw gitError('基准提交和目标提交不能相同。', 'same_branch');
  const [baseCommit, headCommit] = await Promise.all([resolveCommit(root, baseName), resolveCommit(root, headName)]);
  if (baseCommit === headCommit) throw gitError('两个提交相同，没有可分析的差异。', 'no_diff');

  const mergeBaseResult = await runGit(root, ['merge-base', baseCommit, headCommit]);
  const mergeBase = mergeBaseResult.ok && mergeBaseResult.stdout ? mergeBaseResult.stdout : null;
  // Compare the two selected commits directly: the user picks two points on
  // the git graph, so the diff is the tree change from base to head.
  const range = `${baseCommit}..${headCommit}`;

  const [nameStatus, numstat, commitLog, patch, baseMeta, headMeta, headIsAncestor] = await Promise.all([
    runGit(root, ['diff', '--name-status', '-M', baseCommit, headCommit]),
    runGit(root, ['diff', '--numstat', '-M', baseCommit, headCommit]),
    runGit(root, ['log', '--format=%h\t%an\t%s\t%cI', '--max-count', '60', range]),
    runGit(root, ['diff', '--unified=2', '--no-color', '-M', baseCommit, headCommit], { maxBuffer: 32 * 1024 * 1024 }),
    runGit(root, ['log', '-1', '--format=%H\t%h\t%s\t%an\t%cI', baseCommit]),
    runGit(root, ['log', '-1', '--format=%H\t%h\t%s\t%an\t%cI', headCommit]),
    runGit(root, ['merge-base', '--is-ancestor', headCommit, baseCommit]),
  ]);

  const numbers = parseNumstat(numstat.ok ? numstat.stdout : '');
  const files = parseNameStatus(nameStatus.ok ? nameStatus.stdout : '').map((file) => ({
    ...file,
    additions: numbers.get(file.path)?.additions ?? null,
    deletions: numbers.get(file.path)?.deletions ?? null,
  }));
  const commits = parseCommits(commitLog.ok ? commitLog.stdout : '');
  const rawPatch = patch.ok ? patch.stdout : '';
  const truncatedFiles = files.length > MAX_FILES;
  const truncatedPatch = rawPatch.length > MAX_PATCH_CHARS;
  const notes = [];
  if (!mergeBase) notes.push('两个提交没有共同祖先，已直接比较两棵目录树。');
  if (headIsAncestor.ok) {
    notes.push('目标提交是基准提交的祖先：差异方向为「基准 → 目标」，表示回退到更早提交的变化。');
  }
  if (truncatedFiles) notes.push(`改动文件较多，报告只包含前 ${MAX_FILES} 个文件。`);
  if (truncatedPatch) notes.push(`差异补丁较长，已截断到 ${MAX_PATCH_CHARS} 个字符。`);
  if (!nameStatus.ok) notes.push(`读取文件变更失败：${nameStatus.stderr || '未知错误'}`);

  const describeCommit = (result) => {
    const [full, short, subject, author, date] = String(result.stdout || '').split('\t');
    return { commit: full || null, short: short || null, subject: subject || '', author: author || '', date: date || '' };
  };

  const additions = files.reduce((sum, file) => sum + (file.additions || 0), 0);
  const deletions = files.reduce((sum, file) => sum + (file.deletions || 0), 0);

  return {
    base: { name: baseName, ...describeCommit(baseMeta) },
    head: { name: headName, ...describeCommit(headMeta) },
    mergeBase,
    range,
    diff: {
      stats: { files: files.length, additions, deletions },
      files: files.slice(0, MAX_FILES),
      commits: commits.slice(0, MAX_COMMITS),
      patch: rawPatch.slice(0, MAX_PATCH_CHARS),
      truncated: truncatedFiles || truncatedPatch,
    },
    notes,
  };
}

const GRAPH_LIMIT = 200;

/** Newest-first commit graph across all refs, with lane layout for drawing. */
export async function listImpactGraph(root, { limit = GRAPH_LIMIT } = {}) {
  const inside = await runGit(root, ['rev-parse', '--is-inside-work-tree']);
  if (!inside.ok || inside.stdout !== 'true') throw gitError('当前项目不是 Git 仓库，无法读取提交图。', 'not_git_repo');
  const [currentResult, countResult, logResult, refsResult] = await Promise.all([
    runGit(root, ['rev-parse', '--abbrev-ref', 'HEAD']),
    runGit(root, ['rev-list', '--all', '--count']),
    runGit(root, ['log', '--all', '--topo-order', '--max-count', String(limit), '--format=%H%x1f%h%x1f%P%x1f%an%x1f%aI%x1f%s'], { maxBuffer: 16 * 1024 * 1024 }),
    runGit(root, ['for-each-ref', '--format=%(objectname)\t%(refname)\t%(refname:short)', 'refs/heads', 'refs/remotes', 'refs/tags']),
  ]);
  const total = Number(countResult.stdout) || 0;
  const refsByHash = new Map();
  for (const line of (refsResult.stdout || '').split('\n')) {
    if (!line.trim()) continue;
    const [hash, full, short] = line.split('\t');
    if (!hash || !full || full.endsWith('/HEAD')) continue;
    const type = full.startsWith('refs/heads/') ? 'branch' : full.startsWith('refs/remotes/') ? 'remote' : full.startsWith('refs/tags/') ? 'tag' : 'ref';
    if (!refsByHash.has(hash)) refsByHash.set(hash, []);
    refsByHash.get(hash).push({ name: short || full, type });
  }
  const currentBranch = currentResult.ok && currentResult.stdout && currentResult.stdout !== 'HEAD' ? currentResult.stdout : null;
  const commits = [];
  for (const line of (logResult.stdout || '').split('\n')) {
    if (!line.trim()) continue;
    const [hash, short, parentsRaw, author, date, subject] = line.split('\x1f');
    if (!hash) continue;
    const refs = (refsByHash.get(hash) || []).slice();
    if (currentBranch && refs.some((ref) => ref.type === 'branch' && ref.name === currentBranch)) {
      refs.unshift({ name: `HEAD → ${currentBranch}`, type: 'head' });
    }
    commits.push({
      hash,
      short: short || hash.slice(0, 7),
      parents: (parentsRaw || '').split(' ').filter(Boolean),
      author: author || '',
      date: date || '',
      subject: subject || '',
      refs,
    });
  }
  if (!currentBranch && commits.length) {
    const headResult = await runGit(root, ['rev-parse', 'HEAD']);
    const headFull = headResult.ok ? headResult.stdout : null;
    const headRow = commits.find((row) => row.hash === headFull);
    if (headRow) headRow.refs.unshift({ name: 'HEAD', type: 'head' });
  }

  // Lay out lanes so the client can draw the graph without re-deriving it.
  const known = new Set(commits.map((row) => row.hash));
  const lanes = [];
  let maxLane = 0;
  const rows = [];
  for (const row of commits) {
    let lane = lanes.indexOf(row.hash);
    const startedHere = lane < 0;
    if (startedHere) {
      lane = lanes.length;
      lanes.push(row.hash);
    }
    const linesBefore = lanes.map((value, index) => (value ? index : null)).filter((index) => index !== null && !(startedHere && index === lane));
    const parents = row.parents.filter((parent) => known.has(parent));
    const links = [];
    const first = parents[0] || null;
    if (first) {
      const existing = lanes.indexOf(first);
      if (existing >= 0 && existing !== lane) {
        lanes[lane] = null;
        links.push({ from: lane, to: existing });
      } else {
        lanes[lane] = first;
      }
    } else {
      lanes[lane] = null;
    }
    for (const parent of parents.slice(1)) {
      let target = lanes.indexOf(parent);
      if (target < 0) {
        target = lanes.length;
        lanes.push(parent);
      }
      if (target !== lane) links.push({ from: lane, to: target });
    }
    while (lanes.length && lanes[lanes.length - 1] == null) lanes.pop();
    const linesAfter = lanes.map((value, index) => (value ? index : null)).filter((index) => index !== null);
    maxLane = Math.max(maxLane, lane, ...linesAfter, ...links.map((link) => link.to));
    rows.push({ ...row, lane, linesBefore, linesAfter, links });
  }

  return {
    isRepo: true,
    currentBranch,
    total,
    truncated: total > commits.length,
    maxLane,
    commits: rows,
  };
}

function clip(value, max = 400) {
  return Array.from(String(value ?? '')).slice(0, max).join('');
}

function sanitizeFiles(value) {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[\n,]/) : [];
  return [...new Set(list.map((item) => clip(String(item ?? '').trim(), 240)).filter(Boolean))].slice(0, 30);
}

function sanitizeItems(value, { risk = false } = {}) {
  if (!Array.isArray(value)) return [];
  const items = [];
  for (const entry of value) {
    if (items.length >= 30) break;
    if (typeof entry === 'string') {
      const title = clip(entry.replace(/\s+/g, ' ').trim(), 180);
      if (title) items.push({ title, detail: '', files: [], ...(risk ? { severity: 'medium' } : {}) });
      continue;
    }
    if (!entry || typeof entry !== 'object') continue;
    const title = clip(entry.title || entry.name || entry.point || entry.summary || '', 180).trim();
    const detail = clip(entry.detail || entry.description || entry.impact || entry.note || entry.suggestion || '', 1800).trim();
    if (!title && !detail) continue;
    const item = {
      title: title || clip(detail.replace(/\s+/g, ' '), 80),
      detail,
      files: sanitizeFiles(entry.files || entry.changes || entry.paths),
    };
    if (risk) item.severity = SEVERITIES.has(entry.severity) ? entry.severity : 'medium';
    if (!risk && SEVERITIES.has(entry.priority)) item.priority = entry.priority;
    items.push(item);
  }
  return items;
}

/** Normalize whatever the model returned into the eight fixed sections. */
export function sanitizeImpactReport(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const report = { summary: clip(source.summary || source.overview || '', 1500).trim() };
  for (const key of SECTION_KEYS) report[key] = sanitizeItems(source[key], { risk: key === 'risks' });
  return report;
}

function buildSnapshotContext(snapshot) {
  const payload = snapshot?.payload;
  if (!payload) return '';
  const modules = (payload.modules || []).slice(0, 30).map((module) => `${module.unit || ''}:${module.name || ''}`).join('、');
  const endpoints = (payload.endpoints || []).slice(0, 30).map((endpoint) => `${endpoint.method || ''} ${endpoint.path || ''}`).join('、');
  const lines = [];
  if (modules) lines.push(`已知模块：${clip(modules, 1200)}`);
  if (endpoints) lines.push(`已知接口：${clip(endpoints, 1200)}`);
  return lines.join('\n');
}

export function buildImpactPrompt({ project, diff, snapshot }) {
  const lines = [];
  lines.push(`项目：${project?.name || ''}（${project?.projectType || 'unknown'}）`);
  lines.push(`比较：基准提交 ${diff.base.name} (${diff.base.short || diff.base.commit}) → 目标提交 ${diff.head.name} (${diff.head.short || diff.head.commit})`);
  lines.push(`合并基点：${diff.mergeBase || '无'}`);
  lines.push(`改动统计：${diff.diff.stats.files} 个文件，+${diff.diff.stats.additions} / -${diff.diff.stats.deletions}，${diff.diff.commits.length} 个提交`);
  if (diff.diff.commits.length) {
    lines.push('提交记录：');
    for (const commit of diff.diff.commits) lines.push(`- ${commit.hash} ${commit.subject}（${commit.author}）`);
  }
  lines.push('改动文件：');
  for (const file of diff.diff.files) {
    const counts = file.additions == null && file.deletions == null ? '' : ` (+${file.additions ?? '?'}/-${file.deletions ?? '?'})`;
    lines.push(`- [${file.status}] ${file.path}${counts}`);
  }
  const snapshotContext = buildSnapshotContext(snapshot);
  if (snapshotContext) {
    lines.push('项目快照上下文（用于识别影响的模块与接口）：');
    lines.push(snapshotContext);
  }
  lines.push('差异补丁（可能被截断）：');
  lines.push(diff.diff.patch || '(没有文本差异)');
  lines.push('', '请输出一个 JSON 对象，键固定为：summary, features, frontend, backend, database, endpoints, risks, recommendations, process。');
  lines.push('每个数组项形状：{"title":"...","detail":"...","files":["相对路径"],"severity":"high|medium|low"}；');
  lines.push('severity 只用于 risks（风险等级），recommendations 可用 "priority":"high|medium|low"。');
  lines.push('要求：');
  lines.push('1. 只根据上面的差异内容总结，不要编造未出现的文件、接口或数据库改动；无法确定的写“需人工确认”。');
  lines.push('2. features 梳理这次本地分支改动对应的需求功能点（按功能聚合，不要逐文件罗列）。');
  lines.push('3. frontend 列前端改动（页面、组件、状态、样式、路由）；backend 列后端改动（Controller/Service/Mapper/Job/配置）。');
  lines.push('4. database 列数据库与 SQL 变更（迁移脚本、表结构、索引、数据修复），没有就返回空数组。');
  lines.push('5. endpoints 列新增/修改/删除的 HTTP 接口与出入参变化；process 列可能受影响的业务流程。');
  lines.push('6. risks 从兼容性、数据、权限、并发、事务、性能、发布顺序、回滚、测试缺口等角度给出风险，尽可能具体并引用文件；');
  lines.push('   recommendations 给出可执行的实施/发布/验证建议，按优先级排序。');
  lines.push('7. summary 用 3-5 句话概括本次改动的范围与最大风险。');
  lines.push('8. 全部使用中文，输出纯 JSON，不要 Markdown 代码块。');
  return lines.join('\n');
}

const IMPACT_SYSTEM = '你是严谨的研发变更评审专家。只根据给出的 git 差异做影响分析，只输出请求的 JSON 对象，不要 Markdown 代码块或解释。';

function reportKey(baseCommit, headCommit) {
  return `${baseCommit.slice(0, 12)}__${headCommit.slice(0, 12)}`;
}

async function saveImpactReport(root, report) {
  const dir = path.join(root, REPORT_DIR);
  await mkdir(dir, { recursive: true });
  const key = reportKey(report.base.commit, report.head.commit);
  const payload = JSON.stringify(report, null, 2);
  await writeFile(path.join(dir, `${key}.json`), payload, 'utf8');
  await writeFile(path.join(root, IMPACT_DIR, 'latest.json'), payload, 'utf8');
  return { key, file: path.join(REPORT_DIR, `${key}.json`) };
}

export async function readImpactReport(root, { base, head } = {}) {
  try {
    let file = path.join(root, IMPACT_DIR, 'latest.json');
    if (base && head) {
      const [baseCommit, headCommit] = await Promise.all([resolveCommit(root, base), resolveCommit(root, head)]);
      file = path.join(root, REPORT_DIR, `${reportKey(baseCommit, headCommit)}.json`);
      await access(file);
    }
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

export function getImpactJob(projectId) {
  return jobs.get(projectId) || null;
}

function jobView(job) {
  return {
    id: job.id,
    status: job.status,
    stage: job.stage,
    progress: job.progress,
    base: job.base,
    head: job.head,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    durationMs: job.durationMs,
    error: job.error,
    model: job.model,
  };
}

async function callImpactModel(llm, prompt, options) {
  if (!llm || typeof llm.callJson !== 'function') {
    throw new Error('当前没有可用的 DSH 模型，无法生成影响分析报告。');
  }
  let budget = Number(options.maxTokens) || DEFAULT_TOKEN_BUDGET;
  const request = () => llm.callJson({
    prompt,
    system: IMPACT_SYSTEM,
    maxTokens: budget,
    temperature: 0.2,
    options: {
      modelSelection: options.modelSelection || null,
      timeoutMs: options.modelTimeoutMs || options.timeoutMs,
    },
  });
  let result = await request();
  if (!result?.ok && TRUNCATION.test(String(result?.meta?.error || '')) && budget < TOKEN_CEILING) {
    budget = Math.min(budget * 2, TOKEN_CEILING);
    result = await request();
  }
  if (!result?.ok) throw new Error(result?.meta?.error || '模型调用失败或不可用。');
  const parsed = result.parsed || result.data || result.json || null;
  if (!parsed || typeof parsed !== 'object') throw new Error('模型没有返回可解析的 JSON 报告。');
  return { parsed, meta: result.meta || null };
}

/**
 * Start a background impact analysis. Rejects synchronously for invalid
 * input or a running job; git/model failures land in job.error.
 */
export function startImpactJob({ project, base, head, llm, options = {} }) {
  const baseName = validateImpactRef(base);
  const headName = validateImpactRef(head);
  if (baseName === headName) throw gitError('基准提交和目标提交不能相同。', 'same_branch');
  const existing = jobs.get(project.id);
  if (existing?.status === 'running') throw gitError('影响分析正在进行中，请等待完成。', 'running');
  const job = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    status: 'running',
    stage: '收集 Git 差异',
    progress: 4,
    base: baseName,
    head: headName,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    durationMs: null,
    error: null,
    model: null,
  };
  jobs.set(project.id, job);

  const execute = async () => {
    const started = Date.now();
    const diff = await collectImpactDiff(project.path, baseName, headName);
    job.stage = '读取项目快照';
    job.progress = 24;
    const snapshots = await readSnapshots(project.path).catch(() => []);
    const snapshot = snapshots[0] || null;

    job.stage = '模型分析差异并生成报告';
    job.progress = 40;
    const prompt = buildImpactPrompt({ project, diff, snapshot });
    const { parsed, meta } = await callImpactModel(llm, prompt, options);
    if (meta?.model) job.model = { provider: meta.provider, model: meta.model };

    job.stage = '整理并保存报告';
    job.progress = 90;
    const report = {
      id: reportKey(diff.base.commit, diff.head.commit),
      createdAt: new Date().toISOString(),
      project: { id: project.id, name: project.name },
      base: diff.base,
      head: diff.head,
      mergeBase: diff.mergeBase,
      diff: diff.diff,
      notes: diff.notes,
      model: job.model,
      report: sanitizeImpactReport(parsed),
    };
    await saveImpactReport(project.path, report);
    job.status = 'ready';
    job.stage = '完成';
    job.progress = 100;
    job.finishedAt = new Date().toISOString();
    job.durationMs = Date.now() - started;
  };

  execute().catch((error) => {
    job.status = 'failed';
    job.stage = '失败';
    job.error = String(error?.message || error);
    job.finishedAt = new Date().toISOString();
    job.durationMs = Math.max(0, Date.now() - new Date(job.startedAt).getTime());
  });

  return { started: true, job: jobView(job) };
}

export function impactJobView(projectId) {
  const job = jobs.get(projectId);
  return job ? jobView(job) : null;
}
