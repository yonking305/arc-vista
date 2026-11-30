import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const ARCHIFY = path.join(ROOT, 'skills', 'archify', 'bin', 'archify.mjs');

function safeId(value, fallback) {
  const text = String(value || fallback || 'node').replace(/[^a-zA-Z0-9_-]/g, '-');
  return /^[a-zA-Z]/.test(text) ? text : `n-${text}`;
}

function component(type, item, index, row, prefix) {
  const positions = { frontend: [60 + (index % 4) * 220, 40], cloud: [60 + (index % 4) * 220, 180], backend: [300 + (index % 4) * 220, 180], external: [300 + (index % 4) * 220, 320], database: [60 + (index % 4) * 220, 460] };
  const [x, y] = positions[type] || [60 + (index % 4) * 220, row];
  return {
    id: safeId(item.id, `${prefix}-${index + 1}`),
    type,
    label: String(item.name || item.id || `${prefix} ${index + 1}`).slice(0, 48),
    sublabel: String(item.tech || item.type || '').slice(0, 48) || undefined,
    pos: [x, y + Math.floor(index / 4) * 90],
    size: [160, 60],
  };
}

export function buildCandidate(project, snapshot) {
  const payload = snapshot?.payload || {};
  const map = payload.map || {};
  const components = [];
  const seen = new Set();
  const add = (componentItem) => {
    if (!componentItem || seen.has(componentItem.id)) return;
    seen.add(componentItem.id);
    components.push(componentItem);
  };

  (map.clients || []).forEach((item, index) => add(component('frontend', item, index, 40, 'client')));
  if (map.gateway) add(component('cloud', map.gateway, 0, 160, 'gateway'));
  (map.services || []).forEach((item, index) => add(component('backend', item, index, 280, 'service')));
  (map.libraries || []).forEach((item, index) => add(component('external', item, index, 400, 'library')));
  (map.data || []).forEach((item, index) => add(component('database', item, index, 520, 'data')));

  if (components.length < 3) {
    (payload.modules || []).slice(0, 12).forEach((item, index) => add(component('backend', { id: `module-${index + 1}`, name: item.name, tech: item.type }, index, 2, 'module')));
  }
  if (!components.length) {
    components.push({ id: 'application', type: 'backend', label: project.name, sublabel: project.kind || 'application', pos: [460, 280], size: [160, 60] });
  }

  // Archify's renderer is sensitive to dense overlapping graphs. Keep the
  // overview legible: at most 8 components in a clean 4-column grid.
  if (components.length > 8) components.length = 8;
  components.forEach((item, index) => {
    item.pos = [80 + (index % 4) * 240, 60 + Math.floor(index / 4) * 140];
    item.size = [180, 60];
  });

  const connections = [];
  const componentIds = new Set(components.map((item) => item.id));
  (map.edges || []).forEach((edge, index) => {
    const from = safeId(edge.from, 'from');
    const to = safeId(edge.to, 'to');
    if (!componentIds.has(from) || !componentIds.has(to) || from === to) return;
    connections.push({
      id: `edge-${index + 1}`,
      from,
      to,
      variant: edge.kind === 'calls' || edge.kind === 'imports' ? 'emphasis' : 'dashed',
    });
  });

  const internal = components.filter((item) => item.type !== 'frontend').map((item) => item.id);
  const services = components.filter((item) => item.type === 'backend').map((item) => item.id);
  const risks = (payload.risks || []).slice(0, 5);
  return {
    schema_version: 1,
    diagram_type: 'architecture',
    meta: {
      title: `${project.name} · 系统总体架构`,
      subtitle: `${payload.kind || project.kind || 'application'} · ${components.length} components`,
      output: 'architecture.html',
      locale: 'zh-CN',
      quality_profile: 'standard',
    },
    components,
    boundaries: [],
    connections,
    cards: [
      { dot: 'cyan', title: '项目', items: [`类型：${payload.kind || project.kind || '待识别'}`, `技术栈：${(payload.frameworks || project.stack || []).slice(0, 4).join(' · ') || '未识别'}`] },
      { dot: 'emerald', title: '规模', items: [`模块：${(payload.modules || []).length}`, `接口：${(payload.endpoints || []).length}`, `覆盖率：${snapshot?.coverage ?? 0}%`] },
      ...(risks.length ? [{ dot: 'rose', title: '风险', items: risks.map((risk) => String(risk.title || risk.detail || risk).slice(0, 80)) }] : []),
    ],
  };
}

function runDeliver(cwd) {
  return new Promise((resolve) => {
    execFile(process.execPath, [ARCHIFY, 'deliver', 'architecture', 'candidate.json', 'architecture.html', '--quality', 'standard', '--json'], {
      cwd,
      timeout: 120_000,
      maxBuffer: 4 * 1024 * 1024,
    }, (error, stdout, stderr) => resolve({ error, stdout: String(stdout || ''), stderr: String(stderr || '') }));
  });
}

export function buildNativeArchitecture(project, snapshot) {
  const payload = snapshot?.payload || {};
  const map = payload.map || {};
  const endpoints = payload.endpoints || [];
  const modules = payload.modules || [];
  const moduleFiles = new Map(modules.map((item) => [item.name, item.files || 0]));
  const fileCount = (node) => node.files || moduleFiles.get(node.name) || 0;
  const endpointCount = (node) => endpoints.filter((endpoint) => endpoint.service === node.name).length;
  const clients = (map.clients || []).slice(0, 4).map((node) => ({
    id: node.id, name: node.name, tech: node.tech || '客户端',
    category: 'CLIENT · 接入', files: fileCount(node), endpoints: endpointCount(node),
  }));
  const gateway = map.gateway ? {
    id: map.gateway.id, name: map.gateway.name, tech: map.gateway.tech || 'Gateway',
    category: 'GATEWAY · 入口', files: fileCount(map.gateway), endpoints: endpointCount(map.gateway),
  } : null;
  const services = (map.services || []).slice(0, 6).map((node) => ({
    id: node.id, name: node.name, tech: node.tech || 'Service',
    category: '服务 · SERVICE', files: fileCount(node), endpoints: endpointCount(node) || node.apis || 0,
  }));
  const data = (map.data || []).slice(0, 3).map((node) => ({
    id: node.id, name: node.name, tech: node.tech || 'Data',
    category: 'DATA · 存储', files: fileCount(node), endpoints: 0,
  }));
  const edges = (map.edges || []).map((edge) => ({ from: edge.from, to: edge.to, kind: edge.kind || 'dep' }));
  return {
    title: `${project.name} · 系统总体架构`,
    subtitle: `${payload.kind || project.kind || 'application'} · ${clients.length + services.length + data.length + (gateway ? 1 : 0)} components`,
    clients, gateway, services, data, edges,
    stats: { endpoints: endpoints.length, services: services.length, snapshot: snapshot?.version || null },
    snapshot: snapshot?.version || null,
  };
}

export async function ensurePortrait(project, snapshot) {
  if (!snapshot?.version) return { ok: false, error: 'snapshot_required', html: null };
  const cacheDir = path.join(project.path, '.arcvista', 'portraits');
  const version = String(snapshot.version).replace(/[^a-zA-Z0-9_-]/g, '_');
  const htmlPath = path.join(cacheDir, `${version}.html`);
  if (existsSync(htmlPath)) return { ok: true, html: await readFile(htmlPath, 'utf8'), cached: true };
  await mkdir(cacheDir, { recursive: true });
  const workDir = path.join(cacheDir, `work-${version}`);
  await mkdir(workDir, { recursive: true });
  const candidate = buildCandidate(project, snapshot);
  await writeFile(path.join(workDir, 'candidate.json'), `${JSON.stringify(candidate, null, 2)}\n`, 'utf8');
  const result = await runDeliver(workDir);
  if (result.error || !existsSync(path.join(workDir, 'architecture.html'))) {
    return {
      ok: false,
      error: result.stderr || result.error?.message || 'archify_failed',
      html: `<!doctype html><meta charset="utf-8"><style>body{background:#131710;color:#ece7d9;font:14px/1.6 system-ui;padding:32px}h2{font-family:serif;font-weight:400}</style><h2>架构图生成失败</h2><p>Archify 没有生成可用的架构图。</p><pre>${String(result.stderr || result.error?.message || '').replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))}</pre>`,
    };
  }
  const html = await readFile(path.join(workDir, 'architecture.html'), 'utf8');
  await writeFile(htmlPath, html, 'utf8');
  return { ok: true, html, cached: false };
}
