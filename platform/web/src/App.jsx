import { useEffect, useState } from 'react';
import {
  demoProjects,
  demoSnapshots,
  demoRequirements,
  demoPlugins,
} from './data.js';

const ICONS = {
  logo: <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="3" /><path d="M12 3.5v5M12 15.5v5M3.5 12h5M15.5 12h5" /></>,
  grid: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  settings: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></>,
  arrow: <><path d="M4 12h15" /><path d="m13 6 6 6-6 6" /></>,
  back: <><path d="M20 12H5" /><path d="m11 6-6 6 6 6" /></>,
  git: <><circle cx="6" cy="5" r="2" /><circle cx="6" cy="19" r="2" /><circle cx="18" cy="8" r="2" /><path d="M6 7v10M8 7h3a5 5 0 0 1 5 5v.5" /></>,
  plug: <><path d="M9 7V3M15 7V3" /><path d="M7 7h10v4a5 5 0 0 1-10 0V7Z" /><path d="M12 16v5" /></>,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  check: <path d="m4 12 5 5L20 6" />,
  alert: <><path d="M12 4 2.8 20h18.4L12 4Z" /><path d="M12 9v5M12 17.2v.1" /></>,
  folder: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />,
  comet: <><circle cx="15.5" cy="8.5" r="5" /><path d="M3 21 11 13M4.5 14.5 3 21l6.5-1.5" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  lock: <><rect x="5" y="10" width="14" height="10" rx="1.5" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>,
};

function Icon({ name, size = 15 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name] || ICONS.grid}
    </svg>
  );
}

function formatSnapshot(item) {
  const date = item.createdAt ? new Date(item.createdAt) : null;
  const at = date && !Number.isNaN(date.getTime())
    ? date.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    : (item.at || '等待快照');
  return {
    version: item.version,
    at,
    commit: item.commit || '—',
    health: item.health ?? null,
    endpoints: item.endpointCount ?? null,
    modules: item.moduleCount ?? null,
    risks: item.riskCount ?? null,
    coverage: item.coverage ?? null,
  };
}

const AVATAR_COLORS = {
  '陈默': '#B9663F', '林岚': '#7E9670', '苏晚': '#A98A5C',
  '顾南': '#6F8FA8', '唐宁': '#B07A86', '周野': '#8C8FA8',
};

function Avatar({ name, size = 25 }) {
  const initials = name ? name.slice(0, 2) : 'AV';
  return (
    <span className="avatar" style={{ background: AVATAR_COLORS[name] || '#8A6A4A', width: size, height: size, fontSize: Math.round(size * 0.32) }}>
      {initials}
    </span>
  );
}

function Topbar({ view, selected, onHome, onSettings, onAdd, onProjectBack, user }) {
  return (
    <header className="topbar">
      <button className="brand" onClick={onHome} aria-label="回到所有项目">
        <span className="brand-mark"><Icon name="logo" size={18} /></span>
        <span className="brand-copy"><b>ArcVista<span>.</span></b><small>观界 · 平台</small></span>
      </button>
      <span className="top-sep" />
      <div className="crumbs">
        <button onClick={onHome}>所有项目</button>
        {selected && <><span>/</span><b>{selected.name}</b></>}
        {view === 'settings' && <><span>/</span><b>设置</b></>}
      </div>
      <div className="spacer" />
      <button className="search"><Icon name="search" size={13} /><span>搜索项目、需求</span><kbd>⌘K</kbd></button>
      <span className="sync-chip"><i /> 已同步 · 2 分钟前</span>
      <button className="btn primary" onClick={onAdd}><Icon name="plus" size={13} />添加项目</button>
      <button className="icon-btn" onClick={onSettings} aria-label="设置"><Icon name="settings" size={15} /></button>
      <Avatar name={user?.username || 'admin'} size={28} />
    </header>
  );
}

function Portfolio({ projects, onOpen, onAdd }) {
  const totalRequirements = projects.reduce((sum, p) => sum + (p.requirementCount || 0), 0);
  const totalRisks = projects.reduce((sum, p) => sum + (p.risk || 0), 0);
  const coverage = Math.round(projects.reduce((sum, p) => sum + (p.coverage || 0), 0) / Math.max(projects.length, 1));

  return (
    <div className="page">
      <section className="hero">
        <div className="eyebrow">PROJECTS / {projects.length} CONNECTED</div>
        <h1>所有项目，<em>一眼看清</em>。</h1>
        <p>这里是所有项目的总看板。选一个项目进入详情，查看系统画像、接口、规范、Wiki 与工作流；版本可切换、可对比。代码留在本机，平台只同步元数据。</p>
      </section>

      <section className="kpis">
        <div className="kpi"><span>已接入项目</span><b>{projects.length}<small>个</small></b><em>2 个已生成快照</em></div>
        <div className="kpi"><span>在途需求</span><b>{totalRequirements}<small>个</small></b><em>3 个今天更新</em></div>
        <div className="kpi"><span>架构风险</span><b className="danger">{totalRisks}<small>项</small></b><em>集中在供应链中台</em></div>
        <div className="kpi"><span>能力覆盖</span><b>{coverage}<small>%</small></b><em>3 个插件待接入</em></div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <div className="panel-title"><Icon name="grid" size={13} />项目矩阵<span>/ ALL PROJECTS</span></div>
          <span className="hint">单击项目进入详情 · 右上角添加项目</span>
        </div>
        <div className="project-table">
          <div className="project-row head">
            <span>项目</span><span>负责人</span><span>技术栈</span><span>能力覆盖</span><span>风险</span><span>需求</span><span>版本 / 同步</span><span />
          </div>
          {projects.map((project) => (
            <button className="project-row" key={project.slug || project.id} onClick={() => onOpen(project)}>
              <span className="project-ident">
                <i className={`dot ${project.status || 'idle'}`} />
                <span><b>{project.name}</b><small>{project.kind}</small></span>
              </span>
              <span className="owner"><Avatar name={project.owner} size={24} />{project.owner}</span>
              <span className="stack">{(project.stack || []).map((tech) => <i key={tech}>{tech}</i>)}</span>
              <span className="coverage"><span className="bars">{Array.from({ length: 10 }).map((_, i) => <i key={i} className={i < Math.round((project.coverage || 0) / 10) ? 'on' : ''} />)}</span>{project.coverage || 0}%</span>
              <span className={`risk ${project.risk ? 'hot' : ''}`}>{project.risk || 0}</span>
              <span className="req">{project.requirementCount || 0}</span>
              <span className="version"><b>{project.latestVersion || '远程'}</b><small>{project.lastSnapshotAt || '等待同步'}</small></span>
              <span className="row-arrow"><Icon name="arrow" size={14} /></span>
            </button>
          ))}
        </div>
        <div className="panel-foot">
          <span>{projects.length} 个项目 · 2 个已生成本地快照</span>
          <button className="text-link" onClick={onAdd}>添加项目 <Icon name="plus" size={11} /></button>
        </div>
      </section>
    </div>
  );
}

const TABS = ['系统画像', '接口清单', '规范', '业务 Wiki', '工作流'];

function snapshotPayload(detail) {
  if (!detail?.payload) return null;
  if (typeof detail.payload === 'string') {
    try { return JSON.parse(detail.payload); } catch { return null; }
  }
  return detail.payload;
}

function EmptyTab({ icon, title, copy }) {
  return <div className="empty-state"><Icon name={icon} size={24} /><b>{title}</b><span>{copy}</span></div>;
}

function ModuleTable({ modules }) {
  return (
    <div className="data-table modules">
      <div className="data-row head"><span>模块</span><span>单元</span><span>文件</span><span>规模</span><span>覆盖</span><span>风险</span></div>
      {modules.map((module) => (
        <div className="data-row" key={`${module.name}-${module.unit}`}>
          <span className="mono-cell"><b>{module.name}</b><small>{module.type}</small></span>
          <span className="muted-cell">{module.unit}</span>
          <span className="num-cell">{module.files}</span>
          <span className="num-cell">{module.loc ? module.loc.toLocaleString('zh-CN') : '—'}</span>
          <span className="num-cell">{module.coverage ?? 0}%</span>
          <span className={`risk-pill ${module.risk === '高' ? 'high' : module.risk === '中' ? 'mid' : ''}`}>{module.risk || '低'}</span>
        </div>
      ))}
    </div>
  );
}

function RiskList({ risks }) {
  if (!risks?.length) return <div className="inline-empty">没有发现需要单独提示的架构风险。</div>;
  return (
    <div className="risk-list">
      {risks.map((risk) => (
        <div className={`risk-item ${risk.severity || 'low'}`} key={risk.id || risk.title}>
          <Icon name="alert" size={12} />
          <div><b>{risk.title}</b><span>{risk.detail}</span></div>
          <em>{risk.evidence}</em>
        </div>
      ))}
    </div>
  );
}

function EndpointTable({ endpoints, onImpact }) {
  return (
    <div className="data-table endpoints">
      <div className="data-row head"><span>方法</span><span>路径</span><span>服务</span><span>鉴权</span><span>契约</span><span>影响</span></div>
      {endpoints.map((endpoint) => (
        <div className="data-row" key={`${endpoint.method}-${endpoint.path}`}>
          <span className={`method-tag ${endpoint.method}`}>{endpoint.method}</span>
          <span className="path-cell">{endpoint.path}</span>
          <span className="muted-cell">{endpoint.service}</span>
          <span className="muted-cell">{endpoint.auth || '—'}</span>
          <span className="muted-cell">{endpoint.contract || '—'}</span>
          <button className="endpoint-impact" onClick={() => onImpact?.(endpoint)}>影响</button>
        </div>
      ))}
    </div>
  );
}

function EndpointImpactModal({ endpoint, data, loading, error, onClose }) {
  const unavailable = data && !data.available;
  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className="impact-modal" onClick={(event) => event.stopPropagation()}>
        <div className="compare-head"><div><div className="eyebrow">ENDPOINT IMPACT / {endpoint.method}</div><h2>{endpoint.path}</h2><p>{endpoint.service} · 查询 GitNexus 的调用方、处理单元与下游依赖。</p></div><button className="icon-btn" onClick={onClose}><Icon name="close" size={15} /></button></div>
        <div className="impact-modal-body">
          {loading && <div className="diff-loading">查询接口影响面…</div>}
          {error && <div className="settings-error"><Icon name="alert" size={13} />{error}</div>}
          {unavailable && <div className="compare-note"><Icon name="alert" size={13} />{data.reason === 'route_not_indexed' ? 'GitNexus 索引里没有匹配这个路径的路由；确认接口路径来自 Express / 已建索引。' : (data.message || '该接口没有可用的代码图谱路由。')}</div>}
          {data?.available && (
            <>
              <div className="impact-stats endpoint-stats">
                <div><span>处理单元</span><b>{data.handlers?.length || 0}</b></div>
                <div><span>调用方</span><b>{data.consumers?.length || 0}</b></div>
                <div><span>下游单元</span><b>{data.downstream?.length || 0}</b></div>
                <div><span>方法调用</span><b>{data.methods?.length || 0}</b></div>
                <div><span>索引</span><b>{data.indexedAt ? new Date(data.indexedAt).toLocaleDateString('zh-CN') : '—'}</b></div>
              </div>
              <div className="endpoint-impact-grid">
                <section className="impact-col"><h4>处理单元</h4>
                  {(data.handlers || []).map((item) => <div className="impact-file" key={item.file}><b>{item.unit?.name || item.file}</b><span>{item.file}</span></div>)}
                  {!data.handlers?.length && <div className="impact-empty">没有匹配到 HANDLES_ROUTE</div>}
                </section>
                <section className="impact-col"><h4>调用方</h4>
                  {(data.consumers || []).map((item) => <div className="impact-file" key={item.file}><b>{item.unit?.name || item.file}</b><span>{item.file}</span></div>)}
                  {!data.consumers?.length && <div className="impact-empty">没有 FETCHES 调用记录</div>}
                </section>
                <section className="impact-col"><h4>下游调用</h4>
                  {(data.downstream || []).map((item) => <div className="impact-file" key={item.unit}><b>{item.unit}</b><span>{item.calls} 次 · {item.file}</span></div>)}
                  {!data.downstream?.length && <div className="impact-empty">没有跨文件调用</div>}
                </section>
              </div>
              {data.methods?.length > 0 && (
                <section className="method-chain">
                  <div className="method-chain-head"><h4>方法级调用</h4><span>{data.methods.length} 条</span></div>
                  <div className="method-list">
                    {data.methods.map((method, index) => (
                      <div className="method-row" key={`${method.fromFile}-${method.caller}-${method.callee}-${index}`}>
                        <span className="method-side"><b>{method.caller}</b><small>{method.fromUnit?.name || method.fromFile}</small></span>
                        <span className="method-arrow">→</span>
                        <span className="method-side"><b>{method.callee}</b><small>{method.toUnit?.name || method.toFile}</small></span>
                        <em>{method.calls} 次</em>
                      </div>
                    ))}
                  </div>
                </section>
              )}
              <div className="compare-note"><Icon name="check" size={13} />路由 {data.route} · 路径参数已归一化匹配；结果来自 GitNexus CALLS / FETCHES / HANDLES_ROUTE。</div>
            </>
          )}
        </div>
        <div className="compare-foot"><span className="hint">只读分析 · 不修改代码</span><button className="btn" onClick={onClose}>关闭</button></div>
      </div>
    </div>
  );
}

function ConventionsView({ conventions }) {
  const languages = conventions?.languages || [];
  if (!languages.length) return <EmptyTab icon="plug" title="还没有规范数据" copy="快照里没有语言规范结果；确认插件扫描是否包含源码，或重新分析。" />;
  return (
    <div className="conventions">
      {languages.map((language) => {
        const set = conventions.sets?.[language.id];
        if (!set) return null;
        return (
          <section className="panel convention-panel" key={language.id}>
            <div className="panel-head">
              <div className="panel-title"><Icon name="check" size={13} />{language.label}<span>/ CONVENTIONS</span></div>
              <div className="conv-score"><b>{set.score}</b><span>/100</span><em>{set.pass} 通过 · {set.warn} 提醒 · {set.fail} 失败</em></div>
            </div>
            <div className="rule-list">
              {(set.rules || []).map((rule) => (
                <details className="rule-row" key={rule.title}>
                  <summary><span className={`rule-dot ${rule.status}`} /><b>{rule.title}</b><span className="rule-cat">{rule.category}</span><span className="rule-evidence">{rule.evidence}</span></summary>
                  <div className="rule-body"><p>{rule.detail}</p><code>{rule.advice}</code></div>
                </details>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function BusinessWikiView({ wiki }) {
  const articles = wiki?.articles || [];
  const [activeId, setActiveId] = useState(null);
  const active = articles.find((article) => article.id === activeId) || articles[0];
  if (!articles.length) {
    return <EmptyTab icon="book" title="还没有 Wiki 条目" copy="当前快照没有 wiki payload；插件端生成 Wiki 后这里会出现业务条目。" />;
  }
  return (
    <div className="wiki-layout">
      <aside className="wiki-index">
        <div className="wiki-index-head"><span>条目</span><b>{articles.length}</b></div>
        {articles.map((article) => (
          <button key={article.id} className={article.id === active.id ? 'on' : ''} onClick={() => setActiveId(article.id)}>
            <span className="wiki-cat">{article.category}</span>
            <b>{article.title}</b>
            <small>{article.summary}</small>
          </button>
        ))}
      </aside>
      <article className="wiki-doc">
        <div className="article-kicker">{active.category} <span>/ {active.rewritten ? 'DSH MODEL' : 'DETERMINISTIC SCAN'}</span></div>
        <h2>{active.title}</h2>
        <p className="wiki-summary">{active.summary}</p>
        <div className="wiki-meta"><span>生成于 {new Date(active.updatedAt).toLocaleString('zh-CN')}</span><span>{active.references?.length || 0} 个引用</span><span>{wiki.source === 'model+scan' ? 'DSH 模型增强' : '确定性扫描'}</span><span>可追溯</span></div>
        {active.sections.map((section) => (
          <section className="wiki-section" key={section.heading}>
            <h3>{section.heading}</h3>
            {(section.paragraphs || []).map((paragraph, index) => <p key={index}>{paragraph}</p>)}
            {(section.bullets || []).length > 0 && <ul>{(section.bullets || []).map((item, index) => <li key={index}>{item}</li>)}</ul>}
          </section>
        ))}
        {active.references?.length > 0 && (
          <div className="wiki-refs"><span>引用来源</span>{active.references.map((reference) => <code key={reference}>{reference}</code>)}</div>
        )}
      </article>
    </div>
  );
}

function WorkflowView({ comet }) {
  if (!comet?.detected) {
    return <EmptyTab icon="comet" title="这个项目还没有工作流" copy="插件检测到没有 Comet / SDD 产物；在 DSH 插件端启用工作流并重新分析后，这里会出现规范与需求映射。" />;
  }
  return (
    <section className="panel">
      <div className="panel-head"><div className="panel-title"><Icon name="comet" size={13} />Comet 工作流<span>/ SDD</span></div><span className="chip">已接入</span></div>
      <div className="workflow-grid">
        <div><span>规范数量</span><b>{comet.specs || 0}</b></div>
        <div><span>产物目录</span><b>{comet.location || '—'}</b></div>
        <div><span>需求映射</span><b>由插件端维护</b></div>
      </div>
      <div className="inline-empty">平台已接收工作流摘要；Spec / Plan / Tasks 的逐条内容将在下一阶段接入。</div>
    </section>
  );
}

function SystemMap({ map, selectedId, onSelect }) {
  if (!map) return <EmptyTab icon="grid" title="这个快照没有画像目录" copy="快照 payload 里没有 map；重新分析后由插件重新生成。" />;
  const clients = map.clients || [];
  const gateway = map.gateway;
  const services = map.services || [];
  const libraries = map.libraries || [];
  const data = map.data || [];
  const edges = map.edges || [];
  const width = 1000;
  const height = data.length ? 610 : 470;
  const place = (items, y, h, gap, maxWidth) => {
    if (!items.length) return [];
    const itemWidth = Math.min(maxWidth, (920 - gap * (items.length - 1)) / items.length);
    const total = itemWidth * items.length + gap * (items.length - 1);
    const start = 60 + (920 - total) / 2;
    return items.map((item, index) => ({ ...item, x: start + index * (itemWidth + gap), y, w: itemWidth, h }));
  };
  const clientNodes = place(clients, 54, 54, 20, 170);
  const gatewayNode = gateway ? { ...gateway, x: width / 2 - 110, y: 170, w: 220, h: 56 } : null;
  const serviceNodes = place(services, 310, 62, 18, 140);
  const libraryNodes = place(libraries, 398, 42, 18, 170);
  const dataNodes = place(data, 514, 50, 42, 190);
  const byId = {};
  for (const node of [...clientNodes, ...(gatewayNode ? [gatewayNode] : []), ...serviceNodes, ...libraryNodes]) byId[node.id] = node;
  const path = (from, to) => {
    const a = byId[from];
    const b = byId[to];
    if (!a || !b) return null;
    const x1 = a.x + a.w / 2;
    const y1 = a.y + a.h;
    const x2 = b.x + b.w / 2;
    const y2 = b.y;
    return `M${x1} ${y1} C${x1} ${y1 + 34} ${x2} ${y2 - 34} ${x2} ${y2}`;
  };
  const busY = 482;
  const label = (text) => <text className="map-layer-label" x="18" y={text.y}>{text.label}</text>;
  const node = (item, kind) => (
    <g className={`map-node ${selectedId === item.id ? 'selected' : ''} ${kind}`} key={`${kind}-${item.id}`} onClick={() => onSelect?.({ ...item, kind })} role="button" tabIndex="0">
      <rect x={item.x} y={item.y} width={item.w} height={item.h} rx="2" />
      <text className="map-node-kind" x={item.x + 9} y={item.y + 14}>{kind === 'client' ? 'CLIENT' : kind === 'gateway' ? 'GATEWAY' : kind === 'library' ? 'LIBRARY' : 'SERVICE'}</text>
      <text className="map-node-title" x={item.x + 9} y={item.y + 31}>{String(item.name).slice(0, 22)}</text>
      <text className="map-node-tech" x={item.x + 9} y={item.y + 45}>{String(item.tech || '').slice(0, 30)}</text>
    </g>
  );

  return (
    <div className="system-map">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="系统架构图">
        {label({ x: 18, y: 42, label: '01 / 接入' })}
        {label({ x: 18, y: 166, label: gateway ? '02 / 网关' : '02 / 入口' })}
        {label({ x: 18, y: 298, label: '03 / 服务' })}
        {libraries.length > 0 && label({ x: 18, y: 386, label: '04 / 公共库' })}
        {data.length > 0 && label({ x: 18, y: 502, label: libraries.length ? '05 / 数据' : '04 / 数据' })}
        {edges.map((edge, index) => {
          const d = path(edge.from, edge.to);
          return d ? <path className={`map-edge ${edge.kind === 'calls' || edge.kind === 'imports' ? 'codegraph' : ''}`} style={edge.kind === 'calls' || edge.kind === 'imports' ? { strokeWidth: Math.min(2.2, 0.8 + Number(edge.weight || 1) * 0.06) } : undefined} key={`${edge.from}-${edge.to}-${index}`} d={d} /> : null;
        })}
        {clientNodes.map((item) => node(item, 'client'))}
        {gatewayNode && node(gatewayNode, 'gateway')}
        {serviceNodes.map((item) => node(item, 'service'))}
        {libraryNodes.map((item) => node(item, 'library'))}
        {data.length > 0 && (
          <>
            <line className="map-bus" x1="70" y1={busY} x2="930" y2={busY} />
            <text className="map-bus-label" x="76" y={busY - 6}>DATABASE · CACHE · EVENTS</text>
            {[...serviceNodes, ...libraryNodes].map((item) => <line className="map-edge faint" key={`bus-${item.id}`} x1={item.x + item.w / 2} y1={item.y + item.h} x2={item.x + item.w / 2} y2={busY} />)}
            {dataNodes.map((item) => (
              <g className="map-data" key={item.id}>
                <rect x={item.x} y={item.y} width={item.w} height={item.h} rx="2" />
                <text className="map-node-kind" x={item.x + 9} y={item.y + 14}>DATA</text>
                <text className="map-node-title" x={item.x + 9} y={item.y + 31}>{item.name}</text>
                <text className="map-node-tech" x={item.x + 9} y={item.y + 45}>{item.tech}</text>
                <line className="map-edge" x1={item.x + item.w / 2} y1={busY} x2={item.x + item.w / 2} y2={item.y} />
              </g>
            ))}
          </>
        )}
      </svg>
    </div>
  );
}

function MapImpact({ unit, map, modules, endpoints, onSelect, onClear }) {
  const nodes = [
    ...(map.clients || []),
    ...(map.gateway ? [map.gateway] : []),
    ...(map.services || []),
    ...(map.libraries || []),
  ];
  const byId = Object.fromEntries(nodes.map((node) => [node.id, node]));
  const codeEdges = (map.edges || []).filter((edge) => edge.kind === 'calls' || edge.kind === 'imports');
  const structuralEdges = (map.edges || []).filter((edge) => edge.kind !== 'calls' && edge.kind !== 'imports');
  const outgoing = codeEdges.filter((edge) => edge.from === unit.id);
  const incoming = codeEdges.filter((edge) => edge.to === unit.id);
  const impacted = new Set();
  let frontier = [unit.id];
  for (let depth = 0; depth < 2; depth += 1) {
    const next = [];
    for (const id of frontier) {
      for (const edge of codeEdges) {
        if (edge.to === id && !impacted.has(edge.from) && edge.from !== unit.id) {
          impacted.add(edge.from);
          next.push(edge.from);
        }
      }
    }
    frontier = next;
  }
  const codeAvailable = codeEdges.length > 0;
  const unitModules = modules.filter((module) => module.name === unit.name || module.unit === unit.name);
  const unitEndpoints = endpoints.filter((endpoint) => endpoint.service === unit.name);
  const nameOf = (id) => byId[id]?.name || id;
  const nodeOf = (id) => byId[id];
  const weight = (items) => items.reduce((sum, edge) => sum + Number(edge.weight || 0), 0);
  const edgeList = (items, direction) => (
    <div className="impact-links">
      {items.length ? items.map((edge) => {
        const target = nodeOf(direction === 'out' ? edge.to : edge.from);
        return (
          <button key={`${direction}-${edge.from}-${edge.to}`} onClick={() => target && onSelect(target)}>
            <span>{nameOf(direction === 'out' ? edge.to : edge.from)}</span>
            <em>{edge.weight} {edge.kind === 'imports' ? '导入' : '调用'}</em>
          </button>
        );
      }) : <div className="impact-empty">无</div>}
    </div>
  );

  return (
    <div className="impact-panel">
      <div className="impact-head">
        <div><span>SELECTED UNIT</span><b>{unit.name}</b><small>{unit.tech || ''} · {unit.kind || 'service'}</small></div>
        <button className="text-link" onClick={onClear}>清除选中</button>
      </div>
      <div className="impact-stats">
        <div><span>模块</span><b>{unitModules.length}</b></div>
        <div><span>接口</span><b>{unitEndpoints.length}</b></div>
        <div><span>直接下游</span><b>{outgoing.length}</b></div>
        <div><span>直接上游</span><b>{incoming.length}</b></div>
        <div><span>影响面</span><b>{impacted.size}</b></div>
      </div>
      {codeAvailable ? (
        <div className="impact-columns">
          <div className="impact-col"><h4>调用下游 <em>{weight(outgoing)} 次</em></h4>{edgeList(outgoing, 'out')}</div>
          <div className="impact-col"><h4>被调用 / 影响 <em>{weight(incoming)} 次</em></h4>{edgeList(incoming, 'in')}</div>
          <div className="impact-col impact-summary">
            <h4>影响范围 <em>2 跳</em></h4>
            <b>{impacted.size} 个单元</b>
            <span>{impacted.size ? [...impacted].map(nameOf).join('、') : '没有发现上游依赖'}</span>
            <small>来源：GitNexus CALLS / IMPORTS · {map.codeGraph?.indexedAt ? new Date(map.codeGraph.indexedAt).toLocaleString('zh-CN') : '已索引'}</small>
          </div>
        </div>
      ) : (
        <div className="impact-columns">
          <div className="impact-col"><h4>结构上游 <em>推断</em></h4>{edgeList(structuralEdges.filter((edge) => edge.to === unit.id), 'in')}</div>
          <div className="impact-col"><h4>结构下游 <em>推断</em></h4>{edgeList(structuralEdges.filter((edge) => edge.from === unit.id), 'out')}</div>
          <div className="impact-col impact-summary"><h4>代码图谱</h4><b>未接入</b><span>构建代码图谱后可查看真实调用链与影响面。</span></div>
        </div>
      )}
    </div>
  );
}

function ProjectDetail({ project, snapshots, requirements, onBack, onCompare, onManagePlugins, onRefresh }) {
  const [tab, setTab] = useState('系统画像');
  const [version, setVersion] = useState(snapshots[0]?.version || null);
  const [detail, setDetail] = useState(null);
  const [detailState, setDetailState] = useState('idle');
  const [selectedUnit, setSelectedUnit] = useState(null);
  const [projectPlugins, setProjectPlugins] = useState(demoPlugins.map((plugin) => ({ ...plugin, state: plugin.enabled ? 'enabled' : 'missing', installedVersion: plugin.enabled ? plugin.version : null, latestVersion: plugin.version })));
  const [graphBusy, setGraphBusy] = useState(false);
  const [graphNotice, setGraphNotice] = useState('');
  const [graphTargetVersion, setGraphTargetVersion] = useState(null);
  const [impactEndpoint, setImpactEndpoint] = useState(null);
  const [endpointImpact, setEndpointImpact] = useState(null);
  const [endpointImpactLoading, setEndpointImpactLoading] = useState(false);
  const [endpointImpactError, setEndpointImpactError] = useState('');
  const snap = snapshots.find((item) => item.version === version) || snapshots[0];
  const history = snap && snapshots[0] && snap.version !== snapshots[0].version;
  const payload = snapshotPayload(detail);

  useEffect(() => {
    if (!snapshots.length) return;
    if (!snapshots.some((item) => item.version === version)) setVersion(snapshots[0].version);
  }, [snapshots, version]);

  useEffect(() => {
    if (!graphTargetVersion) return;
    if (snapshots.some((item) => item.version === graphTargetVersion)) {
      setVersion(graphTargetVersion);
      setGraphTargetVersion(null);
    }
  }, [graphTargetVersion, snapshots]);

  useEffect(() => {
    if (!snap?.version) { setDetail(null); setDetailState('empty'); return undefined; }
    let alive = true;
    setDetailState('loading');
    setDetail(null);
    fetch(`/api/projects/${encodeURIComponent(project.slug)}/snapshots/${encodeURIComponent(snap.version)}`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('not-found'))))
      .then((data) => { if (alive) { setDetail(data); setDetailState('ready'); } })
      .catch(() => { if (alive) { setDetail(null); setDetailState('empty'); } });
    return () => { alive = false; };
  }, [project.slug, snap?.version]);

  useEffect(() => {
    let alive = true;
    fetch(`/api/projects/${encodeURIComponent(project.slug)}/plugins`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('offline'))))
      .then((data) => {
        if (!alive || !Array.isArray(data.items)) return;
        setProjectPlugins(data.items.map((plugin) => ({
          ...plugin,
          enabled: plugin.state === 'enabled',
          installedVersion: plugin.installedVersion,
        })));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [project.slug]);

  useEffect(() => { setSelectedUnit(null); }, [snap?.version]);

  const modules = payload?.modules || [];
  const endpoints = payload?.endpoints || [];
  const risks = payload?.risks || [];
  const ddd = payload?.ddd;
  const visibleModules = selectedUnit ? modules.filter((module) => module.name === selectedUnit.name || module.unit === selectedUnit.name) : modules;
  const visibleEndpoints = selectedUnit ? endpoints.filter((endpoint) => endpoint.service === selectedUnit.name) : endpoints;

  const buildCodeGraph = async () => {
    setGraphBusy(true);
    setGraphNotice('');
    const plugin = (import.meta.env.VITE_PLUGIN_URL || 'http://127.0.0.1:63771/arcvista').replace(/\/+$/, '');
    const platform = (import.meta.env.VITE_PLATFORM_URL || 'http://127.0.0.1:8787').replace(/\/+$/, '');
    const id = encodeURIComponent(project.slug);
    try {
      setGraphNotice('建立 GitNexus 索引…');
      await mutateJson(`${plugin}/api/projects/${id}/codegraph`, 'POST', {}, 240_000);
      setGraphNotice('索引完成，重新分析快照…');
      const analyzed = await mutateJson(`${plugin}/api/projects/${id}/analyze`, 'POST', { useModel: false }, 180_000);
      setGraphNotice('同步到平台…');
      await mutateJson(`${plugin}/api/projects/${id}/sync`, 'POST', { platformUrl: platform }, 30_000);
      setGraphNotice('代码图谱已更新，正在刷新看板');
      setGraphTargetVersion(analyzed.snapshot?.version || null);
      await onRefresh?.();
    } catch (failure) {
      setGraphNotice(String(failure.message || failure));
    } finally {
      setGraphBusy(false);
    }
  };

  const openEndpointImpact = async (endpoint) => {
    setImpactEndpoint(endpoint);
    setEndpointImpact(null);
    setEndpointImpactError('');
    setEndpointImpactLoading(true);
    const plugin = (import.meta.env.VITE_PLUGIN_URL || 'http://127.0.0.1:63771/arcvista').replace(/\/+$/, '');
    try {
      const response = await fetch(`${plugin}/api/projects/${encodeURIComponent(project.slug)}/impact?path=${encodeURIComponent(endpoint.path)}&method=${encodeURIComponent(endpoint.method)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || data.error || `HTTP ${response.status}`);
      setEndpointImpact(data);
    } catch (failure) {
      setEndpointImpactError(String(failure.message || failure));
    } finally {
      setEndpointImpactLoading(false);
    }
  };

  return (
    <div className="page">
      <button className="back-link" onClick={onBack}><Icon name="back" size={12} />所有项目</button>
      <section className="project-head">
        <div>
          <div className="eyebrow">{project.kind} / SNAPSHOT {snap?.version || '—'}</div>
          <h1>{project.name}</h1>
          <div className="chips">
            {(project.stack || []).map((tech) => <span className="chip" key={tech}>{tech}</span>)}
            <span className="chip accent">{project.kind}</span>
          </div>
          <div className="meta">
            <span><Icon name="folder" size={11} />{project.slug}</span>
            <span><Avatar name={project.owner} size={18} />{project.owner}</span>
            <span><Icon name="clock" size={11} />{snap?.at || '等待快照'}</span>
            <span><Icon name="git" size={11} />commit {snap?.commit || '—'}</span>
          </div>
        </div>
        <div className="head-actions">
          <label className="version-control">
            <span>版本</span>
            <select value={snap?.version || ''} onChange={(event) => setVersion(event.target.value)} disabled={!snapshots.length}>
              {snapshots.map((item) => <option key={item.version} value={item.version}>{item.version} · {item.at}</option>)}
            </select>
          </label>
          <button className="btn" disabled={snapshots.length < 2} onClick={() => onCompare(snap?.version)}><Icon name="git" size={12} />对比</button>
        </div>
      </section>

      {history && <div className="history-note">历史快照 · 只读 · 当前显示归档指标；回到最新版本可查看当前工作区。</div>}

      <div className="tabs">
        {TABS.map((item) => <button key={item} className={tab === item ? 'on' : ''} onClick={() => setTab(item)}>{item}</button>)}
      </div>

      {tab === '系统画像' && payload && (
        <section className="panel map-panel">
          <div className="panel-head"><div className="panel-title"><Icon name="grid" size={13} />系统画像<span>/ ARCHITECTURE</span></div><div className="map-head-actions"><span className="hint">{payload.map?.stats?.clients ?? 0} 客户端 · {payload.map?.stats?.services ?? 0} 服务 · {payload.map?.stats?.data ?? 0} 数据组件 · {payload.map?.stats?.libraries ?? 0} 公共库 · {payload.map?.inferred ? '结构推断' : `调用链 ${payload.map?.codeGraph?.crossUnitEdges ?? 0} 条`}</span><button className="btn sm" disabled={graphBusy} onClick={buildCodeGraph}>{graphBusy ? '构建中…' : payload.map?.codeGraph ? '刷新代码图谱' : '构建代码图谱'}</button></div></div>
          <SystemMap map={payload.map} selectedId={selectedUnit?.id} onSelect={setSelectedUnit} />
          <div className="map-legend"><span><i className="client" />接入</span><span><i className="service" />服务</span><span><i className="data" />数据</span>{payload.map?.stats?.libraries > 0 && <span><i className="library" />公共库</span>}{!payload.map?.inferred && <span><i className="call" />调用链</span>}</div>
          {selectedUnit && <MapImpact unit={selectedUnit} map={payload.map} modules={modules} endpoints={endpoints} onSelect={setSelectedUnit} onClear={() => setSelectedUnit(null)} />}
          {graphNotice && <div className="map-notice">{graphNotice}</div>}
        </section>
      )}

      {tab === '系统画像' && (
        <div className="detail-grid">
          <section className="panel">
            <div className="panel-head"><div className="panel-title"><Icon name="grid" size={13} />系统画像<span>/ SYSTEM PORTRAIT</span></div><span className="hint">{visibleModules.length || snap?.modules || '—'} 个模块 · {visibleEndpoints.length || snap?.endpoints || '—'} 个接口</span></div>
            <div className="stat-grid">
              <div><span>健康度</span><b>{snap?.health ?? '—'}</b></div>
              <div><span>接口</span><b>{endpoints.length || snap?.endpoints || '—'}</b></div>
              <div><span>模块</span><b>{modules.length || snap?.modules || '—'}</b></div>
              <div><span>风险</span><b className="danger">{risks.length || snap?.risks || 0}</b></div>
              <div><span>能力覆盖</span><b>{snap?.coverage ?? '—'}%</b></div>
            </div>
            {detailState === 'loading' ? (
              <div className="loading-line">读取快照 payload…</div>
            ) : payload ? (
              <>
                <div className="data-head"><span>模块结构{selectedUnit ? ` · ${selectedUnit.name}` : ""}</span><span>{visibleModules.length} 个模块</span></div>
                <ModuleTable modules={visibleModules} />
                <div className="data-head"><span>架构风险</span><span>{risks.length} 条</span></div>
                <RiskList risks={risks} />
              </>
            ) : (
              <EmptyTab icon="grid" title="这个快照只有摘要" copy="种子/远程元数据可能没有模块 payload；由插件分析生成的新快照会包含模块、接口与风险明细。" />
            )}
          </section>
          <aside className="rail">
            <section className="panel">
              <div className="panel-head"><div className="panel-title"><Icon name="clock" size={13} />版本</div><span className="hint">{snapshots.length} 个快照</span></div>
              <div className="snap-list">
                {snapshots.map((item) => (
                  <button key={item.version} className={item.version === snap?.version ? 'on' : ''} onClick={() => setVersion(item.version)}>
                    <b>{item.version}</b><span>{item.at}</span><em>{item.health}</em>
                  </button>
                ))}
              </div>
            </section>
            <section className="panel">
              <div className="panel-head"><div className="panel-title"><Icon name="check" size={13} />DDD 判定</div><span className="hint">{ddd?.score != null ? `${ddd.score} / 100` : '—'}</span></div>
              <div className="ddd-panel">
                <b>{ddd?.level || '等待 payload'}</b>
                <div className="ddd-stats"><span>上下文 <b>{ddd?.contexts ?? '—'}</b></span><span>聚合 <b>{ddd?.aggregates ?? '—'}</b></span><span>事件 <b>{ddd?.events ?? '—'}</b></span></div>
                {(ddd?.issues || []).slice(0, 2).map((issue) => <p key={issue.title}>{issue.title} · {issue.detail}</p>)}
              </div>
            </section>
            <section className="panel">
              <div className="panel-head"><div className="panel-title"><Icon name="plug" size={13} />插件</div><span className="hint">{projectPlugins.filter((plugin) => plugin.enabled).length} / {projectPlugins.length}</span></div>
              <div className="mini-plugins">
                {projectPlugins.slice(0, 5).map((plugin) => <span key={plugin.id} className={plugin.enabled ? 'on' : ''}>{plugin.name}</span>)}
              </div>
              {onManagePlugins && <button className="text-link plugin-manage" onClick={onManagePlugins}>管理插件状态与升级</button>}
            </section>
          </aside>
        </div>
      )}

      {tab === '接口清单' && (
        <section className="panel">
          <div className="panel-head"><div className="panel-title"><Icon name="grid" size={13} />接口清单<span>/ ENDPOINTS</span></div><span className="hint">{visibleEndpoints.length} 个端点</span></div>
          {visibleEndpoints.length ? <EndpointTable endpoints={visibleEndpoints} onImpact={openEndpointImpact} /> : <EmptyTab icon="grid" title="没有接口明细" copy="当前快照没有 payload 或未提取到端点。" />}
        </section>
      )}

      {tab === '规范' && <ConventionsView conventions={payload?.conventions} />}
      {tab === '工作流' && <WorkflowView comet={payload?.comet} />}
      {tab === '业务 Wiki' && <BusinessWikiView wiki={payload?.wiki} />}

      <section className="panel requirements">
        <div className="panel-head"><div className="panel-title"><Icon name="clock" size={13} />在途需求</div><span className="hint">{requirements.length} 个</span></div>
        {requirements.length ? requirements.map((item) => (
          <div className="req-row" key={item.id}>
            <span className="req-id">{item.id}</span>
            <span className="req-title">{item.title}</span>
            <Avatar name={item.owner} size={21} />
            <span className="req-stage">{item.stage}</span>
            <span className="req-bar"><i style={{ width: `${item.progress}%` }} /></span>
            <span className="req-pct">{item.progress}%</span>
          </div>
        )) : <div className="inline-empty">这个项目还没有同步需求。</div>}
      </section>
      {impactEndpoint && <EndpointImpactModal endpoint={impactEndpoint} data={endpointImpact} loading={endpointImpactLoading} error={endpointImpactError} onClose={() => { setImpactEndpoint(null); setEndpointImpact(null); }} />}
    </div>
  );
}

function DiffCard({ title, changes, renderItem, fields }) {
  const added = changes?.added || [];
  const removed = changes?.removed || [];
  const changed = changes?.changed || [];
  const empty = !added.length && !removed.length && !changed.length;
  return (
    <section className="diff-card">
      <div className="diff-card-head"><b>{title}</b><span><em className="added">+{added.length}</em><em className="removed">−{removed.length}</em><em className="changed">~{changed.length}</em></span></div>
      <div className="diff-list">
        {added.map((item, index) => (
          <div className="diff-item added" key={`add-${index}`}><i>+</i><div><b>{renderItem(item)}</b><small>{item.service || item.unit || item.severity || ''}</small></div></div>
        ))}
        {removed.map((item, index) => (
          <div className="diff-item removed" key={`del-${index}`}><i>−</i><div><b>{renderItem(item)}</b><small>{item.service || item.unit || item.severity || ''}</small></div></div>
        ))}
        {changed.map((item, index) => (
          <div className="diff-item changed" key={`chg-${index}`}><i>~</i><div><b>{renderItem(item.after)}</b><small>{fields.map((field) => `${field}: ${item.before[field] ?? '—'} → ${item.after[field] ?? '—'}`).join(' · ')}</small></div></div>
        ))}
        {empty && <div className="diff-empty">无变化</div>}
      </div>
    </section>
  );
}

function CompareModal({ project, snapshots, initialVersion, onClose }) {
  const initialIndex = Math.max(snapshots.findIndex((item) => item.version === initialVersion), 0);
  const [a, setA] = useState(snapshots[Math.min(initialIndex + 1, snapshots.length - 1)]?.version || snapshots[0]?.version);
  const [b, setB] = useState(initialVersion || snapshots[0]?.version);
  const [diff, setDiff] = useState(null);
  const [diffState, setDiffState] = useState('idle');
  const [impact, setImpact] = useState(null);
  const [impactState, setImpactState] = useState('idle');
  const base = snapshots.find((item) => item.version === a);
  const target = snapshots.find((item) => item.version === b);

  useEffect(() => {
    if (!a || !b) return undefined;
    let alive = true;
    setDiffState('loading');
    setDiff(null);
    fetch(`/api/projects/${encodeURIComponent(project.slug)}/diff?from=${encodeURIComponent(a)}&to=${encodeURIComponent(b)}`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('offline'))))
      .then((data) => { if (alive) { setDiff(data); setDiffState('ready'); } })
      .catch(() => { if (alive) { setDiff(null); setDiffState('empty'); } });
    return () => { alive = false; };
  }, [project.slug, a, b]);

  useEffect(() => {
    if (!diff?.payloadAvailable) { setImpact(null); setImpactState('idle'); return undefined; }
    const endpoints = [
      ...(diff.changes?.endpoints?.added || []),
      ...(diff.changes?.endpoints?.removed || []),
      ...(diff.changes?.endpoints?.changed || []).map((change) => change.after),
    ].slice(0, 8);
    if (!endpoints.length) { setImpact(null); setImpactState('empty'); return undefined; }
    let alive = true;
    const plugin = (import.meta.env.VITE_PLUGIN_URL || 'http://127.0.0.1:63771/arcvista').replace(/\/+$/, '');
    setImpactState('loading');
    mutateJson(`${plugin}/api/projects/${encodeURIComponent(project.slug)}/impact/batch`, 'POST', {
      endpoints: endpoints.map((endpoint) => ({ method: endpoint.method, path: endpoint.path })),
    }, 60_000)
      .then((data) => { if (alive) { setImpact(data); setImpactState('ready'); } })
      .catch(() => { if (alive) { setImpact(null); setImpactState('error'); } });
    return () => { alive = false; };
  }, [diff, project.slug]);

  if (!base || !target) return null;
  const delta = (key) => Number(target[key] || 0) - Number(base[key] || 0);
  const deltaClass = (value, invert) => (value === 0 ? '' : (invert ? value < 0 : value > 0) ? 'good' : 'bad');
  const changes = diff?.changes;
  const affectedEndpoints = changes ? [
    ...(changes.endpoints?.added || []),
    ...(changes.endpoints?.removed || []),
    ...(changes.endpoints?.changed || []).map((change) => change.after),
  ] : [];
  const affectedServices = [...new Set(affectedEndpoints.map((endpoint) => endpoint.service).filter(Boolean))];
  const affectedModules = changes ? [
    ...(changes.modules?.added || []),
    ...(changes.modules?.removed || []),
    ...(changes.modules?.changed || []).map((change) => change.after),
  ] : [];
  const impactedUnits = new Set();
  for (const item of impact?.items || []) {
    for (const entry of item.consumers || []) if (entry.unit?.name) impactedUnits.add(entry.unit.name);
    for (const entry of item.handlers || []) if (entry.unit?.name) impactedUnits.add(entry.unit.name);
    for (const entry of item.downstream || []) if (entry.unit) impactedUnits.add(entry.unit);
  }

  return (
    <div className="modal-scrim" onClick={onClose}>
      <div className="compare-modal" onClick={(event) => event.stopPropagation()}>
        <div className="compare-head">
          <div><div className="eyebrow">VERSION DIFF / {project.name}</div><h2>版本对比</h2><p>选择两个快照，看看架构、契约与风险发生了什么。</p></div>
          <button className="icon-btn" onClick={onClose}><Icon name="close" size={15} /></button>
        </div>
        <div className="compare-body">
          <div className="compare-selects">
            <label><span>基线</span><select value={a} onChange={(event) => setA(event.target.value)}>{snapshots.map((item) => <option key={item.version} value={item.version}>{item.version} · {item.at}</option>)}</select></label>
            <span className="compare-arrow">→</span>
            <label><span>对比</span><select value={b} onChange={(event) => setB(event.target.value)}>{snapshots.map((item) => <option key={item.version} value={item.version}>{item.version} · {item.at}</option>)}</select></label>
          </div>
          <div className="compare-kpis">
            {[['健康度', 'health'], ['接口', 'endpoints'], ['模块', 'modules'], ['风险', 'risks'], ['能力覆盖', 'coverage']].map(([label, key]) => (
              <div className="ck" key={key}><span>{label}</span><b>{base[key]} → {target[key]}</b><em className={deltaClass(delta(key), key === 'risks')}>{delta(key) > 0 ? `+${delta(key)}` : delta(key)}</em></div>
            ))}
          </div>

          {diffState === 'loading' && <div className="diff-loading">正在比对端点、模块与风险…</div>}
          {diffState !== 'loading' && diff && !diff.payloadAvailable && (
            <div className="compare-note"><Icon name="alert" size={13} />这两个快照只有摘要，没有 payload；端点 / 模块级差异需要插件生成的新快照。</div>
          )}
          {diffState !== 'loading' && diff?.payloadAvailable && (
            <div className="diff-grid">
              <DiffCard title="接口" changes={changes?.endpoints} fields={['service', 'auth', 'contract']} renderItem={(item) => `${item.method} ${item.path}`} />
              <DiffCard title="模块" changes={changes?.modules} fields={['type', 'files', 'loc', 'coverage', 'risk']} renderItem={(item) => item.name} />
              <DiffCard title="风险" changes={changes?.risks} fields={['severity', 'detail']} renderItem={(item) => item.title} />
            </div>
          )}

          {changes && affectedEndpoints.length > 0 && (
            <div className="affected-panel">
              <div className="affected-head"><div><span>VERSION IMPACT</span><b>本次版本影响</b></div><span className={`plugin-state ${impactState === 'ready' ? 'enabled' : impactState === 'error' ? 'missing' : ''}`}>{impactState === 'ready' ? `代码图谱 · ${impactedUnits.size} 个单元` : impactState === 'loading' ? '查询代码图谱…' : impactState === 'error' ? '代码图谱不可用' : '未接入代码图谱'}</span></div>
              <div className="affected-stats">
                <div><span>变更接口</span><b>{affectedEndpoints.length}</b></div>
                <div><span>受影响服务</span><b>{affectedServices.length}</b></div>
                <div><span>变更模块</span><b>{affectedModules.length}</b></div>
                <div><span>受影响单元</span><b>{impactedUnits.size}</b></div>
              </div>
              {affectedServices.length > 0 && <div className="affected-tags"><span>服务</span>{affectedServices.map((service) => <em key={service}>{service}</em>)}{[...impactedUnits].slice(0, 6).map((unit) => <em className="unit" key={unit}>{unit}</em>)}</div>}
            </div>
          )}
          <div className="compare-timeline">
            {snapshots.slice().reverse().map((item) => <div className={`ct-node ${item.version === a ? 'a' : ''} ${item.version === b ? 'b' : ''}`} key={item.version}><i /><b>{item.version}</b><span>{item.at}</span></div>)}
          </div>
          <div className="compare-note"><Icon name="alert" size={13} />历史快照不会被修改；切换版本只改变看板上下文。</div>
        </div>
        <div className="compare-foot"><span className="hint">Git commit {target.commit} · 只读对比</span><div><button className="btn" onClick={onClose}>关闭</button></div></div>
      </div>
    </div>
  );
}

function stateLabel(state) {
  return { enabled: '已启用', disabled: '已停用', missing: '未安装', config: '待配置' }[state] || '未安装';
}

function Settings({ projects, initialProject, onBack, onLogout }) {
  const projectList = projects?.length ? projects : demoProjects;
  const [slug, setSlug] = useState(initialProject?.slug || projectList[0]?.slug || '');
  const [catalog, setCatalog] = useState([]);
  const [items, setItems] = useState(demoPlugins.map((plugin) => ({
    ...plugin,
    latestVersion: plugin.version,
    installedVersion: plugin.enabled ? plugin.version : null,
    state: plugin.enabled ? 'enabled' : 'missing',
  })));
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [runtime, setRuntime] = useState([]);
  const [runtimeError, setRuntimeError] = useState('');
  const [runtimeNotice, setRuntimeNotice] = useState('');
  const [runtimeBusy, setRuntimeBusy] = useState('');
  const [versions, setVersions] = useState({});
  const [runtimeSpec, setRuntimeSpec] = useState('');
  const [runtimeInstalling, setRuntimeInstalling] = useState(false);
  const pluginBase = (import.meta.env.VITE_PLUGIN_URL || 'http://127.0.0.1:63771/arcvista').replace(/\/+$/, '');

  const loadRuntime = async () => {
    try {
      const response = await fetch(`${pluginBase}/api/dsh/bundles`);
      if (!response.ok) throw new Error('offline');
      const data = await response.json();
      setRuntime((data.items || []).filter((bundle) => bundle.installed));
      setRuntimeError('');
    } catch {
      setRuntimeError('DSH 插件桥不可用；确认 ArcVista 插件已安装且 DSH 正在运行。');
    }
  };

  const loadProjectPlugins = async (nextSlug = slug) => {
    if (!nextSlug) return;
    setLoading(true);
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(nextSlug)}/plugins`);
      if (!response.ok) throw new Error('offline');
      const data = await response.json();
      setItems((data.items || []).map((plugin) => ({
        id: plugin.id,
        name: plugin.name,
        description: plugin.description,
        category: plugin.category,
        latestVersion: plugin.latestVersion,
        installedVersion: plugin.installedVersion,
        enabled: plugin.state === 'enabled',
        state: plugin.state || 'missing',
      })));
      setError('');
    } catch {
      setError('平台 API 不可用；当前显示演示插件状态。');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetch('/api/plugins')
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('offline'))))
      .then((data) => setCatalog(data.items || []))
      .catch(() => setCatalog([]));
  }, []);

  useEffect(() => {
    loadRuntime();
  }, []);

  useEffect(() => {
    loadProjectPlugins(slug);
  }, [slug]);

  const changeState = async (plugin, nextState) => {
    setBusy(plugin.id);
    setError('');
    try {
      await mutateJson(`/api/projects/${encodeURIComponent(slug)}/plugins/${encodeURIComponent(plugin.id)}`, 'PUT', {
        state: nextState,
        version: nextState === 'enabled' ? plugin.latestVersion : undefined,
      });
      await loadProjectPlugins(slug);
    } catch (failure) {
      setError(String(failure.message || failure));
    } finally {
      setBusy('');
    }
  };

  const upgrade = async (plugin) => {
    setBusy(plugin.id);
    setError('');
    try {
      await mutateJson(`/api/projects/${encodeURIComponent(slug)}/plugins/${encodeURIComponent(plugin.id)}/upgrade`, 'POST', {});
      await loadProjectPlugins(slug);
    } catch (failure) {
      setError(String(failure.message || failure));
    } finally {
      setBusy('');
    }
  };

  const checkRuntimeVersions = async (bundle) => {
    setRuntimeBusy(bundle.name);
    setRuntimeNotice('');
    try {
      const response = await fetch(`${pluginBase}/api/dsh/bundles/${encodeURIComponent(bundle.name)}/versions`);
      const data = await response.json();
      setVersions((current) => ({ ...current, [bundle.name]: data }));
      if (data.status !== 'listed' || !data.versions?.length) setRuntimeNotice(`${bundle.name}: 没有可用的新版本`);
    } catch (failure) {
      setRuntimeNotice(`${bundle.name}: ${String(failure.message || failure)}`);
    } finally {
      setRuntimeBusy('');
    }
  };

  const mutateRuntime = async (bundle, action, payload, success) => {
    setRuntimeBusy(bundle.name);
    setRuntimeNotice('');
    try {
      const path = action === 'update'
        ? `/api/dsh/bundles/${encodeURIComponent(bundle.name)}/update`
        : `/api/dsh/bundles/${encodeURIComponent(bundle.name)}/enabled`;
      await mutateJson(`${pluginBase}${path}`, 'POST', payload, 120_000);
      setRuntimeNotice(success);
      await loadRuntime();
    } catch (failure) {
      setRuntimeNotice(`${bundle.name}: ${String(failure.message || failure)}`);
    } finally {
      setRuntimeBusy('');
    }
  };

  const installRuntime = async () => {
    if (!runtimeSpec.trim()) return;
    setRuntimeInstalling(true);
    setRuntimeNotice('');
    try {
      await mutateJson(`${pluginBase}/api/dsh/bundles/install`, 'POST', { spec: runtimeSpec.trim() }, 180_000);
      setRuntimeNotice(`${runtimeSpec.trim()} 安装完成`);
      setRuntimeSpec('');
      await loadRuntime();
    } catch (failure) {
      setRuntimeNotice(String(failure.message || failure));
    } finally {
      setRuntimeInstalling(false);
    }
  };

  const enabled = items.filter((plugin) => plugin.state === 'enabled').length;
  const upgradable = items.filter((plugin) => plugin.installedVersion && plugin.latestVersion && plugin.installedVersion !== plugin.latestVersion).length;

  const buildCodeGraph = async () => {
    setGraphBusy(true);
    setGraphNotice('');
    const plugin = (import.meta.env.VITE_PLUGIN_URL || 'http://127.0.0.1:63771/arcvista').replace(/\/+$/, '');
    const platform = (import.meta.env.VITE_PLATFORM_URL || 'http://127.0.0.1:8787').replace(/\/+$/, '');
    const id = encodeURIComponent(project.slug);
    try {
      setGraphNotice('建立 GitNexus 索引…');
      await mutateJson(`${plugin}/api/projects/${id}/codegraph`, 'POST', {}, 240_000);
      setGraphNotice('索引完成，重新分析快照…');
      const analyzed = await mutateJson(`${plugin}/api/projects/${id}/analyze`, 'POST', { useModel: false }, 180_000);
      setGraphNotice('同步到平台…');
      await mutateJson(`${plugin}/api/projects/${id}/sync`, 'POST', { platformUrl: platform }, 30_000);
      setGraphNotice('代码图谱已更新，正在刷新看板');
      setGraphTargetVersion(analyzed.snapshot?.version || null);
      await onRefresh?.();
    } catch (failure) {
      setGraphNotice(String(failure.message || failure));
    } finally {
      setGraphBusy(false);
    }
  };

  const openEndpointImpact = async (endpoint) => {
    setImpactEndpoint(endpoint);
    setEndpointImpact(null);
    setEndpointImpactError('');
    setEndpointImpactLoading(true);
    const plugin = (import.meta.env.VITE_PLUGIN_URL || 'http://127.0.0.1:63771/arcvista').replace(/\/+$/, '');
    try {
      const response = await fetch(`${plugin}/api/projects/${encodeURIComponent(project.slug)}/impact?path=${encodeURIComponent(endpoint.path)}&method=${encodeURIComponent(endpoint.method)}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || data.error || `HTTP ${response.status}`);
      setEndpointImpact(data);
    } catch (failure) {
      setEndpointImpactError(String(failure.message || failure));
    } finally {
      setEndpointImpactLoading(false);
    }
  };

  return (
    <div className="page">
      <button className="back-link" onClick={onBack}><Icon name="back" size={12} />所有项目</button>
      <section className="hero compact">
        <div className="eyebrow">SETTINGS / PLUGINS</div>
        <h1>设置与<em>插件</em>。</h1>
        <p>插件决定一个项目能看到多深。平台保存启用状态与版本，分析仍在本机插件端完成。</p>
      </section>
      <section className="panel">
        <div className="panel-head"><div className="panel-title"><Icon name="plug" size={13} />插件管理</div><span className="hint">{enabled} / {items.length} 已启用 · {upgradable} 个可升级</span></div>
        <div className="settings-project-bar">
          <label><span>管理项目</span><select value={slug} onChange={(event) => setSlug(event.target.value)}>{projectList.map((project) => <option key={project.slug || project.id} value={project.slug || project.id}>{project.name}</option>)}</select></label>
          <div><span>{catalog.length || items.length} 个插件</span><span>{loading ? '读取中…' : `${enabled} 个已启用`}</span></div>
        </div>
        {error && <div className="settings-error"><Icon name="alert" size={13} />{error}</div>}
        <div className="plugin-grid settings-grid">
          {items.map((plugin) => {
            const canUpgrade = plugin.installedVersion && plugin.latestVersion && plugin.installedVersion !== plugin.latestVersion;
            const isBusy = busy === plugin.id;
            return (
              <div className="plugin-card" key={plugin.id}>
                <div className="plugin-top"><b>{plugin.name}</b><span>v{plugin.latestVersion}</span></div>
                <p>{plugin.description}</p>
                <div className="plugin-meta">
                  <span className={`plugin-state ${plugin.state}`}>{stateLabel(plugin.state)}</span>
                  <span>{plugin.installedVersion ? `已安装 v${plugin.installedVersion}` : '尚未安装'}</span>
                </div>
                <div className="plugin-foot">
                  <span className="hint">{plugin.category || 'analysis'}</span>
                  <div className="plugin-actions">
                    {canUpgrade && <button className="btn sm primary" disabled={isBusy} onClick={() => upgrade(plugin)}>升级到 v{plugin.latestVersion}</button>}
                    {plugin.state === 'enabled'
                      ? <button className="btn sm" disabled={isBusy} onClick={() => changeState(plugin, 'disabled')}>停用</button>
                      : <button className="btn sm" disabled={isBusy} onClick={() => changeState(plugin, 'enabled')}>{plugin.state === 'missing' ? '安装' : '启用'}</button>}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
      <section className="panel">
        <div className="panel-head"><div className="panel-title"><Icon name="plug" size={13} />DSH 运行时<span>/ BUNDLES</span></div><span className="hint">{runtime.length} 个已安装 bundle</span></div>
        <div className="runtime-note">这里操作真实 DSH profile 里的 bundle；项目能力插件是平台侧的逻辑状态。</div>
        {runtimeError && <div className="settings-error"><Icon name="alert" size={13} />{runtimeError}</div>}
        {runtimeNotice && <div className="runtime-notice">{runtimeNotice}</div>}
        <div className="runtime-list">
          {runtime.map((bundle) => {
            const versionInfo = versions[bundle.name];
            const next = versionInfo?.versions?.[0];
            const isBusy = runtimeBusy === bundle.name;
            return (
              <div className="runtime-row" key={bundle.name}>
                <div className="runtime-main"><b>{bundle.name}</b><span>{bundle.description || 'DSH bundle'}</span></div>
                <span className="runtime-version">v{bundle.version || '—'}</span>
                <span className={`plugin-state ${bundle.enabled ? 'enabled' : 'disabled'}`}>{bundle.enabled ? '已启用' : '已停用'}</span>
                <div className="runtime-actions">
                  <button className="btn sm" disabled={isBusy} onClick={() => checkRuntimeVersions(bundle)}>检查更新</button>
                  {next && <button className="btn sm primary" disabled={isBusy} onClick={() => mutateRuntime(bundle, 'update', { version: next.version }, `${bundle.name} 已更新到 v${next.version}`)}>升级到 v{next.version}</button>}
                  <button className="btn sm" disabled={isBusy || bundle.name === 'dsh-arcvista'} onClick={() => mutateRuntime(bundle, 'enabled', { enabled: !bundle.enabled }, `${bundle.name} 已${bundle.enabled ? '停用' : '启用'}`)}>{bundle.name === 'dsh-arcvista' ? '当前插件' : bundle.enabled ? '停用' : '启用'}</button>
                </div>
              </div>
            );
          })}
          {!runtime.length && !runtimeError && <div className="inline-empty">没有读取到已安装的 DSH bundle。</div>}
        </div>
        <div className="runtime-install">
          <input value={runtimeSpec} onChange={(event) => setRuntimeSpec(event.target.value)} placeholder="npm spec 或本地路径，例如 dsh-plugin-name@1.2.0" />
          <button className="btn sm" disabled={runtimeInstalling || !runtimeSpec.trim()} onClick={installRuntime}>{runtimeInstalling ? '安装中…' : '安装 bundle'}</button>
          <span>受 ARCVISTA_DSH_ALLOWLIST 限制</span>
        </div>
      </section>
      <section className="panel">
        <div className="panel-head"><div className="panel-title"><Icon name="settings" size={13} />平台</div></div>
        <div className="setting-line"><span>同步端点</span><code>https://arcvista.internal.corp/api/v1</code></div>
        <div className="setting-line"><span>元数据范围</span><code>项目 / 快照 / 需求 / 插件状态</code></div>
        <div className="setting-line"><span>源码上传</span><code>永不</code></div>
        <div className="setting-line"><span>管理员</span><button className="btn sm" onClick={onLogout}>退出登录</button></div>
      </section>
    </div>
  );
}

async function postJson(url, body, timeoutMs = 120_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
    if (!response.ok) throw new Error(data.message || data.error || `HTTP ${response.status}`);
    return data;
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('请求超时，请确认插件/平台是否在运行');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function mutateJson(url, method, body, timeoutMs = 30_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body || {}),
      signal: controller.signal,
    });
    const text = await response.text();
    let data;
    try { data = JSON.parse(text); } catch { data = {}; }
    if (!response.ok) throw new Error(data.message || data.error || `HTTP ${response.status}`);
    return data;
  } catch (failure) {
    if (failure.name === 'AbortError') throw new Error('请求超时');
    throw failure;
  } finally {
    clearTimeout(timer);
  }
}

function AddProjectModal({ onClose, onImported }) {
  const [projectPath, setProjectPath] = useState('');
  const [name, setName] = useState('');
  const [pluginBase, setPluginBase] = useState(import.meta.env.VITE_PLUGIN_URL || 'http://127.0.0.1:63771/arcvista');
  const [platformBase, setPlatformBase] = useState(import.meta.env.VITE_PLATFORM_URL || 'http://127.0.0.1:8787');
  const [useModel, setUseModel] = useState(true);
  const [commit, setCommit] = useState(false);
  const [phase, setPhase] = useState('idle');
  const [error, setError] = useState('');

  const running = phase !== 'idle' && phase !== 'error';

  const submit = async (event) => {
    event.preventDefault();
    if (!projectPath.trim()) return;
    setError('');
    setPhase('import');
    const plugin = pluginBase.trim().replace(/\/+$/, '');
    const platform = platformBase.trim().replace(/\/+$/, '');
    try {
      const created = await postJson(`${plugin}/api/projects`, {
        path: projectPath.trim(),
        name: name.trim() || undefined,
      }, 30_000);
      const id = created.project.id;
      setPhase('analyze');
      const analyzed = await postJson(`${plugin}/api/projects/${encodeURIComponent(id)}/analyze`, {
        useModel,
        commit,
      }, 180_000);
      setPhase('sync');
      await postJson(`${plugin}/api/projects/${encodeURIComponent(id)}/sync`, {
        platformUrl: platform,
      }, 30_000);
      setPhase('done');
      await onImported?.({ id, project: analyzed.project, analysis: analyzed });
    } catch (failure) {
      setPhase('error');
      setError(String(failure.message || failure));
    }
  };

  const steps = [
    ['import', '注册本地目录'],
    ['analyze', useModel ? '扫描 + DSH 模型分析' : '扫描 + 确定性分析'],
    ['sync', '推送快照到平台'],
    ['done', '完成'],
  ];
  const phaseIndex = steps.findIndex(([key]) => key === phase);

  return (
    <div className="modal-scrim" onClick={running ? undefined : onClose}>
      <form className="add-modal" onSubmit={submit} onClick={(event) => event.stopPropagation()}>
        <div className="compare-head"><div><div className="eyebrow">ADD PROJECT</div><h2>添加项目</h2><p>平台发起，本机 DSH 插件执行导入与分析；源码与 README 不会上传。</p></div><button type="button" className="icon-btn" onClick={onClose}><Icon name="close" size={15} /></button></div>
        <div className="add-body">
          <label className="field"><span>本地目录（绝对路径）</span><input value={projectPath} onChange={(event) => setProjectPath(event.target.value)} placeholder="/Users/you/projects/cloud-mall" autoFocus required /></label>
          <div className="add-grid">
            <label className="field"><span>项目名称（可选）</span><input value={name} onChange={(event) => setName(event.target.value)} placeholder="自动使用目录名" /></label>
            <label className="field"><span>DSH 插件地址</span><input value={pluginBase} onChange={(event) => setPluginBase(event.target.value)} /></label>
          </div>
          <label className="field"><span>平台 API 地址</span><input value={platformBase} onChange={(event) => setPlatformBase(event.target.value)} /></label>
          <div className="add-checks">
            <label><input type="checkbox" checked={useModel} onChange={(event) => setUseModel(event.target.checked)} /> 使用 DSH 模型增强</label>
            <label><input type="checkbox" checked={commit} onChange={(event) => setCommit(event.target.checked)} /> 生成 Git 提交（仅 .arcvista）</label>
          </div>
          <div className="add-flow">
            {steps.map(([key, label], index) => (
              <div className={`add-step ${phaseIndex > index || phase === 'done' ? 'done' : ''} ${phase === key ? 'active' : ''}`} key={key}>
                <i>{phaseIndex > index || phase === 'done' ? '✓' : index + 1}</i><span>{label}</span>
              </div>
            ))}
          </div>
          {error && <div className="add-error"><Icon name="alert" size={13} /><span>{error}</span></div>}
          {phase === 'done' && <div className="add-success"><Icon name="check" size={13} /><span>项目已加入平台，看板已刷新。</span></div>}
        </div>
        <div className="compare-foot">
          <span className="hint">只读取目录；模型调用走 DSH 当前默认模型</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" onClick={onClose} disabled={running}>取消</button>
            <button type="submit" className="btn primary" disabled={running || !projectPath.trim()}>{running ? '处理中…' : '导入并分析'}</button>
          </div>
        </div>
      </form>
    </div>
  );
}

function Toast({ toast }) {
  if (!toast) return null;
  return <div className={`toast ${toast.type || ''}`}><Icon name={toast.type === 'warn' ? 'alert' : 'check'} size={13} /><div><b>{toast.title}</b>{toast.message && <span>{toast.message}</span>}</div></div>;
}

function Login({ onLogin }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
        credentials: 'same-origin',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error === 'invalid_credentials' ? '用户名或密码不正确' : (data.message || data.error || '登录失败'));
      onLogin(data.user);
    } catch (failure) {
      setError(String(failure.message || failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-brand"><span className="brand-mark"><Icon name="logo" size={20} /></span><div><b>ArcVista<span>.</span></b><small>观界 · 管理端</small></div></div>
        <div className="eyebrow">ADMIN SIGN IN</div>
        <h1>登录管理端。</h1>
        <p>查看系统接入、SDD 工作流与交付状态。</p>
        <form onSubmit={submit}>
          <label className="field"><span>用户名</span><input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" required /></label>
          <label className="field"><span>密码</span><input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" autoFocus required /></label>
          {error && <div className="add-error"><Icon name="alert" size={13} /><span>{error}</span></div>}
          <button className="btn primary auth-submit" type="submit" disabled={busy}>{busy ? '登录中…' : '登录'}</button>
        </form>
        <div className="auth-foot">管理员账号由 `ADMIN_USER` / `ADMIN_PASSWORD` 配置</div>
      </div>
    </div>
  );
}

export default function App() {
  const [auth, setAuth] = useState({ state: 'loading', user: null });
  const [projects, setProjects] = useState(demoProjects);
  const [selected, setSelected] = useState(null);
  const [view, setView] = useState('portfolio');
  const [compareFrom, setCompareFrom] = useState(null);
  const [addOpen, setAddOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const [snapshots, setSnapshots] = useState([]);
  const [requirements, setRequirements] = useState([]);
  const [projectReload, setProjectReload] = useState(0);

  useEffect(() => {
    fetch('/api/auth/me', { credentials: 'same-origin' })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('anonymous'))))
      .then((data) => setAuth({ state: 'authenticated', user: data.user }))
      .catch(() => setAuth({ state: 'anonymous', user: null }));
  }, []);

  const loadProjects = async () => {
    const response = await fetch('/api/projects');
    if (!response.ok) return [];
    const data = await response.json();
    if (!Array.isArray(data.items) || !data.items.length) return [];
    const mapped = data.items.map((item) => ({
      ...item,
      id: item.slug,
      owner: item.ownerName || item.owner || '',
      latestVersion: item.latestVersion || '远程',
      lastSnapshotAt: item.lastSnapshotAt || '等待同步',
      requirementCount: item.requirementCount || 0,
      coverage: item.coverage ?? 0,
      risk: item.riskCount ?? item.risk ?? 0,
      stack: item.stack || [],
    }));
    setProjects(mapped);
    return mapped;
  };

  useEffect(() => {
    if (auth.state !== 'authenticated') return;
    loadProjects().catch(() => {});
  }, [auth.state]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (auth.state !== 'authenticated' || view !== 'project' || !selected) return undefined;
    let alive = true;
    const fallbackProject = demoProjects.find((project) => project.slug === selected.slug);
    setSnapshots(demoSnapshots[selected.slug] || []);
    setRequirements(demoRequirements[selected.slug] || []);
    Promise.all([
      fetch(`/api/projects/${encodeURIComponent(selected.slug)}`).then((response) => (response.ok ? response.json() : Promise.reject(new Error('offline')))),
      fetch(`/api/projects/${encodeURIComponent(selected.slug)}/snapshots`).then((response) => (response.ok ? response.json() : Promise.reject(new Error('offline')))),
    ]).then(([detail, versionList]) => {
      if (!alive) return;
      if (Array.isArray(versionList.items) && versionList.items.length) {
        setSnapshots(versionList.items.map(formatSnapshot));
      }
      if (Array.isArray(detail.requirements)) {
        setRequirements(detail.requirements.map((item) => ({
          id: item.id,
          title: item.title,
          stage: item.stage,
          progress: item.progress,
          owner: item.ownerName || item.owner || '',
        })));
      }
      if (!selected.stack?.length && fallbackProject?.stack?.length) {
        setSelected((current) => current ? { ...current, stack: fallbackProject.stack } : current);
      }
    }).catch(() => {});
    return () => { alive = false; };
  }, [view, selected?.slug, projectReload]);

  const openProject = (project) => {
    setSelected(project);
    setView('project');
  };

  const goHome = () => {
    setSelected(null);
    setView('portfolio');
  };

  const logout = async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
    setAuth({ state: 'anonymous', user: null });
    setSelected(null);
    setView('portfolio');
  };

  const handleImported = async (result) => {
    setAddOpen(false);
    const items = await loadProjects().catch(() => []);
    const created = items.find((project) => project.slug === result.id);
    if (created) {
      setSelected(created);
      setView('project');
    }
    setToast({
      title: '项目已加入平台',
      message: `${result.project?.name || result.id} · 快照 ${result.analysis?.snapshot?.version || '—'}`,
      type: 'ok',
    });
  };

  if (auth.state === 'loading') return <div className="auth-page"><div className="auth-loading">正在检查登录状态…</div></div>;
  if (auth.state !== 'authenticated') return <Login onLogin={(user) => setAuth({ state: 'authenticated', user })} />;

  return (
    <div className="app">
      <Topbar
        view={view}
        selected={selected}
        onHome={goHome}
        onSettings={() => { setView('settings'); setSelected(null); }}
        onAdd={() => setAddOpen(true)}
        user={auth.user}
      />
      {view === 'portfolio' && <Portfolio projects={projects} onOpen={openProject} onAdd={() => setAddOpen(true)} />}
      {view === 'project' && selected && (
        <ProjectDetail
          key={selected.slug}
          project={selected}
          snapshots={snapshots}
          requirements={requirements}
          onBack={goHome}
          onCompare={(version) => setCompareFrom(version)}
          onManagePlugins={() => setView('settings')}
          onRefresh={() => setProjectReload((value) => value + 1)}
        />
      )}
      {view === 'settings' && <Settings projects={projects} initialProject={selected} onBack={goHome} onLogout={logout} />}
      {compareFrom && selected && <CompareModal project={selected} snapshots={snapshots} initialVersion={compareFrom} onClose={() => setCompareFrom(null)} />}
      {addOpen && <AddProjectModal onClose={() => setAddOpen(false)} onImported={handleImported} />}
      <Toast toast={toast} />
    </div>
  );
}
