/**
 * Controller parsing helpers for the endpoint list.
 *
 * The scanner records one entry per HTTP route. Grouping by controller and a
 * readable Chinese label both need the source around the mapping annotation,
 * so the same parser is shared by scanner output and on-read enrichment of
 * snapshots produced before this field existed.
 */
import path from 'node:path';
import { readTextSafe } from './util.js';
import { walkProject } from './walk.js';

const TOKEN_ZH = {
  get: '获取', fetch: '获取', read: '读取', list: '列表', page: '分页', query: '查询', search: '搜索',
  add: '新增', create: '创建', save: '保存', update: '更新', edit: '修改', modify: '修改', delete: '删除',
  remove: '删除', del: '删除', export: '导出', import: '导入', upload: '上传', download: '下载',
  login: '登录', logout: '登出', register: '注册', reset: '重置', change: '变更', bind: '绑定', unbind: '解绑',
  send: '发送', verify: '验证', validate: '校验', check: '检查', test: '测试', tree: '树',
  info: '信息', detail: '详情', detailInfo: '详情', status: '状态', enable: '启用', disable: '停用',
  refresh: '刷新', sync: '同步', build: '构建', preview: '预览', publish: '发布', cancel: '取消',
  close: '关闭', open: '打开', approve: '审批', reject: '驳回', assign: '分配', grant: '授权',
  copy: '复制', move: '移动', sort: '排序', count: '数量', stat: '统计', statistics: '统计', rank: '排行',
  distribution: '分布', summary: '概览', overview: '概览', dashboard: '看板', workbench: '工作台',
  profile: '个人中心', avatar: '头像', password: '密码', passwd: '密码', sms: '短信', code: '验证码',
  social: '社交', tenant: '租户', client: '客户端', captcha: '验证码', email: '邮箱', mail: '邮件',
  phone: '手机号', mobile: '手机号', role: '角色', user: '用户', menu: '菜单', dept: '部门',
  post: '岗位', dict: '字典', data: '数据', config: '参数', setting: '设置', settings: '设置',
  notice: '公告', log: '日志', online: '在线', job: '任务', task: '任务', server: '服务', cache: '缓存',
  file: '文件', oss: '存储', order: '订单', product: '商品', pay: '支付', payment: '支付',
  finance: '财务', logistics: '物流', mall: '商城', app: '应用', web: '网站', api: '接口',
  system: '系统', monitor: '监控', tool: '工具', auth: '认证', workflow: '工作流', im: '即时通讯',
  message: '消息', notification: '通知', chat: '聊天', location: '定位', project: '项目',
  requirement: '需求', comment: '评论', like: '点赞', collect: '收藏', history: '历史', record: '记录',
  report: '报表', home: '首页', index: '首页', main: '主页', public: '公开', route: '路由',
  router: '路由', permission: '权限', authority: '权限', employee: '员工', staff: '员工',
  customer: '客户', supplier: '供应商', inventory: '库存', stock: '库存', category: '分类',
  brand: '品牌', cart: '购物车', coupon: '优惠券', address: '地址', delivery: '配送', refund: '退款',
  invoice: '发票', contract: '合同', plan: '计划', metric: '指标', event: '事件', alert: '告警',
  rule: '规则', template: '模板', tag: '标签', group: '分组', org: '组织', region: '区域',
  area: '区域', city: '城市', version: '版本', param: '参数', params: '参数', value: '值',
  type: '类型', name: '名称', title: '标题', content: '内容', image: '图片', video: '视频',
  audio: '音频', doc: '文档', document: '文档', folder: '文件夹', directory: '目录', path: '路径',
  url: '链接', link: '链接', token: '令牌', session: '会话', device: '设备', account: '账号',
  flow: '流程', node: '节点', instance: '实例', definition: '定义', deploy: '部署', form: '表单',
  field: '字段', table: '表格', column: '列', database: '数据库', db: '数据库', redis: '缓存',
  kafka: '消息', mq: '消息', queue: '队列', topic: '主题', consumer: '消费者', producer: '生产者',
  gateway: '网关', service: '服务', cloud: '云', docker: '容器', kubernetes: '容器', k8s: '容器',
  ci: '集成', cd: '部署', git: '仓库', repo: '仓库', repository: '仓库', branch: '分支',
  commit: '提交', merge: '合并', release: '发布', issue: '问题', bug: '缺陷', sprint: '迭代',
  board: '看板', card: '卡片', member: '成员', invite: '邀请', join: '加入', leave: '离开',
  assignee: '负责人', priority: '优先级', due: '截止', start: '开始', end: '结束', archive: '归档',
  restore: '恢复', backup: '备份', migration: '迁移', init: '初始化', install: '安装',
  upgrade: '升级', license: '授权', audit: '审计', codegen: '代码生成', gen: '生成',
  loginlog: '登录日志', operlog: '操作日志', oper: '操作', logininfor: '登录日志', onlineuser: '在线用户',
  depttree: '部门树', menutree: '菜单树', treeselect: '树选择', rolemenu: '角色菜单',
  authrole: '分配角色', changeStatus: '修改状态', resetPwd: '重置密码', updatePwd: '修改密码',
};

const VERBS = new Set([
  'get', 'fetch', 'read', 'list', 'page', 'query', 'search', 'add', 'create', 'save', 'update',
  'edit', 'modify', 'delete', 'remove', 'del', 'export', 'import', 'upload', 'download', 'login',
  'logout', 'register', 'reset', 'change', 'bind', 'unbind', 'send', 'verify', 'validate', 'check',
  'test', 'refresh', 'sync', 'build', 'preview', 'publish', 'cancel', 'close', 'open', 'approve',
  'reject', 'assign', 'grant', 'copy', 'move', 'sort', 'count', 'stat', 'enable', 'disable',
  'restore', 'backup', 'init', 'install', 'upgrade', 'archive', 'start', 'stop', 'run', 'gen',
]);

const MODULE_ZH = {
  auth: '认证', system: '系统管理', monitor: '系统监控', tool: '系统工具', im: '即时通讯',
  demo: '示例', workflow: '工作流', resource: '资源', codegen: '代码生成', common: '公共',
  app: '应用', web: '网站', admin: '管理端', api: '接口', user: '用户', role: '角色',
  menu: '菜单', dept: '部门', dict: '字典', config: '参数', notice: '公告', log: '日志',
  online: '在线用户', job: '定时任务', server: '服务监控', cache: '缓存', profile: '个人中心',
  tenant: '租户', client: '客户端', social: '社交登录', oss: '文件存储', file: '文件',
  order: '订单', product: '商品', pay: '支付', finance: '财务', logistics: '物流',
};

const SKIP_SEGMENTS = new Set(['api', 'rest', 'app', 'v1', 'v2', 'v3', 'v4']);

export function splitWords(value) {
  return String(value || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_\-./]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function translateWords(words) {
  const out = [];
  for (const word of words) {
    const hit = TOKEN_ZH[word.toLowerCase()];
    if (!hit) return '';
    out.push(hit);
  }
  return out.join('');
}

export function humanize(value) {
  const words = splitWords(value);
  return words.length ? words.map((word) => word.toLowerCase()).join(' ') : String(value || '');
}

export function translateName(value) {
  return translateWords(splitWords(value));
}

function nameFromPath(pathValue) {
  const parts = String(pathValue || '').split('/').filter(Boolean).filter((part) => !SKIP_SEGMENTS.has(part.toLowerCase()) && !/^\d+$/.test(part));
  if (!parts.length) return '';
  const last = parts[parts.length - 1];
  const previous = parts[parts.length - 2] || '';
  const words = splitWords(last);
  if (words.length === 1 && VERBS.has(words[0].toLowerCase())) {
    const noun = translateWords(splitWords(previous));
    const verb = translateWords(words);
    if (verb) return noun && noun !== verb ? `${noun}${verb}` : verb;
  }
  const translated = translateWords(words);
  if (translated) return translated;
  return '';
}

export function fallbackName(methodName, pathValue) {
  return nameFromPath(pathValue) || translateName(methodName) || humanize(methodName || String(pathValue || '').split('/').filter(Boolean).pop() || '');
}

function javadocSummary(raw) {
  const lines = String(raw || '').split('\n').map((line) => line.replace(/^\s*\*\s?/, '').trim());
  return lines.find((line) => line && !line.startsWith('@')) || '';
}

function javadocBefore(text, index) {
  const before = text.slice(0, index);
  const pattern = /\/\*\*([\s\S]*?)\*\//g;
  let last = null;
  let match;
  while ((match = pattern.exec(before))) last = match;
  if (!last) return '';
  const tail = before.slice(last.index + last[0].length);
  if (tail.replace(/@[\w.]+(\s*\([^)]*\))?/g, '').replace(/\b(?:public|protected|private|abstract|final|static)\b/g, '').trim()) return '';
  return javadocSummary(last[1]);
}

function nameFromComment(comment) {
  const text = String(comment || '').trim();
  if (!text) return '';
  if (/[\u4e00-\u9fa5]/.test(text)) return text.replace(/[。.!！]+$/, '');
  const translated = translateWords(splitWords(text));
  return translated || text;
}

export function moduleLabelFor(controller, comment) {
  const fromComment = nameFromComment(comment);
  if (fromComment) {
    const trimmed = fromComment.replace(/\s*(?:Controller|Resource|Api|控制器|控制层|接口)$/i, '').trim() || fromComment;
    const firstClause = trimmed.split(/[，。；;]/)[0].trim() || trimmed;
    return firstClause.length > 28 ? `${firstClause.slice(0, 28)}…` : firstClause;
  }
  const base = controller.replace(/Controller$|Resource$|Api$/, '');
  return translateName(base) || humanize(base);
}

export function parseControllerSource(text, relPath) {
  const classMatch = /\bclass\s+(\w+)/.exec(text);
  if (!classMatch) return null;
  const className = classMatch[1];
  const classIndex = classMatch.index;
  const classComment = javadocBefore(text, classIndex);
  const baseMatch = [...text.slice(0, classIndex).matchAll(/@RequestMapping\s*\(([^)]*)\)/g)].pop();
  const base = baseMatch?.[1]?.match(/["']([^"']*)["']/)?.[1] || '';
  const module = className;
  const moduleLabel = moduleLabelFor(className, classComment);
  const routes = [];
  const mapping = /@(Get|Post|Put|Delete|Patch)Mapping\b/g;
  let match;
  while ((match = mapping.exec(text))) {
    if (match.index < classIndex) continue;
    const method = match[1].toUpperCase();
    let cursor = match.index + match[0].length;
    while (cursor < text.length && /\s/.test(text[cursor])) cursor += 1;
    let annotationEnd = cursor;
    if (text[cursor] === '(') {
      let depth = 0;
      for (let index = cursor; index < text.length; index += 1) {
        if (text[index] === '(') depth += 1;
        else if (text[index] === ')') {
          depth -= 1;
          if (depth === 0) { annotationEnd = index + 1; break; }
        }
      }
    }
    const args = text.slice(match.index, annotationEnd);
    const suffix = args.match(/["']([^"']*)["']/)?.[1] || '';
    const after = text.slice(annotationEnd, annotationEnd + 600);
    const methodName = after.match(/\b(?:public|protected|private)\s+(?:static\s+)?(?:final\s+)?[\w<>\[\],.?\s]+?\s+(\w+)\s*\(/)?.[1] || '';
    const comment = javadocBefore(text, match.index);
    const boundary = Math.max(text.lastIndexOf('}', match.index), text.lastIndexOf(';', match.index));
    const annotations = `${text.slice(boundary + 1, annotationEnd)}${after}`;
    const pathValue = `${base}/${suffix}`.replace(/\/+/g, '/').replace(/\/$/, '') || '/';
    const commentName = nameFromComment(comment);
    const fallback = fallbackName(methodName, pathValue);
    const methodTranslation = translateName(methodName);
    routes.push({
      method,
      path: pathValue,
      name: commentName || fallback,
      nameSource: commentName ? 'comment' : methodTranslation && methodTranslation === fallback ? 'method' : 'path',
      line: text.slice(0, match.index).split('\n').length,
      publicAccess: /@SaIgnore|@Anonymous|@PermitAll/.test(annotations),
    });
  }
  return { module, moduleLabel, routes };
}

export function inferModuleFromPath(pathValue, service = '') {
  const parts = String(pathValue || '').split('/').filter(Boolean).filter((part) => !SKIP_SEGMENTS.has(part.toLowerCase()) && !/^\d+$/.test(part));
  const key = parts[0] || 'root';
  const label = MODULE_ZH[key.toLowerCase()] || translateName(key) || humanize(key);
  return { module: key, moduleLabel: label };
}

const indexCache = new Map();
const INDEX_TTL = 5 * 60 * 1000;

export async function scanEndpointIndex(projectPath) {
  const cached = indexCache.get(projectPath);
  if (cached && Date.now() - cached.at < INDEX_TTL) return cached.value;
  const index = new Map();
  let walk;
  try { walk = await walkProject(projectPath, { maxFiles: 20_000, maxDepth: 18 }); } catch { walk = null; }
  if (walk) {
    const files = walk.files.filter((file) => file.ext === '.java' && /controller|resource/i.test(file.rel)).slice(0, 1000);
    for (const file of files) {
      const text = await readTextSafe(path.join(projectPath, ...file.rel.split('/')), 160 * 1024);
      if (!text || !/@RestController|@Controller/.test(text)) continue;
      const parsed = parseControllerSource(text, file.rel);
      if (!parsed) continue;
      for (const route of parsed.routes) {
        const key = `${route.method} ${route.path}`;
        if (index.has(key)) continue;
        index.set(key, {
          module: parsed.module,
          moduleLabel: parsed.moduleLabel,
          name: route.name,
          nameSource: route.nameSource,
          file: file.rel,
          line: route.line,
          publicAccess: Boolean(route.publicAccess),
        });
      }
    }
  }
  const value = index;
  indexCache.set(projectPath, { at: Date.now(), value });
  if (indexCache.size > 8) indexCache.delete(indexCache.keys().next().value);
  return value;
}

export async function enrichEndpoints(projectPath, endpoints) {
  if (!Array.isArray(endpoints) || !endpoints.length) return endpoints;
  if (endpoints.every((endpoint) => endpoint.module && endpoint.name)) return endpoints;
  const index = projectPath ? await scanEndpointIndex(projectPath).catch(() => null) : null;
  return endpoints.map((endpoint) => {
    const hit = index?.get(`${endpoint.method} ${endpoint.path}`);
    const inferred = inferModuleFromPath(endpoint.path, endpoint.service);
    return {
      ...endpoint,
      module: endpoint.module || hit?.module || inferred.module,
      moduleLabel: endpoint.moduleLabel || hit?.moduleLabel || inferred.moduleLabel,
      name: endpoint.name || hit?.name || fallbackName('', endpoint.path),
      nameSource: endpoint.nameSource || hit?.nameSource || 'path',
      auth: endpoint.auth === '公开' || hit?.publicAccess ? '公开' : endpoint.auth,
      file: endpoint.file || hit?.file || null,
      line: endpoint.line || hit?.line || null,
    };
  });
}

export function clearEndpointIndex(projectPath) {
  indexCache.delete(projectPath);
}
