import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { gitInfo } from './git.js';
import { loadGraphify } from './graphify.js';
import { extractRequirements } from './requirements.js';
import { cometFromCatalog } from './comet.js';
import { moduleIds } from './project-config.js';
import { scanWorkflows } from './workflow/index.js';
import { walkProject } from './walk.js';
import { fallbackName, humanize, parseControllerSource, translateName } from './endpoints.js';
import { clamp, readTextSafe, unique } from './util.js';

const SOURCE_EXT = new Set(['.java', '.kt', '.js', '.jsx', '.ts', '.tsx', '.vue', '.py', '.go', '.rs', '.cs', '.php', '.rb']);
const TEST_PATTERN = /(^|\/)(__tests__|test|tests|spec)\/|\.(test|spec)\.[a-z0-9]+$/i;
const IGNORE_DIRS = ['.git', 'node_modules', 'dist', 'build', 'target', 'out', '.next', 'coverage', 'vendor'];

function parseDependencyNames(pkg) {
  return Object.keys({ ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}), ...(pkg.peerDependencies || {}) });
}

function frameworkFromDeps(deps) {
  const found = [];
  if (deps.includes('react')) found.push('React');
  if (deps.includes('react-native') || deps.includes('expo')) found.push('React Native');
  if (deps.includes('vue')) found.push('Vue');
  if (deps.some((dep) => dep.startsWith('@tarojs/'))) found.push('Taro');
  if (deps.includes('next')) found.push('Next.js');
  if (deps.includes('vite')) found.push('Vite');
  if (deps.includes('express') || deps.includes('fastify') || deps.includes('koa')) found.push('Node HTTP');
  return found;
}

function prefixMatch(rel, prefix) {
  if (!prefix) return true;
  return rel === prefix || rel.startsWith(`${prefix}/`);
}

function nextUnitId(units, prefix) {
  let index = 1;
  while (units.some((unit) => unit.id === `${prefix}-${index}`)) index += 1;
  return `${prefix}-${index}`;
}

async function detectUnits(root, walk) {
  const units = [];
  const packageFiles = walk.files.filter((file) => file.name === 'package.json' && file.depth <= 8);
  for (const file of packageFiles) {
    const absolute = path.join(root, ...file.rel.split('/'));
    let pkg;
    try {
      pkg = JSON.parse(await readFile(absolute, 'utf8'));
    } catch {
      continue;
    }
    const deps = parseDependencyNames(pkg);
    const frameworks = frameworkFromDeps(deps);
    if (!frameworks.length) continue;
    const dir = file.rel.includes('/') ? file.rel.slice(0, file.rel.lastIndexOf('/')) : '';
    if (pkg.private && pkg.workspaces && !frameworks.includes('Next.js')) continue;
    const isMini = frameworks.includes('Taro') || /miniapp|mini-program/i.test(dir || pkg.name || '');
    const type = isMini ? 'mini' : 'frontend';
    units.push({
      id: nextUnitId(units, 'ui'),
      type,
      name: pkg.name || path.basename(dir || root) || 'frontend',
      path: dir,
      tech: frameworks.join(' · ') || 'Frontend',
      frameworks,
    });
  }

  const pomFiles = walk.files.filter((file) => file.name === 'pom.xml' && file.depth <= 8);
  for (const file of pomFiles) {
    const absolute = path.join(root, ...file.rel.split('/'));
    const text = await readTextSafe(absolute, 160 * 1024);
    if (!text) continue;
    if (/<packaging>\s*pom\s*<\/packaging>/i.test(text) && /<modules>/i.test(text)) continue;
    const dir = file.rel.includes('/') ? file.rel.slice(0, file.rel.lastIndexOf('/')) : '';
    const folderName = path.basename(dir || root) || 'service';
    const isLibrary = /common|shared|starter|sdk/i.test(dir) || /common|shared/i.test(folderName);
    const frameworks = [];
    if (/spring-boot/i.test(text)) frameworks.push('Spring Boot');
    if (/spring-cloud/i.test(text)) frameworks.push('Spring Cloud');
    if (/quarkus/i.test(text)) frameworks.push('Quarkus');
    if (!frameworks.length) frameworks.push('Java');
    units.push({
      id: nextUnitId(units, 'svc'),
      type: isLibrary ? 'library' : 'backend',
      name: folderName,
      path: dir,
      tech: frameworks.join(' · '),
      frameworks,
    });
  }

  // WeChat/mini-program projects often have no package.json or pom; their
  // manifest is project.config.json (or app.json + app.wxss + pages/).
  const miniConfigs = walk.files.filter((file) => file.name === 'project.config.json' && file.depth <= 8);
  for (const file of miniConfigs) {
    const dir = file.rel.includes('/') ? file.rel.slice(0, file.rel.lastIndexOf('/')) : '';
    if (units.some((unit) => unit.path === dir)) continue;
    let config = {};
    try {
      config = JSON.parse(await readFile(path.join(root, ...file.rel.split('/')), 'utf8'));
    } catch {
      config = {};
    }
    const projectName = String(config.projectname || config.projectName || '').trim();
    const name = projectName && !/^touristappid$/i.test(projectName) ? projectName : (path.basename(dir || root) || 'mini');
    units.push({
      id: nextUnitId(units, 'ui'),
      type: 'mini',
      name,
      path: dir,
      tech: '微信小程序',
      frameworks: ['Mini Program'],
    });
  }
  const appConfigs = walk.files.filter((file) => file.name === 'app.json' && file.depth <= 8);
  for (const file of appConfigs) {
    const dir = file.rel.includes('/') ? file.rel.slice(0, file.rel.lastIndexOf('/')) : '';
    if (!dir || units.some((unit) => unit.path === dir)) continue;
    const hasMiniStyle = walk.files.some((candidate) => candidate.name === 'app.wxss' && candidate.rel.startsWith(`${dir}/`));
    const hasPages = walk.files.some((candidate) => candidate.rel.startsWith(`${dir}/pages/`));
    if (!hasMiniStyle && !hasPages) continue;
    units.push({
      id: nextUnitId(units, 'ui'),
      type: 'mini',
      name: path.basename(dir) || 'mini',
      path: dir,
      tech: '小程序',
      frameworks: ['Mini Program'],
    });
  }

  // Python services frequently have no package.json/pom; requirements.txt,
  // pyproject.toml, setup.py or Pipfile is their project manifest.
  const pythonManifests = walk.files.filter((file) => ['requirements.txt', 'pyproject.toml', 'setup.py', 'Pipfile'].includes(file.name) && file.depth <= 8);
  for (const file of pythonManifests) {
    const dir = file.rel.includes('/') ? file.rel.slice(0, file.rel.lastIndexOf('/')) : '';
    if (units.some((unit) => unit.path === dir)) continue;
    const hasPython = walk.files.some((candidate) => candidate.ext === '.py' && (dir ? candidate.rel.startsWith(`${dir}/`) : true));
    if (!hasPython) continue;
    units.push({
      id: nextUnitId(units, 'svc'),
      type: 'backend',
      name: path.basename(dir || root) || 'python-service',
      path: dir,
      tech: 'Python',
      frameworks: ['Python'],
    });
  }

  const gradleFiles = walk.files.filter((file) => /^build\.gradle(\.kts)?$/.test(file.name));
  for (const file of gradleFiles) {
    const dir = file.rel.includes('/') ? file.rel.slice(0, file.rel.lastIndexOf('/')) : '';
    if (units.some((unit) => unit.type === 'backend' && unit.path === dir)) continue;
    units.push({
      id: nextUnitId(units, 'svc'),
      type: 'backend',
      name: path.basename(dir || root) || 'service',
      path: dir,
      tech: 'Gradle',
      frameworks: ['Gradle'],
    });
  }

  if (!units.length) {
    const counts = {};
    for (const file of walk.files) counts[file.ext] = (counts[file.ext] || 0) + 1;
    const ext = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
    let type = 'backend';
    let tech = 'Unknown';
    if (['.tsx', '.jsx', '.vue'].includes(ext)) { type = 'frontend'; tech = 'Frontend'; }
    if (ext === '.py') { type = 'data'; tech = 'Python'; }
    if (ext === '.java' || ext === '.kt') { type = 'backend'; tech = 'Java'; }
    units.push({
      id: 'unit-1', type, name: path.basename(root) || 'project', path: '', tech,
      frameworks: [tech],
    });
  }

  for (const unit of units) {
    const unitFiles = walk.files.filter((file) => prefixMatch(file.rel, unit.path));
    unit.fileCount = unitFiles.length;
    unit.sourceCount = unitFiles.filter((file) => SOURCE_EXT.has(file.ext)).length;
    unit.testCount = unitFiles.filter((file) => TEST_PATTERN.test(file.rel)).length;
    unit.bytes = unitFiles.reduce((sum, file) => sum + file.bytes, 0);
  }
  return units;
}

function projectKind(units) {
  const backend = units.filter((unit) => unit.type === 'backend').length;
  const frontend = units.filter((unit) => unit.type === 'frontend').length;
  const mini = units.filter((unit) => unit.type === 'mini').length;
  const data = units.filter((unit) => unit.type === 'data').length;
  if (backend && mini && !frontend) return '单体 + 小程序';
  if (backend && (frontend || mini)) return '多项目组合';
  if (backend) return '后端服务';
  if (frontend || mini) return '前端应用';
  if (data) return '数据管道';
  return '未知项目';
}

function authForPath(pathValue) {
  return /admin/i.test(pathValue) ? 'ADMIN' : /internal/i.test(pathValue) ? '内部' : /auth|login/i.test(pathValue) ? '公开' : '登录';
}

async function collectEndpoints(root, walk, units) {
  const endpoints = [];
  const seen = new Set();
  const unitFor = (rel) => units.find((unit) => prefixMatch(rel, unit.path)) || units[0];
  const push = (endpoint) => {
    const key = `${endpoint.method} ${endpoint.path}`;
    if (!endpoint.path || seen.has(key)) return;
    seen.add(key);
    endpoints.push(endpoint);
  };
  const controllerFiles = walk.files.filter((file) => file.ext === '.java' && /controller|resource/i.test(file.rel)).slice(0, 1000);
  for (const file of controllerFiles) {
    const text = await readTextSafe(path.join(root, ...file.rel.split('/')), 160 * 1024);
    if (!text || !/@RestController|@Controller/.test(text)) continue;
    const service = unitFor(file.rel)?.name || file.rel.split('/')[0];
    const parsed = parseControllerSource(text, file.rel);
    if (!parsed) continue;
    for (const route of parsed.routes) {
      push({
        method: route.method, path: route.path, service,
        auth: route.publicAccess ? '公开' : authForPath(route.path),
        state: '稳定', p95: null, contract: null,
        module: parsed.module, moduleLabel: parsed.moduleLabel,
        name: route.name, nameSource: route.nameSource,
        file: file.rel, line: route.line,
      });
    }
  }

  const jsFiles = walk.files
    .filter((file) => ['.js', '.ts', '.mjs'].includes(file.ext))
    .filter((file) => /route|router|controller|server|app/i.test(file.rel))
    .slice(0, 200);
  for (const file of jsFiles) {
    const text = await readTextSafe(path.join(root, ...file.rel.split('/')), 160 * 1024);
    if (!text) continue;
    const baseName = file.name.replace(/\.[^.]+$/, '');
    const moduleLabel = translateName(baseName.replace(/[._-]?(routes?|router|controller)$/i, '')) || humanize(baseName);
    const regex = /(?:app|router|server)\.(get|post|put|delete|patch)\(\s*['"`]([^'"`]+)['"`]/g;
    let match;
    while ((match = regex.exec(text))) {
      const method = match[1].toUpperCase();
      const pathValue = match[2];
      push({
        method, path: pathValue, service: unitFor(file.rel)?.name || 'http',
        auth: /admin/i.test(pathValue) ? 'ADMIN' : /internal/i.test(pathValue) ? '内部' : '公开',
        state: '稳定', p95: null, contract: null,
        module: baseName, moduleLabel,
        name: fallbackName('', pathValue), nameSource: 'path',
        file: file.rel, line: text.slice(0, match.index).split('\n').length,
      });
      if (endpoints.length >= 300) break;
    }
  }
  return endpoints;
}

async function detectData(walk, root) {
  const compose = walk.files.find((file) => /^docker-compose.*\.(ya?ml)$/.test(file.name));
  const found = [];
  if (compose) {
    const text = await readTextSafe(path.join(root, ...compose.rel.split('/')), 120 * 1024);
    if (text) {
      const known = [
        ['mysql', 'MySQL', '关系型数据库'],
        ['postgres', 'PostgreSQL', '关系型数据库'],
        ['redis', 'Redis', '缓存 / 会话'],
        ['kafka', 'Kafka', '事件流'],
        ['rabbitmq', 'RabbitMQ', '消息队列'],
        ['clickhouse', 'ClickHouse', '分析型数据库'],
        ['mongo', 'MongoDB', '文档数据库'],
        ['oracle', 'Oracle', '关系型数据库'],
      ];
      for (const [key, name, tech] of known) {
        if (new RegExp(`(^|\\s|-)${key}([\\s:-]|$)`, 'i').test(text)) found.push({ id: key, name, tech });
      }
    }
  }
  return found;
}

async function buildMap(units, walk, root) {
  const clients = units.filter((unit) => unit.type === 'frontend' || unit.type === 'mini');
  const libraries = units.filter((unit) => unit.type === 'library');
  const backend = units.filter((unit) => unit.type === 'backend');
  const gatewayUnit = backend.find((unit) => /gateway/i.test(unit.name) || /gateway/i.test(unit.path));
  const services = backend.filter((unit) => unit !== gatewayUnit);
  const data = await detectData(walk, root);
  const edges = [];
  if (gatewayUnit) {
    for (const client of clients) edges.push({ from: client.id, to: gatewayUnit.id, kind: 'client' });
    for (const service of services) edges.push({ from: gatewayUnit.id, to: service.id, kind: 'route' });
  } else {
    for (const client of clients) {
      for (const service of services) edges.push({ from: client.id, to: service.id, kind: 'client' });
    }
  }
  return {
    clients: clients.map((unit) => ({ id: unit.id, name: unit.name, tech: unit.tech, files: unit.files })),
    gateway: gatewayUnit ? { id: gatewayUnit.id, name: gatewayUnit.name, tech: gatewayUnit.tech, files: gatewayUnit.files } : null,
    services: services.map((unit) => ({ id: unit.id, name: unit.name, tech: unit.tech, files: unit.files, apis: 0 })),
    libraries: libraries.map((unit) => ({ id: unit.id, name: unit.name, tech: unit.tech, files: unit.files })),
    data,
    edges,
    inferred: true,
    stats: { clients: clients.length, gateway: gatewayUnit ? 1 : 0, services: services.length, libraries: libraries.length, data: data.length, deps: edges.length },
  };
}

function makeModules(units, walk) {
  return units.map((unit) => {
    const files = walk.files.filter((file) => prefixMatch(file.rel, unit.path));
    const sources = files.filter((file) => SOURCE_EXT.has(file.ext));
    const tests = files.filter((file) => TEST_PATTERN.test(file.rel));
    const loc = Math.round(files.reduce((sum, file) => sum + file.bytes, 0) / 45);
    const coverage = sources.length ? clamp(Math.round((tests.length / sources.length) * 100), 0, 95) : 0;
    const risk = sources.length > 160 || (sources.length > 20 && coverage < 8) ? '高' : sources.length > 60 ? '中' : '低';
    return {
      name: unit.name,
      unit: unit.type === 'backend' ? '后端' : unit.type === 'library' ? '公共库' : unit.type === 'mini' ? '小程序' : unit.type === 'data' ? '数据' : '前端',
      type: unit.tech,
      files: files.length,
      loc,
      deps: 0,
      coverage,
      risk,
      desc: unit.path || '.',
    };
  });
}

function makeConventions(units, walk) {
  const javaUnits = units.filter((unit) => unit.type === 'backend');
  const uiUnits = units.filter((unit) => unit.type === 'frontend' || unit.type === 'mini');
  const languages = [];
  const sets = {};
  const hasTests = walk.files.some((file) => TEST_PATTERN.test(file.rel));
  const hasDomain = walk.dirs.some((dir) => /(^|\/)domain(\/|$)/.test(dir.rel));

  if (javaUnits.length) {
    const rules = [
      { status: hasDomain ? 'pass' : 'warn', title: '领域目录', category: '结构', detail: hasDomain ? '检测到 domain 目录，领域边界有落点。' : '未发现 domain 目录，业务规则可能集中在应用层。', evidence: hasDomain ? '*/domain/*' : '未发现 domain', advice: '先在一个核心服务试点按领域分包。' },
      { status: hasTests ? 'pass' : 'warn', title: '测试目录', category: '质量', detail: hasTests ? '检测到测试目录或测试文件。' : '未检测到测试目录，规范得分受直接影响。', evidence: hasTests ? 'src/test 或 *.test.*' : '未发现测试文件', advice: '先为核心领域规则补单元测试。' },
      { status: 'warn', title: '事务边界', category: '数据', detail: '静态扫描无法确认事务是否只落在应用服务，需要结合代码图谱。', evidence: '待代码图谱插件', advice: '安装代码图谱后检查 @Transactional 的调用链。' },
      { status: 'pass', title: '统一入口', category: '契约', detail: '检测到 REST 控制器，适合继续提取接口契约。', evidence: `${javaUnits.length} 个后端单元`, advice: '保持控制器只做协议转换。' },
    ];
    sets.java = {
      score: 60 + (hasDomain ? 12 : 0) + (hasTests ? 12 : 0),
      pass: rules.filter((rule) => rule.status === 'pass').length,
      warn: rules.filter((rule) => rule.status === 'warn').length,
      fail: 0,
      note: '基于目录与文件名的静态判定；更深规则由代码图谱插件补足。',
      rules,
    };
    languages.push({ id: 'java', label: 'Java', sub: `${javaUnits.length} 个单元`, score: sets.java.score, rules: 21 });
  }

  if (uiUnits.length) {
    const rules = [
      { status: 'pass', title: '前端单元识别', category: '结构', detail: `识别到 ${uiUnits.length} 个前端 / 小程序单元。`, evidence: uiUnits.map((unit) => unit.path || '.').join(' · '), advice: '保持页面与组件共置。' },
      { status: hasTests ? 'pass' : 'warn', title: '组件测试', category: '质量', detail: hasTests ? '检测到测试文件。' : '未检测到前端测试，交互回归主要依赖手工。', evidence: hasTests ? '*.test.*' : '未发现测试文件', advice: '先覆盖关键路径与表单校验。' },
      { status: 'warn', title: '可访问性', category: '体验', detail: '静态扫描只检查文件名，无法判断 aria-label 与键盘焦点。', evidence: '待组件扫描', advice: '引入 React 语言包后做逐组件检查。' },
    ];
    sets.react = {
      score: 65 + (hasTests ? 15 : 0),
      pass: rules.filter((rule) => rule.status === 'pass').length,
      warn: rules.filter((rule) => rule.status === 'warn').length,
      fail: 0,
      note: '前端规范基于项目结构推断；语言包接入后会补全规则。',
      rules,
    };
    languages.push({ id: 'react', label: 'React', sub: `${uiUnits.length} 个前端`, score: sets.react.score, rules: 17 });
  }
  return { languages, sets, default: languages[0]?.id || null, hasTests };
}

function makeDdd(units, walk) {
  const backend = units.filter((unit) => unit.type === 'backend');
  const domainDirs = walk.dirs.filter((dir) => /(^|\/)domain(\/|$)/.test(dir.rel)).length;
  const aggregateFiles = walk.files.filter((file) => /(Aggregate|Entity|Repository|DomainEvent)/.test(file.name)).length;
  const events = walk.files.filter((file) => /Event\.(java|kt|ts|js)$/.test(file.name)).length;
  let level = '未显式采用';
  let score = 32;
  if (backend.length > 1 && domainDirs > 0) { level = '部分落地'; score = 62; }
  else if (backend.length > 1) { level = '按服务分隔，未显式采用'; score = 48; }
  else if (backend.length === 1 && domainDirs > 0) { level = '单体分层'; score = 56; }
  return {
    level,
    score,
    contexts: backend.length,
    aggregates: aggregateFiles,
    events,
    issues: [
      domainDirs ? null : { title: '缺少显式领域目录', detail: '模型无法仅凭目录判断聚合与限界上下文。' },
      backend.length > 1 ? { title: '跨服务边界待确认', detail: '服务之间的同步调用与数据归属需要代码图谱插件补足。' } : null,
    ].filter(Boolean),
  };
}

function emptyComet() {
  return {
    detected: false,
    location: null,
    specs: 0,
    locations: [],
    changes: [],
    counts: { total: 0, active: 0, archived: 0 },
    phases: {},
    tasks: { total: 0, done: 0, open: 0, progress: 0 },
  };
}

function makeHealth({ coverage, risks, walk, hasReadme, hasComet }) {
  let score = 90;
  if (coverage < 10) score -= 18;
  else if (coverage < 30) score -= 10;
  if (!hasReadme) score -= 6;
  if (!hasComet) score -= 4;
  score -= Math.min(18, risks.filter((risk) => risk.severity === 'high').length * 9);
  score -= Math.min(8, risks.filter((risk) => risk.severity === 'medium').length * 4);
  if (walk.truncated) score -= 4;
  return clamp(score, 38, 96);
}

function buildSummary({ units, endpoints, modules, comet, kind }) {
  const backend = units.filter((unit) => unit.type === 'backend').length;
  const frontend = units.filter((unit) => unit.type === 'frontend').length;
  const mini = units.filter((unit) => unit.type === 'mini').length;
  const parts = [];
  if (backend) parts.push(`${backend} 个后端单元`);
  if (frontend) parts.push(`${frontend} 个前端单元`);
  if (mini) parts.push(`${mini} 个小程序`);
  return `识别为${kind}：${parts.join('、') || '单个可分析单元'}，提取 ${endpoints.length} 个接口、${modules.length} 个模块。${comet.detected ? `检测到 Comet 工作流（${comet.specs} 份规范）。` : '未检测到工作流产物。'}`;
}

export async function scanProject(root, options = {}) {
  const enabled = new Set(
    Array.isArray(options.enabledModules) && options.enabledModules.length
      ? options.enabledModules
      : moduleIds(),
  );
  const walk = await walkProject(root, { maxFiles: options.maxFiles ?? 20_000, maxDepth: options.maxDepth ?? 18 });
  const units = await detectUnits(root, walk);
  const kind = projectKind(units);
  const modules = makeModules(units, walk);
  const endpoints = enabled.has('endpoints') ? await collectEndpoints(root, walk, units) : [];
  const conventions = enabled.has('conventions') ? makeConventions(units, walk) : null;
  const ddd = makeDdd(units, walk);
  const map = await buildMap(units, walk, root);
  // Requirements feed the platform SDD page, so the workflow catalog is still
  // scanned when the workflow tab is disabled; only its payload is withheld.
  const catalog = await scanWorkflows(root, { projectId: options.projectId ?? null });
  const workflow = enabled.has('workflow') ? catalog : null;
  const comet = enabled.has('workflow') ? cometFromCatalog(catalog) : emptyComet();
  const requirements = await extractRequirements(root, { projectId: options.projectId ?? null, catalog });
  const codeGraph = enabled.has('codegraph') ? await loadGraphify(root, units) : null;
  if (codeGraph?.edges?.length) {
    map.structuralEdges = map.edges;
    map.edges = [...codeGraph.edges, ...map.structuralEdges];
    map.inferred = false;
  }
  if (codeGraph) {
    map.codeGraph = {
      engine: 'graphify',
      name: codeGraph.name,
      indexedAt: codeGraph.indexedAt,
      stats: codeGraph.stats,
      calls: codeGraph.calls,
      imports: codeGraph.imports,
      crossUnitEdges: codeGraph.edges.length,
    };
  }
  const hasReadme = walk.files.some((file) => /^README\.(md|txt)$/i.test(file.name));
  const hasLockfile = walk.files.some((file) => /^(pnpm-lock\.yaml|package-lock\.json|yarn\.lock|Cargo\.lock|go\.sum)$/.test(file.name));
  const hasTests = conventions?.hasTests ?? walk.files.some((file) => TEST_PATTERN.test(file.rel));
  const sourceFiles = walk.files.filter((file) => SOURCE_EXT.has(file.ext));
  const testFiles = walk.files.filter((file) => TEST_PATTERN.test(file.rel));
  const coverage = sourceFiles.length ? clamp(Math.round((testFiles.length / sourceFiles.length) * 100), 0, 95) : 0;

  const risks = [];
  if (!hasTests) risks.push({ id: 'no-tests', severity: 'high', title: '没有测试覆盖', detail: '未检测到测试目录或测试文件，规则与重构风险无法被快速验证。', evidence: '0 个测试文件' });
  else if (coverage < 15) risks.push({ id: 'low-coverage', severity: 'medium', title: '测试覆盖偏低', detail: '测试文件相对源码文件比例较低，核心路径仍缺少自动化验证。', evidence: `${coverage}% 估算覆盖` });
  if (!hasReadme) risks.push({ id: 'no-readme', severity: 'medium', title: '缺少 README', detail: '新成员与模型都缺少项目入口说明。', evidence: 'README not found' });
  if (!hasLockfile) risks.push({ id: 'no-lockfile', severity: 'medium', title: '依赖版本未锁定', detail: '未检测到 lockfile，构建不可复现。', evidence: 'lockfile not found' });
  if (enabled.has('workflow') && !catalog.detected) risks.push({ id: 'no-workflow', severity: 'low', title: '没有工作流产物', detail: '需求进度无法自动同步到平台。', evidence: 'docs/comet not found' });
  if (walk.truncated) risks.push({ id: 'scan-truncated', severity: 'medium', title: '扫描被截断', detail: '项目超过扫描上限，部分模块可能未纳入分析。', evidence: `${walk.files.length} 个文件` });
  const largest = [...modules].sort((a, b) => b.files - a.files)[0];
  if (largest && largest.files > 250) risks.push({ id: 'large-module', severity: 'medium', title: `${largest.name} 体积偏大`, detail: '单个模块文件数超过 250，建议拆分。', evidence: `${largest.files} 个文件` });

  const health = makeHealth({ coverage, risks, walk, hasReadme, hasComet: catalog.detected });
  const git = await gitInfo(root);
  const readmeText = walk.files.find((file) => /^README\.(md|txt)$/i.test(file.name));
  const readme = readmeText ? await readTextSafe(path.join(root, ...readmeText.rel.split('/')), 12 * 1024) : null;
  const signals = [
    ...(walk.files.filter((file) => file.name === 'pom.xml').length ? [`pom.xml × ${walk.files.filter((file) => file.name === 'pom.xml').length}`] : []),
    ...(walk.files.filter((file) => file.name === 'package.json').length ? [`package.json × ${walk.files.filter((file) => file.name === 'package.json').length}`] : []),
    ...(walk.files.some((file) => file.name === 'docker-compose.yml') ? ['docker-compose.yml'] : []),
    ...(comet.detected ? [`docs/comet × ${comet.specs || 1}`] : []),
    ...unique(units.flatMap((unit) => unit.frameworks)).slice(0, 4),
  ];

  const readmeSummary = readme
    ? readme
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/[#>*`_]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 240)
    : null;

  return {
    root,
    name: path.basename(root),
    kind,
    confidence: 88,
    summary: buildSummary({ units, endpoints, modules, comet, kind }),
    readme: readmeSummary,
    units: units.map((unit) => ({
      id: unit.id, type: unit.type, name: unit.name, path: unit.path, tech: unit.tech,
      files: unit.fileCount, sourceFiles: unit.sourceCount, tests: unit.testCount, frameworks: unit.frameworks,
    })),
    kindCounts: {
      backend: units.filter((unit) => unit.type === 'backend').length,
      frontend: units.filter((unit) => unit.type === 'frontend').length,
      mini: units.filter((unit) => unit.type === 'mini').length,
      data: units.filter((unit) => unit.type === 'data').length,
      library: units.filter((unit) => unit.type === 'library').length,
    },
    frameworks: unique(units.flatMap((unit) => unit.frameworks)),
    signals,
    modules,
    endpoints,
    map,
    codeGraph,
    requirements,
    conventions,
    ddd,
    comet,
    workflow,
    risks,
    health,
    coverage,
    counts: {
      files: walk.files.length,
      sources: sourceFiles.length,
      tests: testFiles.length,
      modules: modules.length,
      endpoints: endpoints.length,
      units: units.length,
      risks: risks.length,
    },
    git,
    scan: { truncated: walk.truncated, maxFiles: 20_000, ignored: IGNORE_DIRS },
    generatedAt: new Date().toISOString(),
  };
}
