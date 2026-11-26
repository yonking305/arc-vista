import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

function typeLabel(type) {
  return { backend: '后端服务', frontend: '前端应用', mini: '小程序', library: '公共库', data: '数据单元' }[type] || type;
}

function safeId(value) {
  return String(value || 'article').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-').replace(/^-+|-+$/g, '') || 'article';
}

function endpointBullet(endpoint) {
  return `${endpoint.method} ${endpoint.path} · ${endpoint.auth || '未知鉴权'} · ${endpoint.service}`;
}

function groupBy(items, keyFn) {
  const groups = new Map();
  for (const item of items) {
    const key = keyFn(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
}

function makeArticle({ id, category, title, summary, sections, references = [] }, generatedAt) {
  return {
    id: safeId(id),
    category,
    title,
    summary,
    updatedAt: generatedAt,
    sections: sections.filter(Boolean),
    references: [...new Set(references.filter(Boolean))],
  };
}

export function buildWiki(scan, { generatedAt = new Date().toISOString(), projectName } = {}) {
  const articles = [];
  const displayName = projectName || scan.name;
  const units = scan.units || [];
  const endpoints = scan.endpoints || [];
  const risks = scan.risks || [];
  const comet = scan.comet || { detected: false, specs: 0 };
  const backendUnits = units.filter((unit) => unit.type === 'backend');
  const frontendUnits = units.filter((unit) => unit.type === 'frontend' || unit.type === 'mini');

  articles.push(makeArticle({
    id: 'overview',
    category: '概览',
    title: `${displayName} · 系统概览`,
    summary: scan.summary,
    sections: [
      {
        heading: '系统定位',
        paragraphs: [
          `ArcVista 将该项目识别为「${scan.kind}」。${scan.summary}`,
          scan.readme ? `README 摘要：${scan.readme}` : '项目没有提供 README，入口说明依赖后续补充。',
        ],
      },
      {
        heading: '组成',
        bullets: units.map((unit) => `${typeLabel(unit.type)} · ${unit.name}（${unit.tech}，${unit.files} 个文件）`),
      },
      {
        heading: '体检摘要',
        bullets: [
          `健康度 ${scan.health} / 100，能力覆盖估算 ${scan.coverage}%`,
          `提取 ${scan.counts.endpoints} 个接口、${scan.counts.modules} 个模块、${scan.counts.files} 个文件`,
          comet.detected ? `检测到 Comet 工作流，${comet.specs} 份规范` : '未检测到工作流产物',
        ],
      },
    ],
    references: ['.arcvista/profile.json', comet.location],
  }, generatedAt));

  const endpointGroups = groupBy(endpoints, (endpoint) => endpoint.service);
  if (endpoints.length) {
    articles.push(makeArticle({
      id: 'interfaces',
      category: '接口',
      title: '接口地图 · 按服务',
      summary: `从控制器与路由中提取 ${endpoints.length} 个端点，按服务归属整理；这是平台侧接口清单的业务视图。`,
      sections: [...endpointGroups.entries()].map(([service, items]) => ({
        heading: service,
        paragraphs: [`${items.length} 个端点；鉴权方式以扫描结果为准。`],
        bullets: items.slice(0, 10).map(endpointBullet).concat(items.length > 10 ? [`其余 ${items.length - 10} 个端点见快照 endpoints`] : []),
      })),
      references: ['.arcvista/profile.json', '接口清单 / ENDPOINTS'],
    }, generatedAt));
  }

  const ddd = scan.ddd || {};
  articles.push(makeArticle({
    id: 'domain',
    category: '领域',
    title: '领域边界与 DDD 判定',
    summary: `DDD 判定为「${ddd.level || '未判定'}」。当前结论来自目录与类型命名，方法级边界要等代码图谱插件。`,
    sections: [
      {
        heading: '判定',
        bullets: [
          `限界上下文（按后端单元估算）：${ddd.contexts ?? 0}`,
          `聚合 / 实体候选：${ddd.aggregates ?? 0}`,
          `领域事件候选：${ddd.events ?? 0}`,
          `评分：${ddd.score ?? '—'} / 100`,
        ],
      },
      {
        heading: '需要确认的边界',
        bullets: (ddd.issues || []).map((issue) => `${issue.title}：${issue.detail}`),
      },
    ],
    references: ['.arcvista/profile.json', '系统画像 / DDD 判定'],
  }, generatedAt));

  articles.push(makeArticle({
    id: 'risks',
    category: '风险',
    title: '架构风险与建议',
    summary: risks.length ? `当前记录 ${risks.length} 条架构风险，按严重度整理。` : '当前没有记录需要单独提示的架构风险。',
    sections: ['high', 'medium', 'low'].map((severity) => {
      const items = risks.filter((risk) => risk.severity === severity);
      if (!items.length) return null;
      const label = severity === 'high' ? '高危' : severity === 'medium' ? '中危' : '低危';
      return {
        heading: label,
        bullets: items.map((risk) => `${risk.title}：${risk.detail}（证据：${risk.evidence}）`),
      };
    }).filter(Boolean),
    references: ['.arcvista/profile.json', '系统画像 / 架构风险'],
  }, generatedAt));

  articles.push(makeArticle({
    id: 'workflow',
    category: '流程',
    title: '交付工作流',
    summary: comet.detected ? `检测到 Comet 工作流，共 ${comet.specs} 份规范。` : '未检测到 Comet / SDD 产物，需求进度无法自动同步。',
    sections: [
      {
        heading: '当前状态',
        paragraphs: [comet.detected ? `产物目录：${comet.location || 'docs/comet'}。平台可以读取规范数量与位置，逐条 Spec 映射在后续接入。` : '在插件端启用 Comet 并重新分析后，这里会出现规范与需求映射。'],
      },
      {
        heading: '后续动作',
        bullets: comet.detected ? ['把 Spec 的阶段与负责人同步到需求看板', '在平台侧展示 Plan / Tasks 状态'] : ['在项目里运行 Comet 初始化', '重新分析并同步快照'],
      },
    ],
    references: [comet.location, '工作流 / WORKFLOW'],
  }, generatedAt));

  if (frontendUnits.length) {
    articles.push(makeArticle({
      id: 'clients',
      category: '前端',
      title: '接入端与页面单元',
      summary: `识别到 ${frontendUnits.length} 个前端 / 小程序单元；平台侧暂只汇总单元信息，页面级结构由语言包插件继续展开。`,
      sections: [{
        heading: '单元',
        bullets: frontendUnits.map((unit) => `${unit.name} · ${unit.tech} · ${unit.files} 个文件 · ${unit.tests} 个测试`),
      }],
      references: ['.arcvista/profile.json'],
    }, generatedAt));
  }

  for (const unit of backendUnits.slice(0, 8)) {
    const unitEndpoints = endpoints.filter((endpoint) => endpoint.service === unit.name);
    articles.push(makeArticle({
      id: `service-${unit.id}`,
      category: '服务',
      title: `${unit.name} · 服务说明`,
      summary: `${unit.tech}；${unit.files} 个文件，${unitEndpoints.length} 个接口。`,
      sections: [
        {
          heading: '责任',
          paragraphs: [`该单元在扫描中被识别为后端服务，位于 ${unit.path || '.'}。职责描述目前来自目录与接口清单，需要业务负责人确认。`],
        },
        {
          heading: '接口',
          bullets: unitEndpoints.length ? unitEndpoints.slice(0, 8).map(endpointBullet) : ['没有提取到接口；可能由框架动态注册或当前扫描未覆盖。'],
        },
        {
          heading: '代码入口',
          bullets: [`${unit.path || '.'}/`, `文件数 ${unit.files} · 测试文件 ${unit.tests}`],
        },
      ],
      references: [unit.path, '接口清单 / ENDPOINTS'],
    }, generatedAt));
  }

  const wiki = {
    version: 1,
    generatedAt,
    source: 'deterministic-scan',
    model: null,
    count: articles.length,
    articles,
  };
  return wiki;
}

function renderMarkdown(article) {
  const lines = [`# ${article.title}`, '', `> ${article.summary}`, ''];
  for (const section of article.sections) {
    lines.push(`## ${section.heading}`, '');
    for (const paragraph of section.paragraphs || []) lines.push(paragraph, '');
    for (const bullet of section.bullets || []) lines.push(`- ${bullet}`);
    if ((section.bullets || []).length) lines.push('');
  }
  if (article.references.length) {
    lines.push('## 引用', '');
    for (const reference of article.references) lines.push(`- ${reference}`);
    lines.push('');
  }
  lines.push(`> 生成时间：${article.updatedAt}`);
  return lines.join('\n');
}

export async function writeWiki(root, wiki) {
  const dir = path.join(root, '.arcvista', 'wiki');
  await mkdir(dir, { recursive: true });
  const files = [];
  const index = { version: wiki.version, generatedAt: wiki.generatedAt, source: wiki.source, model: wiki.model || null, count: wiki.articles.length, articles: [] };
  for (const article of wiki.articles) {
    const fileName = `${article.id}.md`;
    await writeFile(path.join(dir, fileName), `${renderMarkdown(article)}\n`, 'utf8');
    files.push(`.arcvista/wiki/${fileName}`);
    index.articles.push({
      id: article.id,
      title: article.title,
      category: article.category,
      summary: article.summary,
      updatedAt: article.updatedAt,
      file: `wiki/${fileName}`,
    });
  }
  await writeFile(path.join(dir, 'index.json'), `${JSON.stringify(index, null, 2)}\n`, 'utf8');
  files.push('.arcvista/wiki/index.json');
  return { dir, files, index };
}
