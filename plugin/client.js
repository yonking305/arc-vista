window.__ModuleLoader__.load({
  id: 'dsh-arcvista',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useMemo, useState } = React;

    function createStore() {
      let open = false;
      const listeners = new Set();
      return {
        get: () => open,
        toggle: () => { open = !open; listeners.forEach((listener) => listener(open)); },
        close: () => { open = false; listeners.forEach((listener) => listener(open)); },
        subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
      };
    }

    const store = createStore();
    const css = `
      .av-overlay { position: fixed; inset: 0; z-index: 40; pointer-events: auto; display: flex; justify-content: flex-end; background: color-mix(in srgb, var(--dsw-alias-bg-base, #0b0d12) 35%, transparent); backdrop-filter: blur(2px); }
      .av-panel { width: min(780px, 100vw); height: 100%; display: flex; flex-direction: column; background: var(--dsw-alias-bg-layer-1, #11141b); color: var(--dsw-alias-label-primary, #eef1f7); border-left: 1px solid var(--dsw-alias-border-l1, #2a303b); box-shadow: -18px 0 60px rgba(0,0,0,.22); animation: av-in .18s ease-out; }
      @keyframes av-in { from { transform: translateX(18px); opacity: .65; } to { transform: none; opacity: 1; } }
      .av-head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; padding:20px 22px 14px; border-bottom:1px solid var(--dsw-alias-border-l1,#2a303b); }
      .av-brand { display:flex; align-items:center; gap:10px; }
      .av-mark { width:30px; height:30px; border-radius:8px; display:grid; place-items:center; background:var(--dsw-alias-brand-primary,#1d4ed8); color:#fff; }
      .av-brand b { display:block; font-size:15px; line-height:1.2; }
      .av-brand small { display:block; margin-top:2px; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:11px; }
      .av-close { border:0; background:transparent; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:21px; line-height:1; cursor:pointer; padding:2px 5px; border-radius:5px; }
      .av-close:hover { background:var(--dsw-alias-bg-layer-2,#1a1f29); color:var(--dsw-alias-label-primary,#eef1f7); }
      .av-body { padding:18px 22px 22px; overflow-y:auto; flex:1; }
      .av-kicker { color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; letter-spacing:.12em; text-transform:uppercase; }
      .av-title { margin:4px 0 4px; font-size:23px; line-height:1.25; }
      .av-copy { margin:0 0 16px; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:12px; line-height:1.6; }
      .av-stats { display:grid; grid-template-columns:repeat(4,1fr); gap:8px; margin:14px 0 16px; }
      .av-stat { border:1px solid var(--dsw-alias-border-l1,#2a303b); border-radius:7px; padding:10px 11px; background:var(--dsw-alias-bg-layer-2,#1a1f29); }
      .av-stat span { display:block; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; }
      .av-stat b { display:block; margin-top:4px; font-size:19px; font-weight:600; }
      .av-import { display:flex; gap:7px; margin-bottom:16px; }
      .av-import input { flex:1; min-width:0; height:32px; border:1px solid var(--dsw-alias-border-l1,#2a303b); border-radius:6px; background:var(--dsw-alias-bg-base,#0b0d12); color:var(--dsw-alias-label-primary,#eef1f7); padding:0 9px; font:inherit; font-size:12px; outline:none; }
      .av-import input:focus { border-color:var(--dsw-alias-brand-primary,#1d4ed8); }
      .av-import button, .av-btn { border:1px solid var(--dsw-alias-border-l1,#2a303b); background:var(--dsw-alias-bg-layer-2,#1a1f29); color:var(--dsw-alias-label-primary,#eef1f7); border-radius:6px; padding:0 11px; height:32px; font:inherit; font-size:12px; cursor:pointer; }
      .av-btn.primary, .av-import button { background:var(--dsw-alias-brand-primary,#1d4ed8); border-color:var(--dsw-alias-brand-primary,#1d4ed8); color:#fff; }
      .av-btn:disabled, .av-import button:disabled { opacity:.55; cursor:default; }
      .av-error { margin:0 0 12px; padding:8px 10px; border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary,#e5484d) 35%,transparent); background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#e5484d) 8%,transparent); color:var(--dsw-alias-state-error-primary,#e5484d); border-radius:6px; font-size:11px; }
      .av-list { border:1px solid var(--dsw-alias-border-l1,#2a303b); border-radius:7px; overflow:hidden; }
      .av-row { display:grid; grid-template-columns:minmax(150px,1.5fr) 95px 80px 74px; gap:8px; align-items:center; width:100%; padding:10px 12px; border:0; border-bottom:1px solid var(--dsw-alias-border-l1,#2a303b); background:transparent; color:inherit; text-align:left; font:inherit; cursor:pointer; }
      .av-row:last-child { border-bottom:0; }
      .av-row:hover { background:var(--dsw-alias-bg-layer-2,#1a1f29); }
      .av-row.head { cursor:default; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; background:var(--dsw-alias-bg-layer-2,#1a1f29); }
      .av-name b { display:block; font-size:12px; font-weight:600; }
      .av-name small { display:block; margin-top:2px; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .av-meta { color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; }
      .av-tag { display:inline-block; padding:1px 6px; border-radius:4px; border:1px solid var(--dsw-alias-border-l1,#2a303b); font-size:10px; color:var(--dsw-alias-label-secondary,#98a2b3); }
      .av-tag.ok { color:var(--dsw-alias-state-success-primary,#46a758); border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary,#46a758) 35%,transparent); }
      .av-tag.warn { color:var(--dsw-alias-state-warn-primary,#f5a524); border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f5a524) 35%,transparent); }
      .av-tag.risk { color:var(--dsw-alias-state-error-primary,#e5484d); border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary,#e5484d) 35%,transparent); }
      .av-empty { padding:30px 10px; text-align:center; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:12px; }
      .av-detail { margin-top:14px; border:1px solid var(--dsw-alias-border-l1,#2a303b); border-radius:7px; padding:13px; background:var(--dsw-alias-bg-layer-2,#1a1f29); }
      .av-detail-head { display:flex; justify-content:space-between; gap:10px; align-items:flex-start; }
      .av-detail h3 { margin:0; font-size:15px; }
      .av-detail p { margin:5px 0 0; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:11px; }
      .av-detail-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:8px; margin-top:12px; }
      .av-detail-grid span { display:block; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; }
      .av-detail-grid b { display:block; margin-top:3px; font-size:14px; }
      .av-foot { color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; margin-top:14px; line-height:1.6; }
      .av-loading { padding:30px; text-align:center; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:12px; }
      @media (max-width:640px) { .av-stats { grid-template-columns:repeat(2,1fr); } .av-row { grid-template-columns:1fr 80px; } .av-row > :nth-child(3), .av-row > :nth-child(4) { display:none; } .av-detail-grid { grid-template-columns:repeat(2,1fr); } }
    `;

    function ArcVistaAction({ wide }) {
      const mark = h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('circle', { cx: 12, cy: 12, r: 8.5 }), h('circle', { cx: 12, cy: 12, r: 3 }), h('path', { d: 'M12 3.5v5M12 15.5v5M3.5 12h5M15.5 12h5' }));
      return h('button', {
        type: 'button', title: '打开 ArcVista 插件', 'aria-label': '打开 ArcVista 插件',
        onClick: () => store.toggle(),
        style: { display: 'flex', alignItems: 'center', justifyContent: wide ? 'flex-start' : 'center', gap: 8, width: wide ? 'auto' : 32, minWidth: 32, flexShrink: 0, height: 32, padding: wide ? '0 8px' : 0, border: 0, borderRadius: 6, background: 'transparent', color: 'inherit', font: 'inherit', fontSize: 12, cursor: 'pointer', opacity: .8 },
      }, mark, wide ? h('span', null, 'ArcVista') : null);
    }

    function statusTag(project) {
      if (project.status === 'risk') return h('span', { className: 'av-tag risk' }, '有风险');
      if (project.status === 'warn') return h('span', { className: 'av-tag warn' }, '需关注');
      if (project.latestVersion) return h('span', { className: 'av-tag ok' }, '已接入');
      return h('span', { className: 'av-tag' }, '待同步');
    }

    function ArcVistaPanel() {
      const [open, setOpen] = useState(store.get());
      const [projects, setProjects] = useState([]);
      const [loading, setLoading] = useState(false);
      const [error, setError] = useState('');
      const [path, setPath] = useState('');
      const [busy, setBusy] = useState('');
      const [selected, setSelected] = useState(null);
      const [detail, setDetail] = useState(null);

      useEffect(() => store.subscribe(setOpen), []);
      const load = async () => {
        setLoading(true); setError('');
        try {
          const response = await fetch('/arcvista/api/projects');
          const data = await response.json();
          if (!response.ok) throw new Error(data.message || data.error || '读取项目失败');
          setProjects(data.items || []);
        } catch (failure) { setError(String(failure.message || failure)); }
        finally { setLoading(false); }
      };
      useEffect(() => { if (open) load(); }, [open]);
      useEffect(() => {
        if (!selected) { setDetail(null); return; }
        let alive = true;
        fetch(`/arcvista/api/projects/${encodeURIComponent(selected.id)}`)
          .then((response) => response.ok ? response.json() : Promise.reject(new Error('读取项目详情失败')))
          .then((data) => { if (alive) setDetail(data); })
          .catch(() => { if (alive) setDetail(null); });
        return () => { alive = false; };
      }, [selected]);

      const importProject = async () => {
        if (!path.trim()) return;
        setBusy('import'); setError('');
        try {
          const response = await fetch('/arcvista/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: path.trim() }) });
          const data = await response.json();
          if (!response.ok) throw new Error(data.message || data.error || '导入失败');
          setBusy('analyze');
          const analyzed = await fetch(`/arcvista/api/projects/${encodeURIComponent(data.project.id)}/analyze`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ useModel: false }) });
          const result = await analyzed.json();
          if (!analyzed.ok) throw new Error(result.message || result.error || '分析失败');
          setPath('');
          await load();
          setSelected(data.project);
        } catch (failure) { setError(String(failure.message || failure)); }
        finally { setBusy(''); }
      };

      const stats = useMemo(() => ({
        total: projects.length,
        synced: projects.filter((project) => project.latestVersion).length,
        snapshots: projects.reduce((sum, project) => sum + (project.snapshotCount || 0), 0),
        risks: projects.filter((project) => project.status === 'risk').length,
      }), [projects]);

      if (!open) return null;
      return h('div', {
        className: 'av-overlay',
        onMouseDown: (event) => { if (event.target === event.currentTarget) store.close(); },
      }, h('section', { className: 'av-panel', role: 'dialog', 'aria-label': 'ArcVista 插件' },
        h('div', { className: 'av-head' },
          h('div', { className: 'av-brand' },
            h('span', { className: 'av-mark' }, h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' }, h('circle', { cx: 12, cy: 12, r: 8.5 }), h('circle', { cx: 12, cy: 12, r: 3 }), h('path', { d: 'M12 3.5v5M12 15.5v5M3.5 12h5M15.5 12h5' }))),
            h('div', null, h('b', null, 'ArcVista'), h('small', null, 'DSH 插件 · 本地项目'))),
          h('button', { className: 'av-close', type: 'button', 'aria-label': '关闭', onClick: () => store.close() }, '×')),
        h('div', { className: 'av-body' },
          h('div', { className: 'av-kicker' }, 'LOCAL PROJECTS · 系统接入'),
          h('h1', { className: 'av-title' }, '本地系统，集中查看。'),
          h('p', { className: 'av-copy' }, '项目与源码留在本机；插件只读取目录，分析结果写入 .arcvista 快照。'),
          h('div', { className: 'av-stats' },
            h('div', { className: 'av-stat' }, h('span', null, '已接入'), h('b', null, stats.total)),
            h('div', { className: 'av-stat' }, h('span', null, '已同步'), h('b', null, stats.synced)),
            h('div', { className: 'av-stat' }, h('span', null, '快照'), h('b', null, stats.snapshots)),
            h('div', { className: 'av-stat' }, h('span', null, '风险系统'), h('b', null, stats.risks))),
          error && h('div', { className: 'av-error' }, error),
          h('div', { className: 'av-import' },
            h('input', { value: path, onChange: (event) => setPath(event.target.value), placeholder: '/Users/you/projects/your-system', 'aria-label': '本地项目路径' }),
            h('button', { type: 'button', disabled: !path.trim() || Boolean(busy), onClick: importProject }, busy === 'import' ? '导入中…' : busy === 'analyze' ? '分析中…' : '导入并分析')),
          loading ? h('div', { className: 'av-loading' }, '读取项目…') : projects.length ? h('div', { className: 'av-list' },
            h('div', { className: 'av-row head' }, h('span', null, '项目'), h('span', null, '状态'), h('span', null, '快照'), h('span', null, '操作')),
            projects.map((project) => h('button', { type: 'button', className: 'av-row', key: project.id, onClick: () => setSelected(project) },
              h('span', { className: 'av-name' }, h('b', null, project.name), h('small', null, project.path)),
              h('span', null, statusTag(project)),
              h('span', { className: 'av-meta' }, project.latestVersion || '—'),
              h('span', { className: 'av-meta' }, '查看'))))
            : h('div', { className: 'av-empty' }, '还没有项目。填一个本地目录开始。'),
          detail && h('div', { className: 'av-detail' },
            h('div', { className: 'av-detail-head' }, h('div', null, h('h3', null, detail.name), h('p', null, detail.kind || '未识别类型')), h('button', { className: 'av-btn', type: 'button', onClick: () => load() }, '刷新')),
            h('div', { className: 'av-detail-grid' },
              h('div', null, h('span', null, '健康度'), h('b', null, detail.health ?? '—')),
              h('div', null, h('span', null, '快照'), h('b', null, detail.latestVersion || '—')),
              h('div', { 'aria-hidden': true }),
              h('div', null, h('span', null, '路径'), h('b', { style: { fontSize: 10, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, detail.path)))),
          h('div', { className: 'av-foot' }, '源码留在本机 · 分析结果只写入 .arcvista 快照 · 通过 DSH 插件打开')),
      ));
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const style = document.createElement('style');
        style.textContent = css;
        document.head.appendChild(style);
        ctx.effect(() => () => style.remove());
        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({ name: 'sidebar.footer.action', id: 'arcvista', order: 20, label: 'ArcVista' }, ArcVistaAction));
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'arcvista-panel', order: 20 }, ArcVistaPanel));
      },
    };
  },
});
