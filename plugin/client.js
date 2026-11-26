window.__ModuleLoader__.load({
  id: 'dsh-arcvista',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useMemo, useState } = React;

    const css = `
      .av-page { height: 100%; overflow-y: auto; padding: 26px 30px 40px; background: var(--dsw-alias-bg-base, #0b0d12); color: var(--dsw-alias-label-primary, #eef1f7); }
      .av-wrap { max-width: 1120px; margin: 0 auto; }
      .av-kicker { color: var(--dsw-alias-label-secondary, #98a2b3); font-size: 10px; letter-spacing: .12em; text-transform: uppercase; }
      .av-heading { display:flex; align-items:flex-start; justify-content:space-between; gap:20px; margin:6px 0 4px; }
      .av-heading h1 { margin:0; font-size:26px; line-height:1.25; font-weight:650; letter-spacing:-.02em; }
      .av-heading p { margin:6px 0 0; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:12px; line-height:1.6; }
      .av-mark { width:34px; height:34px; border-radius:9px; display:grid; place-items:center; background:var(--dsw-alias-brand-primary,#1d4ed8); color:#fff; }
      .av-stats { display:grid; grid-template-columns:repeat(4,1fr); gap:10px; margin:18px 0 16px; }
      .av-stat { border:1px solid var(--dsw-alias-border-l1,#2a303b); border-radius:8px; padding:12px 14px; background:var(--dsw-alias-bg-layer-1,#11141b); }
      .av-stat span { display:block; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; }
      .av-stat b { display:block; margin-top:5px; font-size:23px; font-weight:600; }
      .av-toolbar { display:flex; gap:8px; margin:16px 0 14px; }
      .av-toolbar input { flex:1; min-width:0; height:34px; border:1px solid var(--dsw-alias-border-l1,#2a303b); border-radius:6px; background:var(--dsw-alias-bg-layer-1,#11141b); color:var(--dsw-alias-label-primary,#eef1f7); padding:0 10px; font:inherit; font-size:12px; outline:none; }
      .av-toolbar input:focus { border-color:var(--dsw-alias-brand-primary,#1d4ed8); }
      .av-btn { border:1px solid var(--dsw-alias-border-l1,#2a303b); background:var(--dsw-alias-bg-layer-1,#11141b); color:var(--dsw-alias-label-primary,#eef1f7); border-radius:6px; height:34px; padding:0 13px; font:inherit; font-size:12px; cursor:pointer; white-space:nowrap; }
      .av-btn.primary { background:var(--dsw-alias-brand-primary,#1d4ed8); border-color:var(--dsw-alias-brand-primary,#1d4ed8); color:#fff; }
      .av-btn:disabled { opacity:.55; cursor:default; }
      .av-error { margin:0 0 12px; padding:8px 10px; border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary,#e5484d) 35%,transparent); background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#e5484d) 8%,transparent); color:var(--dsw-alias-state-error-primary,#e5484d); border-radius:6px; font-size:11px; }
      .av-list { border:1px solid var(--dsw-alias-border-l1,#2a303b); border-radius:8px; overflow:hidden; background:var(--dsw-alias-bg-layer-1,#11141b); }
      .av-row { display:grid; grid-template-columns:minmax(180px,1.7fr) 100px 90px 76px; gap:12px; align-items:center; width:100%; padding:12px 14px; border:0; border-bottom:1px solid var(--dsw-alias-border-l1,#2a303b); background:transparent; color:inherit; text-align:left; font:inherit; cursor:pointer; }
      .av-row:last-child { border-bottom:0; }
      .av-row:hover { background:var(--dsw-alias-bg-layer-2,#1a1f29); }
      .av-row.head { cursor:default; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; background:var(--dsw-alias-bg-layer-2,#1a1f29); }
      .av-name b { display:block; font-size:13px; font-weight:600; }
      .av-name small { display:block; margin-top:2px; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .av-meta { color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; }
      .av-tag { display:inline-block; padding:1px 6px; border-radius:4px; border:1px solid var(--dsw-alias-border-l1,#2a303b); font-size:10px; color:var(--dsw-alias-label-secondary,#98a2b3); }
      .av-tag.ok { color:var(--dsw-alias-state-success-primary,#46a758); border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary,#46a758) 35%,transparent); }
      .av-tag.warn { color:var(--dsw-alias-state-warn-primary,#f5a524); border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f5a524) 35%,transparent); }
      .av-tag.risk { color:var(--dsw-alias-state-error-primary,#e5484d); border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary,#e5484d) 35%,transparent); }
      .av-empty { padding:44px 16px; text-align:center; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:12px; }
      .av-detail { margin-top:16px; border:1px solid var(--dsw-alias-border-l1,#2a303b); border-radius:8px; padding:16px; background:var(--dsw-alias-bg-layer-1,#11141b); }
      .av-detail-head { display:flex; justify-content:space-between; gap:12px; align-items:flex-start; }
      .av-detail h2 { margin:0; font-size:18px; }
      .av-detail p { margin:5px 0 0; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:11px; }
      .av-detail-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:10px; margin-top:14px; }
      .av-detail-grid span { display:block; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; }
      .av-detail-grid b { display:block; margin-top:3px; font-size:14px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .av-foot { color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; margin-top:14px; line-height:1.6; }
      .av-loading { padding:38px; text-align:center; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:12px; }
      @media (max-width:720px) { .av-page { padding:18px; } .av-stats { grid-template-columns:repeat(2,1fr); } .av-row { grid-template-columns:1fr 86px; } .av-row > :nth-child(3), .av-row > :nth-child(4) { display:none; } .av-detail-grid { grid-template-columns:repeat(2,1fr); } }
    `;

    function ArcVistaIcon({ size = 18, active = false }) {
      return h('span', { style: { display: 'grid', placeItems: 'center', width: size, height: size, color: active ? 'var(--dsw-alias-brand-primary, #1d4ed8)' : 'inherit' } },
        h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
          h('circle', { cx: 12, cy: 12, r: 8.5 }), h('circle', { cx: 12, cy: 12, r: 3 }), h('path', { d: 'M12 3.5v5M12 15.5v5M3.5 12h5M15.5 12h5' })));
    }

    function statusTag(project) {
      if (project.status === 'risk') return h('span', { className: 'av-tag risk' }, '有风险');
      if (project.status === 'warn') return h('span', { className: 'av-tag warn' }, '需关注');
      if (project.latestVersion) return h('span', { className: 'av-tag ok' }, '已接入');
      return h('span', { className: 'av-tag' }, '待同步');
    }

    function ArcVistaMain() {
      const [projects, setProjects] = useState([]);
      const [loading, setLoading] = useState(false);
      const [error, setError] = useState('');
      const [path, setPath] = useState('');
      const [busy, setBusy] = useState('');
      const [selected, setSelected] = useState(null);
      const [detail, setDetail] = useState(null);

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
      useEffect(() => { load(); }, []);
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

      const projectList = loading
        ? h('div', { className: 'av-loading' }, '读取项目…')
        : projects.length
          ? h('div', { className: 'av-list' },
            h('div', { className: 'av-row head' }, h('span', null, '项目'), h('span', null, '状态'), h('span', null, '快照'), h('span', null, '操作')),
            projects.map((project) => h('button', {
              type: 'button', className: 'av-row', key: project.id, onClick: () => setSelected(project),
            },
            h('span', { className: 'av-name' }, h('b', null, project.name), h('small', null, project.path)),
            h('span', null, statusTag(project)),
            h('span', { className: 'av-meta' }, project.latestVersion || '—'),
            h('span', { className: 'av-meta' }, '查看'))))
          : h('div', { className: 'av-empty' }, '还没有项目。填一个本地目录开始。');

      const detailBlock = detail
        ? h('div', { className: 'av-detail' },
          h('div', { className: 'av-detail-head' },
            h('div', null, h('h2', null, detail.name), h('p', null, detail.kind || '未识别类型')),
            h('button', { className: 'av-btn', type: 'button', onClick: load }, '刷新')),
          h('div', { className: 'av-detail-grid' },
            h('div', null, h('span', null, '健康度'), h('b', null, detail.health ?? '—')),
            h('div', null, h('span', null, '最新快照'), h('b', null, detail.latestVersion || '—')),
            h('div', null, h('span', null, '项目路径'), h('b', { title: detail.path }, detail.path)),
            h('div', null, h('span', null, '状态'), h('b', null, statusTag(detail)))))
        : null;

      return h('div', { className: 'av-page' },
        h('div', { className: 'av-wrap' },
          h('div', { className: 'av-kicker' }, 'LOCAL PROJECTS · 系统接入'),
          h('div', { className: 'av-heading' },
            h('div', null, h('h1', null, '本地系统，集中查看。'), h('p', null, '项目与源码留在本机；ArcVista 只读取目录，分析结果写入 .arcvista 快照。')),
            h('span', { className: 'av-mark' }, h(ArcVistaIcon, { size: 18 }))),
          h('div', { className: 'av-stats' },
            h('div', { className: 'av-stat' }, h('span', null, '已接入'), h('b', null, stats.total)),
            h('div', { className: 'av-stat' }, h('span', null, '已同步'), h('b', null, stats.synced)),
            h('div', { className: 'av-stat' }, h('span', null, '快照'), h('b', null, stats.snapshots)),
            h('div', { className: 'av-stat' }, h('span', null, '风险系统'), h('b', null, stats.risks))),
          h('div', { className: 'av-toolbar' },
            h('input', { value: path, onChange: (event) => setPath(event.target.value), placeholder: '/Users/you/projects/your-system', 'aria-label': '本地项目路径' }),
            h('button', { className: 'av-btn primary', type: 'button', disabled: !path.trim() || Boolean(busy), onClick: importProject }, busy === 'import' ? '导入中…' : busy === 'analyze' ? '分析中…' : '导入并分析')),
          error && h('div', { className: 'av-error' }, error),
          projectList,
          detailBlock,
          h('div', { className: 'av-foot' }, '源码留在本机 · 分析结果只写入 .arcvista 快照 · 由 DSH 插件面板打开')));
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const style = document.createElement('style');
        style.textContent = css;
        document.head.appendChild(style);
        ctx.effect(() => () => style.remove());
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: 'arcvista', order: 20, label: 'ArcVista' }, ArcVistaIcon));
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'arcvista' }, ArcVistaMain));
      },
    };
  },
});
