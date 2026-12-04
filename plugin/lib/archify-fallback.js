/**
 * Deterministic scan fallback for the system portrait.
 *
 * The primary path is the scoped Archify authoring agent (see archify-jobs).
 * On hosts where that agent cannot call tools, the portrait must not disappear:
 * build a candidate from the deterministic scan map and let the official
 * Archify CLI render it at the standard quality profile. The fallback is
 * explicit in the artifact source (`scan-fallback`), never silently replacing
 * an agent-authored diagram.
 */
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseReceipt, runArchifyCli } from './archify-cli.js';
import { repositoryMeta, sanitizeCandidate } from './portrait.js';

function safeId(value, fallback) {
  const text = String(value || fallback || 'node').replace(/[^a-zA-Z0-9_-]/g, '-');
  return /^[a-zA-Z]/.test(text) ? text : `n-${text}`;
}

function component(type, item, index, row, prefix) {
  const [x, y] = [60 + (index % 4) * 220, row];
  return {
    id: safeId(item.id, `${prefix}-${index + 1}`),
    type,
    label: String(item.name || item.id || `${prefix} ${index + 1}`).slice(0, 48),
    sublabel: String(item.tech || item.type || '').slice(0, 48) || undefined,
    pos: [x, y + Math.floor(index / 4) * 90],
    size: [160, 60],
  };
}

export function applyLayeredLayout(components) {
  if (!Array.isArray(components) || !components.length) return components;
  const layered = {
    clients: components.filter((item) => item.type === 'frontend' || item.type === 'mini'),
    gateway: components.find((item) => item.type === 'cloud'),
    services: components.filter((item) => item.type === 'backend'),
    libraries: components.filter((item) => item.type === 'external'),
    data: components.filter((item) => item.type === 'database'),
  };
  let rowY = 60;
  const clientRows = Math.max(1, Math.ceil(layered.clients.length / 5));
  layered.clients.forEach((item, index) => {
    item.pos = [60 + (index % 5) * 300, rowY + Math.floor(index / 5) * 120];
    item.size = [180, 60];
  });
  rowY += clientRows * 120 + 60;
  if (layered.gateway) {
    layered.gateway.pos = [60, rowY];
    layered.gateway.size = [Math.max(600, Math.min(5, layered.clients.length) * 300), 70];
    rowY += 130;
  }
  layered.services.forEach((item, index) => {
    item.pos = [60 + (index % 4) * 300, rowY + Math.floor(index / 4) * 140];
    item.size = [180, 60];
  });
  if (layered.services.length) rowY += Math.ceil(layered.services.length / 4) * 140 + 20;
  layered.libraries.forEach((item, index) => {
    item.pos = [60 + (index % 4) * 300, rowY];
    item.size = [180, 60];
  });
  if (layered.libraries.length) rowY += 120;
  layered.data.forEach((item, index) => {
    item.pos = [60 + (index % 4) * 300, rowY];
    item.size = [180, 60];
  });
  const assigned = new Set([
    ...layered.clients, ...layered.services, ...layered.libraries, ...layered.data,
    ...(layered.gateway ? [layered.gateway] : []),
  ]);
  const rest = components.filter((item) => !assigned.has(item));
  if (rest.length) {
    rowY += 120;
    rest.forEach((item, index) => {
      item.pos = [60 + (index % 4) * 300, rowY + Math.floor(index / 4) * 120];
      item.size = [180, 60];
    });
  }
  return components;
}

export function buildCandidate(project, snapshot) {
  const payload = snapshot?.payload || {};
  const map = payload.map || {};
  const modules = payload.modules || [];
  const moduleByName = new Map(modules.map((module) => [module.name, module]));
  const components = [];
  const seen = new Set();
  const add = (item) => {
    if (!item || seen.has(item.id)) return;
    seen.add(item.id);
    const module = moduleByName.get(item.label);
    if (module) item.tag = `${module.files ?? 0} 文件`;
    components.push(item);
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

  if (components.length > 18) components.length = 18;
  applyLayeredLayout(components);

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

/** Build, persist and render the deterministic fallback candidate for a version. */
export async function runScanFallback({ dir, project, snapshot, version }) {
  const repository = await repositoryMeta(project, snapshot);
  const candidate = sanitizeCandidate(buildCandidate(project, snapshot), project, repository);
  if (!candidate?.components?.length) return { ok: false, error: '扫描候选为空' };
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'candidate.json'), `${JSON.stringify(candidate, null, 2)}\n`, 'utf8');
  const htmlPath = path.join(dir, 'architecture.html');
  const result = await runArchifyCli({
    cwd: dir,
    args: ['deliver', 'architecture', 'candidate.json', 'architecture.html', '--json', '--quality', 'standard'],
    timeoutMs: 240_000,
  });
  const receipt = parseReceipt(result.stdout);
  const ok = !result.error && receipt?.ok !== false && existsSync(htmlPath);
  if (!ok) {
    const detail = receipt?.error || result.stderr || result.error?.message || 'Archify 扫描候选校验未通过';
    return { ok: false, error: String(detail).slice(0, 600) };
  }
  return {
    ok: true,
    htmlPath,
    componentCount: candidate.components.length,
    connectionCount: candidate.connections?.length || 0,
    candidate,
    version,
  };
}
