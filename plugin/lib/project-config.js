/**
 * Project type, analysis module and tag catalog.
 *
 * This module is the single source of truth for:
 * - the three user-facing project types and their default modules;
 * - the seven analysis modules that map to project-detail tabs;
 * - the suggested technology tag catalog.
 *
 * The browser client reads the same data through GET /api/config.
 */

export const PROJECT_TYPES = [
  {
    id: 'mixed',
    label: '混合型',
    labelEn: 'Mixed',
    description: '多渠道前端 + 后端微服务，代码在同一根目录',
  },
  {
    id: 'backend',
    label: '纯后端',
    labelEn: 'Backend',
    description: '只有服务端代码',
  },
  {
    id: 'frontend',
    label: '纯前端',
    labelEn: 'Frontend',
    description: '只有客户端/页面代码',
  },
];

export const MODULE_CATALOG = [
  { id: 'overview', label: '概览', labelEn: 'Overview', description: '健康度与关键指标', descriptionEn: 'Health and key metrics', removable: false, analysis: null },
  { id: 'portrait', label: '系统画像', labelEn: 'Portrait', description: '系统架构与节点下钻', descriptionEn: 'Architecture and drilldown', removable: true, analysis: 'archify' },
  { id: 'codegraph', label: '代码图谱', labelEn: 'Code graph', description: 'Graphify 代码关系图', descriptionEn: 'Graphify relationship graph', removable: true, analysis: 'graphify' },
  { id: 'endpoints', label: '接口清单', labelEn: 'Endpoints', description: '接口、服务与鉴权', descriptionEn: 'Routes, services and auth', removable: true, analysis: 'endpoints', backendOnly: true },
  { id: 'conventions', label: '规范', labelEn: 'Conventions', description: '按语言的静态规则', descriptionEn: 'Static rules by language', removable: true, analysis: 'conventions' },
  { id: 'wiki', label: '业务 Wiki', labelEn: 'Business Wiki', description: '业务 Wiki 条目', descriptionEn: 'Business Wiki entries', removable: true, analysis: 'wiki' },
  { id: 'process', label: '业务流程', labelEn: 'Business process', description: '业务域与流程图', descriptionEn: 'Business domains and flow graphs', removable: true, analysis: 'process' },
  { id: 'impact', label: '影响分析', labelEn: 'Impact analysis', description: '分支差异影响分析报告', descriptionEn: 'Branch diff impact report', removable: true, analysis: null, onDemand: true },
  { id: 'workflow', label: '工作流 (Comet)', labelEn: 'Workflow (Comet)', description: 'Comet / OpenSpec 工作流', descriptionEn: 'Comet / OpenSpec workflows', removable: true, analysis: 'workflow' },
];

export const DEFAULT_MODULES = {
  mixed: ['overview', 'portrait', 'codegraph', 'endpoints', 'conventions', 'wiki', 'process', 'impact', 'workflow'],
  backend: ['overview', 'portrait', 'codegraph', 'endpoints', 'conventions', 'wiki', 'process', 'impact', 'workflow'],
  frontend: ['overview', 'portrait', 'codegraph', 'conventions', 'wiki', 'process', 'impact', 'workflow'],
};

export const TAG_CATALOG = [
  'Vue',
  'React',
  'Vite',
  'Java',
  'Spring Boot',
  'Spring Cloud',
  'Mini Program',
  'Python',
  'React Native',
  'Taro',
  'TypeScript',
  'Next.js',
  'Angular',
  'Svelte',
  'Node.js',
  'Go',
  'Rust',
  '.NET',
  'PHP',
  'Flutter',
  'FastAPI',
  'Django',
  'Docker',
  'Kubernetes',
];

const TYPE_IDS = new Set(PROJECT_TYPES.map((type) => type.id));
const MODULE_ORDER = MODULE_CATALOG.map((module) => module.id);
const CONFIG_SOURCES = new Set(['default', 'model', 'manual']);
const FRONTEND_STACK = /React|Vue|Angular|Svelte|Next|Nuxt|Taro|Flutter|React Native/i;
const BACKEND_STACK = /Java|Spring|Node HTTP|Go|Rust|\.NET|PHP|Python|FastAPI|Django|Maven|Gradle/i;

export function moduleIds() {
  return [...MODULE_ORDER];
}

export function isKnownModule(id) {
  return MODULE_ORDER.includes(id);
}

export function projectTypeLabel(id, lang = 'zh') {
  const type = PROJECT_TYPES.find((item) => item.id === id);
  if (!type) return String(id || '');
  return lang === 'en' ? type.labelEn : type.label;
}

export function moduleLabel(id, lang = 'zh') {
  const module = MODULE_CATALOG.find((item) => item.id === id);
  if (!module) return String(id || '');
  return lang === 'en' ? module.labelEn : module.label;
}

function stackMatches(stack, pattern) {
  return stack.some((item) => pattern.test(String(item)));
}

export function inferProjectType(detected = null) {
  const source = detected && typeof detected === 'object' ? detected : {};
  const type = String(source.type || '').toLowerCase();
  const stack = Array.isArray(source.stack) ? source.stack : [];
  const hasFrontend = stackMatches(stack, FRONTEND_STACK);
  const hasBackend = stackMatches(stack, BACKEND_STACK);

  if (type === 'fullstack') return 'mixed';
  if (type === 'frontend') return 'frontend';
  if (type === 'backend' || type === 'data') return 'backend';
  if (type === 'node') {
    if (hasFrontend && hasBackend) return 'mixed';
    if (hasBackend) return 'backend';
    if (hasFrontend) return 'frontend';
    return 'mixed';
  }
  if (hasFrontend && hasBackend) return 'mixed';
  if (hasFrontend) return 'frontend';
  if (hasBackend) return 'backend';
  return 'mixed';
}

function cleanTags(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const tags = [];
  for (const item of value) {
    const text = String(item ?? '')
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .trim()
      .slice(0, 40);
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(text);
    if (tags.length >= 20) break;
  }
  return tags;
}

export function normalizeProjectConfig(input = {}, { detected = null } = {}) {
  const source = input && typeof input === 'object' ? input : {};
  const requestedType = TYPE_IDS.has(source.projectType) ? source.projectType : null;
  const projectType = requestedType || inferProjectType(detected);
  const tags = cleanTags(source.tags);
  const requestedModules = Array.isArray(source.enabledModules)
    ? source.enabledModules.filter((id) => isKnownModule(id))
    : null;
  // Defaults/model configs pick up newly introduced modules (such as impact
  // analysis) automatically; only a manual selection is kept verbatim.
  const mergeDefaults = source.configSource === 'default' || source.configSource === 'model';
  const enabledModules = requestedModules?.length
    ? MODULE_ORDER.filter((id) => id === 'overview'
      || requestedModules.includes(id)
      || (mergeDefaults && DEFAULT_MODULES[projectType].includes(id)))
    : [...DEFAULT_MODULES[projectType]];

  return {
    projectType,
    tags,
    enabledModules,
    configSource: CONFIG_SOURCES.has(source.configSource) ? source.configSource : 'manual',
    configUpdatedAt: source.configUpdatedAt || new Date().toISOString(),
  };
}
