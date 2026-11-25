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

function Topbar({ view, selected, onHome, onSettings, onAdd, onProjectBack }) {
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
      <Avatar name="王永康" size={28} />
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

function ProjectDetail({ project, snapshots, requirements, onBack, onCompare }) {
  const [tab, setTab] = useState('系统画像');
  const [version, setVersion] = useState(snapshots[0]?.version || null);
  const snap = snapshots.find((item) => item.version === version) || snapshots[0];
  const history = snap && snapshots[0] && snap.version !== snapshots[0].version;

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
          <button className="btn primary" onClick={() => {}}><Icon name="plus" size={12} />重新分析</button>
        </div>
      </section>

      {history && <div className="history-note">历史快照 · 只读 · 当前显示归档指标；回到最新版本可查看当前工作区。</div>}

      <div className="tabs">
        {TABS.map((item) => <button key={item} className={tab === item ? 'on' : ''} onClick={() => setTab(item)}>{item}</button>)}
      </div>

      {tab === '系统画像' ? (
        <div className="detail-grid">
          <section className="panel">
            <div className="panel-head"><div className="panel-title"><Icon name="grid" size={13} />系统画像<span>/ SYSTEM PORTRAIT</span></div><span className="hint">{snap?.modules || '—'} 个模块 · {snap?.endpoints || '—'} 个接口</span></div>
            <div className="stat-grid">
              <div><span>健康度</span><b>{snap?.health ?? '—'}</b></div>
              <div><span>接口</span><b>{snap?.endpoints ?? '—'}</b></div>
              <div><span>模块</span><b>{snap?.modules ?? '—'}</b></div>
              <div><span>风险</span><b className="danger">{snap?.risks ?? '—'}</b></div>
              <div><span>能力覆盖</span><b>{snap?.coverage ?? '—'}%</b></div>
            </div>
            <div className="empty-state">
              <Icon name="grid" size={24} />
              <b>架构图与模块下钻</b>
              <span>平台端 v1 先承接项目、快照与需求；完整画像由插件端产物接入后渲染。</span>
            </div>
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
              <div className="panel-head"><div className="panel-title"><Icon name="plug" size={13} />插件</div><span className="hint">{demoPlugins.filter((plugin) => plugin.enabled).length} / {demoPlugins.length}</span></div>
              <div className="mini-plugins">
                {demoPlugins.slice(0, 5).map((plugin) => <span key={plugin.id} className={plugin.enabled ? 'on' : ''}>{plugin.name}</span>)}
              </div>
            </section>
          </aside>
        </div>
      ) : (
        <section className="panel placeholder">
          <div className="panel-head"><div className="panel-title"><Icon name="plug" size={13} />{tab}<span>/ PLUGIN DATA</span></div></div>
          <div className="empty-state"><Icon name="plug" size={24} /><b>{tab}由插件提供</b><span>插件接入后，这里会展示该项目的 {tab} 数据；当前平台骨架只保留入口。</span></div>
        </section>
      )}

      <section className="panel requirements">
        <div className="panel-head"><div className="panel-title"><Icon name="clock" size={13} />在途需求</div><span className="hint">{requirements.length} 个</span></div>
        {requirements.map((item) => (
          <div className="req-row" key={item.id}>
            <span className="req-id">{item.id}</span>
            <span className="req-title">{item.title}</span>
            <Avatar name={item.owner} size={21} />
            <span className="req-stage">{item.stage}</span>
            <span className="req-bar"><i style={{ width: `${item.progress}%` }} /></span>
            <span className="req-pct">{item.progress}%</span>
          </div>
        ))}
      </section>
    </div>
  );
}

function CompareModal({ project, snapshots, initialVersion, onClose }) {
  const initialIndex = Math.max(snapshots.findIndex((item) => item.version === initialVersion), 0);
  const [a, setA] = useState(snapshots[Math.min(initialIndex + 1, snapshots.length - 1)]?.version || snapshots[0]?.version);
  const [b, setB] = useState(initialVersion || snapshots[0]?.version);
  const base = snapshots.find((item) => item.version === a);
  const target = snapshots.find((item) => item.version === b);
  if (!base || !target) return null;
  const delta = (key) => Number(target[key] || 0) - Number(base[key] || 0);
  const deltaClass = (value, invert) => (value === 0 ? '' : (invert ? value < 0 : value > 0) ? 'good' : 'bad');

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

function Settings({ plugins, onToggle, onBack }) {
  return (
    <div className="page">
      <button className="back-link" onClick={onBack}><Icon name="back" size={12} />所有项目</button>
      <section className="hero compact">
        <div className="eyebrow">SETTINGS / PLUGINS</div>
        <h1>设置与<em>插件</em>。</h1>
        <p>插件决定一个项目能看到多深。平台只保存启用状态与版本，分析仍在本机插件端完成。</p>
      </section>
      <section className="panel">
        <div className="panel-head"><div className="panel-title"><Icon name="plug" size={13} />插件管理</div><span className="hint">{plugins.filter((item) => item.enabled).length} / {plugins.length} 已启用</span></div>
        <div className="plugin-grid">
          {plugins.map((plugin) => (
            <div className="plugin-card" key={plugin.id}>
              <div className="plugin-top"><b>{plugin.name}</b><span>v{plugin.version}</span></div>
              <p>{plugin.description}</p>
              <div className="plugin-foot"><span className={plugin.enabled ? 'on' : ''}>{plugin.enabled ? '已启用' : '未启用'}</span><button className="btn sm" onClick={() => onToggle(plugin.id)}>{plugin.enabled ? '停用' : '启用'}</button></div>
            </div>
          ))}
        </div>
      </section>
      <section className="panel">
        <div className="panel-head"><div className="panel-title"><Icon name="settings" size={13} />平台</div></div>
        <div className="setting-line"><span>同步端点</span><code>https://arcvista.internal.corp/api/v1</code></div>
        <div className="setting-line"><span>元数据范围</span><code>项目 / 快照 / 需求 / 插件状态</code></div>
        <div className="setting-line"><span>源码上传</span><code>永不</code></div>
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

export default function App() {
  const [projects, setProjects] = useState(demoProjects);
  const [selected, setSelected] = useState(null);
  const [view, setView] = useState('portfolio');
  const [compareFrom, setCompareFrom] = useState(null);
  const [addOpen, setAddOpen] = useState(false);
  const [plugins, setPlugins] = useState(demoPlugins);
  const [toast, setToast] = useState(null);
  const [snapshots, setSnapshots] = useState([]);
  const [requirements, setRequirements] = useState([]);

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
    loadProjects().catch(() => {});
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (view !== 'project' || !selected) return undefined;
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
  }, [view, selected?.slug]);

  const openProject = (project) => {
    setSelected(project);
    setView('project');
  };

  const goHome = () => {
    setSelected(null);
    setView('portfolio');
  };

  const togglePlugin = (id) => {
    setPlugins((current) => current.map((plugin) => plugin.id === id ? { ...plugin, enabled: !plugin.enabled } : plugin));
    setToast({ title: '插件状态已更新', message: '演示状态，未写入后端。', type: 'ok' });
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

  return (
    <div className="app">
      <Topbar
        view={view}
        selected={selected}
        onHome={goHome}
        onSettings={() => { setView('settings'); setSelected(null); }}
        onAdd={() => setAddOpen(true)}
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
        />
      )}
      {view === 'settings' && <Settings plugins={plugins} onToggle={togglePlugin} onBack={goHome} />}
      {compareFrom && selected && <CompareModal project={selected} snapshots={snapshots} initialVersion={compareFrom} onClose={() => setCompareFrom(null)} />}
      {addOpen && <AddProjectModal onClose={() => setAddOpen(false)} onImported={handleImported} />}
      <Toast toast={toast} />
    </div>
  );
}
