/**
 * Build the bounded evidence package handed to the DSH model for Archify
 * authoring. The package contains scan facts, module paths and a small set of
 * key config/source excerpts; it never uploads the repository.
 */
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { readTextSafe, toPosix } from './util.js';

const IGNORED_DIRS = new Set([
  'node_modules', '.git', 'target', 'dist', 'build', 'out', '.next', '.nuxt',
  'coverage', '.arcvista', '.gitnexus', '.idea', '.vscode', '.gradle', '.mvn',
  'vendor', '.cache', 'logs', 'tmp', 'temp',
]);

const CONFIG_NAMES = [
  /^package\.json$/i, /^pom\.xml$/i, /^build\.gradle(\.kts)?$/i, /^go\.mod$/i,
  /^Cargo\.toml$/i, /^pyproject\.toml$/i, /^requirements\.txt$/i, /^composer\.json$/i,
  /^pubspec\.yaml$/i, /^application.*\.(ya?ml|properties)$/i, /^bootstrap.*\.(ya?ml|properties)$/i,
  /^nginx\.conf$/i, /^.*\.conf$/i, /^vite\.config\..*$/i, /^next\.config\..*$/i,
  /^docker-compose.*\.ya?ml$/i, /^Dockerfile$/i,
];

const SOURCE_NAMES = /(controller|handler|route|resource|main|app|index|bootstrap|application|server)\.(java|kt|ts|tsx|js|mjs|go|py|cs|php)$/i;

const CONFIG_BYTES = 6 * 1024;
const CONFIG_TOTAL = 34 * 1024;
const SOURCE_BYTES = 8 * 1024;
const SOURCE_TOTAL = 26 * 1024;

function redactSecrets(text) {
  return String(text)
    .replace(/((?:\b|^)(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|secret[_-]?key)[^\n:=]*\s*[:=]\s*)([^\s#]+)/gim, '$1***')
    .replace(/(\b[\w.-]*(?:SECRET|TOKEN|PASSWORD|PASSWD|APIKEY|API_KEY|ACCESS_KEY)[\w.-]*\s*=\s*)(.+)$/gm, '$1***')
    .replace(/((?:密码|口令|密钥|令牌|账号|账户)\s*[:：=]\s*)([^\s，。；;]+)/g, '$1***')
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/[^:\s/@]+:)([^@\s/]+)(@)/gi, '$1***$3')
    .replace(/(--(?:username|password|token)\s*=?\s*)(\S+)/gi, '$1***');
}

function numbered(text) {
  return text.split('\n').map((line, index) => `${index + 1}: ${line}`).join('\n');
}

async function listFiles(root, relDir, options = {}) {
  const maxDepth = options.maxDepth ?? 4;
  const maxFiles = options.maxFiles ?? 60;
  const base = relDir ? path.join(root, relDir) : root;
  const files = [];
  async function visit(absolute, relative, depth) {
    if (files.length >= maxFiles || depth > maxDepth) return;
    let entries;
    try {
      entries = await readdir(absolute, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (files.length >= maxFiles) return;
      if (entry.name.startsWith('.') || entry.name === '.DS_Store') continue;
      const rel = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        await visit(path.join(absolute, entry.name), rel, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      files.push(toPosix(rel));
    }
  }
  await visit(base, relDir ? toPosix(relDir) : '', 0);
  return files;
}

async function collectConfigs(root, modules) {
  const candidates = new Map();
  const add = (rel, priority) => {
    const normalized = toPosix(rel);
    if (!normalized || candidates.has(normalized)) return;
    const name = path.basename(normalized);
    if (!CONFIG_NAMES.some((pattern) => pattern.test(name))) return;
    if (/^(application|bootstrap)-(dev|local|st)\./i.test(name)) return;
    candidates.set(normalized, priority);
  };
  for (const name of ['package.json', 'pom.xml', 'build.gradle', 'go.mod', 'docker-compose.yml', 'docker-compose.yaml', 'docker-compose.prod.yml', 'README.md']) {
    add(name, 1);
  }
  for (const module of modules) {
    if (!module.desc) continue;
    const files = await listFiles(root, module.desc, { maxDepth: 5, maxFiles: 260 });
    for (const file of files) {
      const name = path.basename(file);
      const gateway = /gateway/i.test(module.name) || /gateway/i.test(file);
      const app = /^(application|bootstrap).*\.(ya?ml|properties)$/i.test(name);
      const prodApp = app && /-prod\./i.test(name);
      const manifest = /^(package\.json|pom\.xml|build\.gradle|go\.mod)$/i.test(name);
      const frontTool = /^(vite\.config|next\.config|nginx\.conf)/i.test(name);
      const priority = gateway && app ? 0 : prodApp ? 1 : (manifest || frontTool) ? 2 : app ? 3 : 4;
      add(file, priority);
    }
  }
  const ordered = [...candidates.entries()].sort((a, b) => a[1] - b[1]).slice(0, 20);
  const configs = [];
  let total = 0;
  for (const [rel] of ordered) {
    if (total >= CONFIG_TOTAL) break;
    const text = await readTextSafe(path.join(root, rel), 64 * 1024);
    if (!text || !text.trim()) continue;
    if (rel === 'README.md') continue;
    const cleaned = redactSecrets(text).slice(0, CONFIG_BYTES);
    if (total + cleaned.length > CONFIG_TOTAL) continue;
    total += cleaned.length;
    configs.push({ path: rel, text: cleaned });
  }
  return configs;
}

async function collectSources(root, modules) {
  const sources = [];
  let total = 0;
  for (const module of modules) {
    if (!module.desc || sources.length >= 10) continue;
    const files = await listFiles(root, module.desc, { maxDepth: 6, maxFiles: 300 });
    const picked = files.filter((file) => SOURCE_NAMES.test(path.basename(file))).slice(0, 2);
    for (const rel of picked) {
      if (sources.length >= 10 || total >= SOURCE_TOTAL) break;
      const text = await readTextSafe(path.join(root, rel), 64 * 1024);
      if (!text || !text.trim()) continue;
      const cleaned = redactSecrets(text).slice(0, SOURCE_BYTES);
      if (total + cleaned.length > SOURCE_TOTAL) continue;
      total += cleaned.length;
      sources.push({ path: rel, text: cleaned });
    }
  }
  return sources;
}

function endpointBlock(endpoints) {
  const grouped = new Map();
  for (const endpoint of endpoints) {
    const service = endpoint.service || 'unknown';
    if (!grouped.has(service)) grouped.set(service, []);
    grouped.get(service).push(endpoint);
  }
  return [...grouped.entries()].map(([service, list]) => {
    const lines = list.slice(0, 16).map((endpoint) => `${endpoint.method} ${endpoint.path}${endpoint.auth ? ` (${endpoint.auth})` : ''}`);
    return `- ${service}（${list.length} 个接口）\n  ${lines.join('\n  ')}`;
  }).join('\n');
}

function mapBlock(map, units = []) {
  const names = new Map((units || []).map((unit) => [unit.id, unit.name]));
  const label = (id) => names.get(id) || id;
  const lines = [];
  if (units?.length) {
    lines.push(`单元索引（关系中的 id → 名称）：${units.map((unit) => `${unit.id}=${unit.name}`).join('；')}`);
  }
  const group = (labelText, items) => {
    if (!items?.length) return;
    lines.push(`${labelText}：${items.map((item) => `${item.name || item.id}${item.tech ? ` (${item.tech})` : ''}`).join(' · ')}`);
  };
  group('客户端/小程序', map.clients);
  if (map.gateway) lines.push(`网关：${map.gateway.name}${map.gateway.tech ? ` (${map.gateway.tech})` : ''}`);
  group('服务', map.services);
  group('公共库', map.libraries);
  group('数据组件', map.data);
  if (map.edges?.length) {
    lines.push(`关系（${map.edges.length}）：`);
    for (const edge of map.edges.slice(0, 48)) {
      const bits = [edge.kind, edge.calls ? `${edge.calls} calls` : '', edge.imports ? `${edge.imports} imports` : ''].filter(Boolean);
      lines.push(`- ${label(edge.from)} -> ${label(edge.to)}${bits.length ? ` [${bits.join(', ')}]` : ''}`);
    }
  }
  return lines.join('\n');
}

function moduleBlock(modules) {
  return modules.map((module) => `- ${module.name} | ${module.unit || module.type || ''} | ${module.files ?? 0} 文件 | ${module.loc ?? 0} 行 | ${module.desc || ''}${module.risk ? ` | 风险:${module.risk}` : ''}`).join('\n');
}

function codeGraphBlock(codeGraph, units = []) {
  if (!codeGraph) return '代码图谱：未接入';
  const names = new Map((units || []).map((unit) => [unit.id, unit.name]));
  const label = (id) => names.get(id) || id;
  const lines = [`代码图谱：${codeGraph.calls ?? 0} calls / ${codeGraph.imports ?? 0} imports；索引于 ${codeGraph.indexedAt || '未知'}`];
  const edges = (codeGraph.edges || []).slice(0, 36);
  for (const edge of edges) {
    lines.push(`- ${label(edge.from)} -> ${label(edge.to)} [${edge.kind}, calls ${edge.calls ?? 0}, imports ${edge.imports ?? 0}]`);
  }
  return lines.join('\n');
}

export async function readReferenceCandidate(root) {
  const candidates = [];
  const inspect = async (file, score) => {
    try {
      const parsed = JSON.parse(await readFile(file, 'utf8'));
      if (!Array.isArray(parsed.components) || !parsed.components.length) return;
      candidates.push({ candidate: parsed, score: score + parsed.components.length });
    } catch {
      // Ignore incomplete historical artifacts.
    }
  };
  try {
    const base = path.join(root, '.archify');
    const entries = await readdir(base, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && /^architecture[-_]/i.test(entry.name)) {
        await inspect(path.join(base, entry.name, 'candidate.json'), 1000);
      }
    }
  } catch {
    // No .archify directory.
  }
  try {
    const base = path.join(root, 'docs', 'architecture');
    const entries = await readdir(base, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const score = /target|proposal|future|draft/i.test(entry.name) ? 100 : /module/i.test(entry.name) ? 300 : 200;
      await inspect(path.join(base, entry.name, 'candidate.json'), score);
    }
  } catch {
    // No docs/architecture directory.
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.candidate || null;
}

function referenceBlock(reference) {
  if (!reference?.components?.length) return '';
  const names = new Map(reference.components.map((component) => [component.id, component.label || component.id]));
  const lines = [
    '# 已有 Archify 参考图（仅作覆盖与关系形状参考）',
    '项目里有一份已验证可渲染的人工 Archify 产物。默认把它的组件、关系、pos/size 以及关系上的 fromSide/toSide/route/via 当作覆盖基线与布局模板：除非事实包证明某个组件不存在或错误，否则不要遗漏、拆分或新增参考图之外的组件；同一个模块只保留一个 component，优先用参考图的中文 label，把事实包里的服务名放进 sublabel 或关系说明。基础设施分组（Nacos、MySQL/Redis/Kafka、OSS 等）和公共库节点按参考图原样保留；只有参考图没有时才合并为一个平台节点。',
    `组件（${reference.components.length}）：`,
  ];
  for (const component of reference.components) {
    const pos = Array.isArray(component.pos) ? `pos=${component.pos.join(',')}` : '';
    const size = Array.isArray(component.size) ? `size=${component.size.join(',')}` : '';
    lines.push(`- ${component.label || component.id} | ${component.type || 'component'} | ${component.sublabel || ''} | id=${component.id}${pos ? ` | ${pos}` : ''}${size ? ` | ${size}` : ''}`);
  }
  if (reference.connections?.length) {
    lines.push(`关系（${reference.connections.length}）：`);
    for (const connection of reference.connections.slice(0, 40)) {
      const routing = [];
      if (connection.fromSide) routing.push(`fromSide=${connection.fromSide}`);
      if (connection.toSide) routing.push(`toSide=${connection.toSide}`);
      if (connection.route) routing.push(`route=${connection.route}`);
      if (connection.via) routing.push(`via=${JSON.stringify(connection.via)}`);
      lines.push(`- ${names.get(connection.from) || connection.from} -> ${names.get(connection.to) || connection.to}${connection.label ? ` [${connection.label}]` : ''}${routing.length ? ` | ${routing.join(' ')}` : ''}`);
    }
  }
  if (reference.cards?.length) {
    lines.push('参考要点卡：');
    for (const card of reference.cards.slice(0, 8)) {
      lines.push(`- ${card.title}：${(card.items || []).slice(0, 3).join('；')}`);
    }
  }
  return redactSecrets(lines.join('\n'));
}

export async function buildArchitectureContext({ project, snapshot, options = {} }) {
  const payload = snapshot?.payload || {};
  const modules = payload.modules || [];
  const endpoints = payload.endpoints || [];
  const filesByModule = new Map();
  const allPaths = new Set();
  for (const module of modules) {
    if (!module.desc) continue;
    const files = await listFiles(project.path, module.desc, { maxDepth: 3, maxFiles: 40 });
    filesByModule.set(module.name, files);
    for (const file of files) allPaths.add(file);
  }
  const configs = await collectConfigs(project.path, modules);
  for (const config of configs) allPaths.add(config.path);
  const sources = options.contextMode === 'sources' ? await collectSources(project.path, modules) : [];
  for (const source of sources) allPaths.add(source.path);
  const sections = [];
  sections.push([
    '# 项目事实',
    `名称：${project.name}`,
    `类型：${payload.kind || project.kind || '未知'}`,
    `技术栈：${(payload.frameworks?.length ? payload.frameworks : project.stack || []).join(' · ') || '未识别'}`,
    `健康度：${snapshot?.health ?? '—'}；覆盖率：${snapshot?.coverage ?? 0}%；模块：${modules.length}；接口：${endpoints.length}`,
    `摘要：${payload.summary || snapshot?.summary || '(无)'}`,
  ].join('\n'));
  if (payload.readme) sections.push(`# README 摘要\n${redactSecrets(String(payload.readme)).slice(0, 1600)}`);
  sections.push(`# 模块清单\n${moduleBlock(modules)}`);
  sections.push(`# 接口清单（按服务，最多 16 条/服务）\n${endpointBlock(endpoints)}`);
  const reference = await readReferenceCandidate(project.path);
  sections.push(`# 结构图事实\n${mapBlock(payload.map || {}, payload.units || [])}`);
  if (reference) sections.push(referenceBlock(reference));
  sections.push(`# 代码图谱\n${codeGraphBlock(payload.codeGraph || payload.map?.codeGraph, payload.units || [])}`);
  if (payload.risks?.length) {
    sections.push(`# 已知风险\n${payload.risks.slice(0, 10).map((risk) => `- ${risk.title || risk.detail || risk}`).join('\n')}`);
  }
  const fileLines = [];
  for (const [name, files] of filesByModule) {
    if (!files.length) continue;
    fileLines.push(`- ${name}：${files.slice(0, 24).join(', ')}`);
  }
  if (fileLines.length) sections.push(`# 模块文件路径（相对仓库根）\n${fileLines.join('\n')}`);
  if (configs.length) {
    sections.push(`# 关键配置/清单\n${configs.map((config) => `=== ${config.path} ===\n${numbered(config.text)}`).join('\n\n')}`);
  }
  if (sources.length) {
    sections.push(`# 关键源码片段\n${sources.map((source) => `=== ${source.path} ===\n${numbered(source.text)}`).join('\n\n')}`);
  }
  sections.push('# 可用证据路径\n以下路径是本次允许引用的源码文件；不要编造其它文件：\n' + [...allPaths].slice(0, 220).join('\n'));
  return {
    text: sections.join('\n\n'),
    paths: [...allPaths],
    stats: {
      modules: modules.length,
      endpoints: endpoints.length,
      configs: configs.length,
      sources: sources.length,
      files: allPaths.size,
      reference: reference?.components?.length || 0,
    },
  };
}

function findNode(artifact, nodeId) {
  return (artifact?.nodes || []).find((node) => node.id === nodeId) || null;
}

function relatedMapNode(payload, node) {
  if (!node) return null;
  const map = payload.map || {};
  const all = [...(map.clients || []), ...(map.services || []), ...(map.libraries || []), ...(map.data || []), ...(map.gateway ? [map.gateway] : [])];
  return all.find((item) => item.id === node.id || item.name === node.label || item.name === node.id) || null;
}

export async function buildDrilldownContext({ project, snapshot, artifact, nodeId, options = {} }) {
  const payload = snapshot?.payload || {};
  const node = findNode(artifact, nodeId);
  if (!node) throw new Error('node_not_found');
  const mapNode = relatedMapNode(payload, node);
  const module = (payload.modules || []).find((item) => item.name === node.label || item.name === node.id || item.name === mapNode?.name) || null;
  const endpoints = (payload.endpoints || []).filter((endpoint) => endpoint.service === node.label || endpoint.service === mapNode?.name || endpoint.service === node.id);
  const incoming = (artifact.connections || []).filter((connection) => connection.to === nodeId);
  const outgoing = (artifact.connections || []).filter((connection) => connection.from === nodeId);
  const neighborIds = new Set([...incoming.map((item) => item.from), ...outgoing.map((item) => item.to)]);
  const neighbors = (artifact.nodes || []).filter((item) => neighborIds.has(item.id));
  const files = module?.desc ? await listFiles(project.path, module.desc, { maxDepth: 4, maxFiles: 80 }) : [];
  const configs = module?.desc ? await collectConfigs(project.path, [{ name: module.name, desc: module.desc }]) : [];
  const sources = options.contextMode === 'sources' && module?.desc ? await collectSources(project.path, [{ name: module.name, desc: module.desc }]) : [];
  const sections = [];
  sections.push(`# 下钻节点\n- 名称：${node.label}\n- ID：${node.id}\n- 类型：${node.kind}\n- 技术：${node.sublabel || mapNode?.tech || '未知'}\n- 标签：${node.tag || '—'}\n- 所属模块：${module ? `${module.name}（${module.desc}，${module.files} 文件，${module.loc} 行` : '未匹配到模块'}`);
  sections.push(`# 上游关系\n${incoming.length ? incoming.map((connection) => `- ${connection.from} -> ${node.label}${connection.label ? ` [${connection.label}]` : ''}`).join('\n') : '无'}`);
  sections.push(`# 下游关系\n${outgoing.length ? outgoing.map((connection) => `- ${node.label} -> ${connection.to}${connection.label ? ` [${connection.label}]` : ''}`).join('\n') : '无'}`);
  sections.push(`# 邻居\n${neighbors.length ? neighbors.map((item) => `- ${item.label} (${item.kind})`).join('\n') : '无'}`);
  sections.push(`# 接口\n${endpoints.length ? endpoints.slice(0, 40).map((endpoint) => `- ${endpoint.method} ${endpoint.path} (${endpoint.auth || '—'})`).join('\n') : '没有提取到接口'}`);
  if (files.length) sections.push(`# 模块文件路径\n${files.slice(0, 80).join('\n')}`);
  if (configs.length) sections.push(`# 模块配置\n${configs.map((config) => `=== ${config.path} ===\n${numbered(config.text)}`).join('\n\n')}`);
  if (sources.length) sections.push(`# 源码片段\n${sources.map((source) => `=== ${source.path} ===\n${numbered(source.text)}`).join('\n\n')}`);
  sections.push(`# 项目上下文\n${[
    `项目：${project.name}`,
    `类型：${payload.kind || project.kind || '未知'}`,
    `技术栈：${(payload.frameworks || project.stack || []).join(' · ') || '未识别'}`,
    `模块总数：${(payload.modules || []).length}；接口总数：${(payload.endpoints || []).length}`,
    `项目摘要：${payload.summary || snapshot?.summary || '(无)'}`,
  ].join('\n')}`);
  return {
    text: sections.join('\n\n'),
    paths: [...new Set([...files, ...configs.map((item) => item.path), ...sources.map((item) => item.path)])],
    node,
    module,
    endpoints,
    stats: { files: files.length, configs: configs.length, sources: sources.length, endpoints: endpoints.length },
  };
}
