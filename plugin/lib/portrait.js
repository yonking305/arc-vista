import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeVersion, updateSnapshotArchitecture, versionFolder } from './artifacts.js';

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
  const modules = payload.modules || [];
  const moduleByName = new Map(modules.map((module) => [module.name, module]));
  const components = [];
  const seen = new Set();
  const add = (componentItem) => {
    if (!componentItem || seen.has(componentItem.id)) return;
    seen.add(componentItem.id);
    const module = moduleByName.get(componentItem.label);
    if (module) componentItem.tag = `${module.files ?? 0} 文件`;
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
      { dot: 'cyan', title: '项目', items: [`类型：${payload.kind || project.kind || '待识别'}`, `技术栈：${(payload.frameworks || project.stack || []).slice(0, 4).join(' · ') || '未识别'}`, `模块：${modules.length}`] },
      { dot: 'emerald', title: '规模', items: [`接口：${(payload.endpoints || []).length}`, `文件：${modules.reduce((total, module) => total + (module.files || 0), 0)}`, `覆盖率：${snapshot?.coverage ?? 0}%`] },
      { dot: 'amber', title: '依赖', items: [`结构关系：${(map.edges || []).length} 条`, map.codeGraph?.crossUnitEdges ? `代码图谱：${map.codeGraph.crossUnitEdges} 条跨单元边` : '代码图谱：未接入', (map.data || []).length ? `数据组件：${(map.data || []).map((item) => item.name).slice(0, 4).join(' · ')}` : '数据组件：未识别'] },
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

function deliveryFailure(result) {
  const stdout = String(result?.stdout || '').trim();
  if (stdout.startsWith('{')) {
    try {
      const parsed = JSON.parse(stdout);
      const message = parsed.error || parsed.diagnostics?.[0]?.message;
      if (message) return String(message).slice(0, 500);
    } catch {
      // Fall through to stderr.
    }
  }
  return String(result?.stderr || result?.error?.message || 'archify_failed').trim().slice(0, 500);
}

export async function generateArchitectureArtifact(project, snapshot, options = {}) {
  const version = normalizeVersion(options.version || snapshot?.version);
  const folder = versionFolder(version);
  const dir = path.join(project.path, '.arcvista', 'archify', folder);
  const candidatePath = path.join(dir, 'candidate.json');
  const htmlPath = path.join(dir, 'architecture.html');
  const statusPath = path.join(dir, 'status.json');
  await mkdir(dir, { recursive: true });
  const candidate = buildCandidate(project, snapshot);
  await writeFile(candidatePath, `${JSON.stringify(candidate, null, 2)}\n`, 'utf8');
  const startedAt = new Date().toISOString();
  const base = {
    version,
    folder,
    status: 'pending',
    startedAt,
    generatedAt: null,
    finishedAt: null,
    artifact: 'architecture.html',
    candidate: 'candidate.json',
    componentCount: candidate.components.length,
    connectionCount: candidate.connections.length,
    generator: 'archify',
    error: null,
  };
  await writeFile(statusPath, `${JSON.stringify(base, null, 2)}\n`, 'utf8');

  let result = null;
  let error = null;
  try {
    result = await (options.deliver || runDeliver)(dir);
  } catch (failure) {
    error = String(failure?.message || failure);
  }
  if (!error && result?.error) error = deliveryFailure(result);
  const ready = !error && existsSync(htmlPath);
  if (!ready && !error) error = 'architecture.html 未生成';
  const status = {
    ...base,
    status: ready ? 'ready' : 'failed',
    generatedAt: ready ? new Date().toISOString() : null,
    finishedAt: new Date().toISOString(),
    error: ready ? null : error,
  };
  await writeFile(statusPath, `${JSON.stringify(status, null, 2)}\n`, 'utf8');
  const result_ = { ...status, dir, candidatePath, htmlPath: ready ? htmlPath : null };
  await updateSnapshotArchitecture(project.path, version, result_).catch(() => {});
  return result_;
}
