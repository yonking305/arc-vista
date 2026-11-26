import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { execSafe } from './util.js';

const STAGE_MAP = {
  spec: '分析',
  plan: '设计',
  tasks: '设计',
  implement: '开发',
  verify: '验收',
  archive: '上线',
  done: '上线',
};

function scalar(yaml, key) {
  const match = String(yaml).match(new RegExp(`^\\s*${key}\\s*:\\s*['"]?([^'"\\n#]+)`, 'm'));
  return match ? match[1].trim() : null;
}

function parseState(text) {
  if (!text) return null;
  const results = [...text.matchAll(/result:\s*(passed|failed|blocked)/g)].map((match) => match[1]);
  const passed = results.filter((result) => result === 'passed').length;
  const blocked = results.filter((result) => result === 'blocked').length;
  return {
    name: scalar(text, 'name'),
    phase: scalar(text, 'phase'),
    status: scalar(text, 'status'),
    stage: scalar(text, 'stage'),
    targetAt: scalar(text, 'target_at') || scalar(text, 'target_date'),
    blockedReason: scalar(text, 'blocked_reason') || scalar(text, 'blocker'),
    total: results.length,
    passed,
    blocked,
  };
}

function stageFor(state) {
  const raw = state?.status === 'done' || state?.phase === 'archive' || state?.phase === 'done'
    ? 'done'
    : (state?.stage || state?.phase || 'spec').toLowerCase();
  return STAGE_MAP[raw] || '分析';
}

function progressFor(state) {
  if (!state) return 0;
  if (state.status === 'done' || state.phase === 'archive' || state.phase === 'done') return 100;
  if (state.total > 0) return Math.max(0, Math.min(100, Math.round((state.passed / state.total) * 100)));
  return 0;
}

function titleFor(text, fallback) {
  const capability = String(text).match(/^#\s+Capability:\s*(.+)$/m)?.[1]?.trim();
  const purpose = String(text).match(/^##\s+Purpose\s*\n+([^\n]+)/m)?.[1]?.trim();
  const label = capability || fallback;
  return (purpose ? `${label} · ${purpose}` : label).slice(0, 240);
}

function toIso(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

async function gitMeta(root, relative) {
  const inside = await execSafe('git', ['-C', root, 'rev-parse', '--is-inside-work-tree']);
  if (!inside.ok || inside.stdout !== 'true') return {};
  const first = await execSafe('git', ['-C', root, 'log', '--reverse', '--format=%aI', '--', relative], { timeout: 12_000 });
  const last = await execSafe('git', ['-C', root, 'log', '-1', '--format=%aI', '--', relative], { timeout: 12_000 });
  const author = await execSafe('git', ['-C', root, 'log', '-1', '--format=%an', '--', relative], { timeout: 12_000 });
  const firstLine = first.ok ? first.stdout.split('\n').filter(Boolean)[0] : null;
  const lastLine = last.ok ? last.stdout.trim() : null;
  return {
    startedAt: toIso(firstLine),
    lastActivityAt: toIso(lastLine),
    owner: author.ok && author.stdout ? author.stdout : null,
  };
}

async function fileMeta(root, relative) {
  try {
    const info = await stat(path.join(root, ...relative.split('/')));
    return { startedAt: info.birthtime?.toISOString?.() || info.mtime.toISOString(), lastActivityAt: info.mtime.toISOString(), owner: null };
  } catch {
    return {};
  }
}

export async function extractRequirements(root) {
  const specsDir = path.join(root, 'docs', 'comet', 'specs');
  let entries = [];
  try {
    entries = await readdir(specsDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const stateFile = path.join(root, 'docs', 'comet', 'comet-state.yaml');
  let state = null;
  try { state = parseState(await readFile(stateFile, 'utf8')); } catch { state = null; }
  const requirements = [];
  for (const entry of entries.filter((item) => item.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const relative = `docs/comet/specs/${entry.name}/spec.md`;
    let text = '';
    try { text = await readFile(path.join(root, ...relative.split('/')), 'utf8'); } catch { continue; }
    const git = await gitMeta(root, relative);
    const meta = Object.keys(git).length ? git : await fileMeta(root, relative);
    const startedAt = meta.startedAt || null;
    const targetAt = toIso(state?.targetAt);
    const progress = progressFor(state);
    const lastActivityAt = meta.lastActivityAt || null;
    let estimatedFinishAt = null;
    if (!targetAt && startedAt && progress > 0) {
      const elapsed = Date.now() - new Date(startedAt).getTime();
      estimatedFinishAt = new Date(new Date(startedAt).getTime() + elapsed / (progress / 100)).toISOString();
    }
    requirements.push({
      id: `COMET-${entry.name}`.slice(0, 32),
      title: titleFor(text, entry.name),
      stage: stageFor(state),
      progress,
      ownerName: meta.owner || '未指定',
      startedAt,
      targetAt,
      estimatedFinishAt,
      blockedReason: state?.blockedReason || (state?.blocked > 0 ? `${state.blocked} 项验收阻塞` : null),
      lastActivityAt,
      source: 'comet',
    });
  }
  return requirements;
}
