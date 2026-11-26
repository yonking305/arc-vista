window.__ModuleLoader__.load({
  id: 'dsh-arcvista',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useMemo, useState } = React;

    const css = `
      .av-page { height:100%; overflow-y:auto; padding:26px 30px 42px; background:var(--dsw-alias-bg-base,#0b0d12); color:var(--dsw-alias-label-primary,#eef1f7); }
      .av-wrap { max-width:1160px; margin:0 auto; }
      .av-kicker { color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; letter-spacing:.12em; text-transform:uppercase; }
      .av-heading { display:flex; align-items:flex-start; justify-content:space-between; gap:20px; margin:6px 0 4px; }
      .av-heading h1 { margin:0; font-size:26px; line-height:1.25; font-weight:650; letter-spacing:-.02em; }
      .av-heading p { margin:6px 0 0; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:12px; line-height:1.6; max-width:720px; }
      .av-mark { width:34px; height:34px; border-radius:9px; display:grid; place-items:center; background:var(--dsw-alias-brand-primary,#1d4ed8); color:#fff; flex:0 0 auto; }
      .av-stats { display:grid; grid-template-columns:repeat(4,1fr); gap:10px; margin:18px 0 16px; }
      .av-stat { border:1px solid var(--dsw-alias-border-l1,#2a303b); border-radius:8px; padding:12px 14px; background:var(--dsw-alias-bg-layer-1,#11141b); }
      .av-stat span { display:block; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; }
      .av-stat b { display:block; margin-top:5px; font-size:22px; font-weight:600; }
      .av-toolbar { display:flex; gap:8px; margin:16px 0 14px; flex-wrap:wrap; }
      .av-toolbar input { flex:1; min-width:220px; height:34px; border:1px solid var(--dsw-alias-border-l1,#2a303b); border-radius:6px; background:var(--dsw-alias-bg-layer-1,#11141b); color:var(--dsw-alias-label-primary,#eef1f7); padding:0 10px; font:inherit; font-size:12px; outline:none; }
      .av-toolbar input:focus { border-color:var(--dsw-alias-brand-primary,#1d4ed8); }
      .av-btn { border:1px solid var(--dsw-alias-border-l1,#2a303b); background:var(--dsw-alias-bg-layer-1,#11141b); color:var(--dsw-alias-label-primary,#eef1f7); border-radius:6px; height:34px; padding:0 13px; font:inherit; font-size:12px; cursor:pointer; white-space:nowrap; }
      .av-btn.primary { background:var(--dsw-alias-brand-primary,#1d4ed8); border-color:var(--dsw-alias-brand-primary,#1d4ed8); color:#fff; }
      .av-btn.sm { height:28px; padding:0 9px; font-size:11px; }
      .av-btn:disabled { opacity:.55; cursor:default; }
      .av-actions { display:flex; gap:6px; align-items:center; justify-content:flex-end; }
      .av-error { margin:0 0 12px; padding:8px 10px; border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary,#e5484d) 35%,transparent); background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#e5484d) 8%,transparent); color:var(--dsw-alias-state-error-primary,#e5484d); border-radius:6px; font-size:11px; }
      .av-list { border:1px solid var(--dsw-alias-border-l1,#2a303b); border-radius:8px; overflow:hidden; background:var(--dsw-alias-bg-layer-1,#11141b); }
      .av-row { display:grid; grid-template-columns:minmax(220px,1.7fr) 96px 90px minmax(130px,auto); gap:12px; align-items:center; width:100%; padding:12px 14px; border:0; border-bottom:1px solid var(--dsw-alias-border-l1,#2a303b); background:transparent; color:inherit; text-align:left; font:inherit; }
      .av-row:last-child { border-bottom:0; }
      .av-row:hover { background:var(--dsw-alias-bg-layer-2,#1a1f29); }
      .av-row.head { color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; background:var(--dsw-alias-bg-layer-2,#1a1f29); }
      .av-name b { display:block; font-size:13px; font-weight:600; }
      .av-name small { display:block; margin-top:2px; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .av-meta { color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; }
      .av-tag { display:inline-block; padding:1px 6px; border-radius:4px; border:1px solid var(--dsw-alias-border-l1,#2a303b); font-size:10px; color:var(--dsw-alias-label-secondary,#98a2b3); }
      .av-tag.ok { color:var(--dsw-alias-state-success-primary,#46a758); border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary,#46a758) 35%,transparent); }
      .av-tag.warn { color:var(--dsw-alias-state-warn-primary,#f5a524); border-color:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#f5a524) 35%,transparent); }
      .av-tag.risk { color:var(--dsw-alias-state-error-primary,#e5484d); border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary,#e5484d) 35%,transparent); }
      .av-empty { padding:42px 16px; text-align:center; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:12px; }
      .av-back { border:0; background:transparent; color:var(--dsw-alias-label-secondary,#98a2b3); font:inherit; font-size:11px; cursor:pointer; padding:0; margin:0 0 14px; }
      .av-back:hover { color:var(--dsw-alias-label-primary,#eef1f7); }
      .av-project-head { display:flex; justify-content:space-between; align-items:flex-start; gap:18px; border:1px solid var(--dsw-alias-border-l1,#2a303b); border-radius:8px; padding:16px; background:var(--dsw-alias-bg-layer-1,#11141b); }
      .av-project-head h1 { margin:3px 0 4px; font-size:23px; line-height:1.25; }
      .av-project-head p { margin:0; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:11px; }
      .av-chips { display:flex; flex-wrap:wrap; gap:5px; margin-top:9px; }
      .av-chip { border:1px solid var(--dsw-alias-border-l1,#2a303b); border-radius:4px; padding:1px 6px; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; }
      .av-select { height:30px; border:1px solid var(--dsw-alias-border-l1,#2a303b); border-radius:6px; background:var(--dsw-alias-bg-layer-2,#1a1f29); color:var(--dsw-alias-label-primary,#eef1f7); padding:0 7px; font:inherit; font-size:11px; }
      .av-tabs { display:flex; gap:2px; flex-wrap:wrap; margin:16px 0 12px; border-bottom:1px solid var(--dsw-alias-border-l1,#2a303b); }
      .av-tab { border:0; border-bottom:2px solid transparent; background:transparent; color:var(--dsw-alias-label-secondary,#98a2b3); font:inherit; font-size:12px; padding:8px 11px; cursor:pointer; }
      .av-tab:hover { color:var(--dsw-alias-label-primary,#eef1f7); }
      .av-tab.on { color:var(--dsw-alias-label-primary,#eef1f7); border-bottom-color:var(--dsw-alias-brand-primary,#1d4ed8); }
      .av-section { border:1px solid var(--dsw-alias-border-l1,#2a303b); border-radius:8px; background:var(--dsw-alias-bg-layer-1,#11141b); overflow:hidden; }
      .av-section-head { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:10px 13px; border-bottom:1px solid var(--dsw-alias-border-l1,#2a303b); font-size:12px; font-weight:600; }
      .av-section-head span { color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; font-weight:400; }
      .av-table { display:flex; flex-direction:column; }
      .av-tr { display:grid; gap:10px; align-items:center; padding:9px 13px; border-bottom:1px solid var(--dsw-alias-border-l1,#2a303b); font-size:11px; color:var(--dsw-alias-label-secondary,#98a2b3); }
      .av-tr:last-child { border-bottom:0; }
      .av-tr.head { padding-top:7px; padding-bottom:7px; background:var(--dsw-alias-bg-layer-2,#1a1f29); color:var(--dsw-alias-label-secondary,#98a2b3); font-size:9px; text-transform:uppercase; letter-spacing:.06em; }
      .av-tr b { color:var(--dsw-alias-label-primary,#eef1f7); font-weight:500; }
      .av-risk { display:flex; gap:7px; align-items:flex-start; padding:8px 13px; border-bottom:1px solid var(--dsw-alias-border-l1,#2a303b); font-size:11px; }
      .av-risk:last-child { border-bottom:0; }
      .av-risk strong { display:block; color:var(--dsw-alias-label-primary,#eef1f7); font-weight:500; }
      .av-risk span { display:block; margin-top:2px; color:var(--dsw-alias-label-secondary,#98a2b3); }
      .av-progress { height:4px; border-radius:4px; background:var(--dsw-alias-bg-layer-2,#1a1f29); overflow:hidden; }
      .av-progress i { display:block; height:100%; background:var(--dsw-alias-brand-primary,#1d4ed8); }
      .av-method { font-size:9px; font-weight:600; color:var(--dsw-alias-state-success-primary,#46a758); }
      .av-method.POST { color:var(--dsw-alias-state-warn-primary,#f5a524); }
      .av-method.DELETE { color:var(--dsw-alias-state-error-primary,#e5484d); }
      .av-kv { display:grid; grid-template-columns:repeat(3,1fr); gap:1px; background:var(--dsw-alias-border-l1,#2a303b); border-bottom:1px solid var(--dsw-alias-border-l1,#2a303b); }
      .av-kv > div { background:var(--dsw-alias-bg-layer-1,#11141b); padding:10px 13px; }
      .av-kv span { display:block; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:9px; }
      .av-kv b { display:block; margin-top:4px; font-size:16px; font-weight:600; }
      .av-collapse { border-bottom:1px solid var(--dsw-alias-border-l1,#2a303b); }
      .av-collapse:last-child { border-bottom:0; }
      .av-collapse summary { cursor:pointer; padding:9px 13px; display:flex; justify-content:space-between; gap:10px; color:var(--dsw-alias-label-primary,#eef1f7); font-size:11px; }
      .av-collapse summary em { color:var(--dsw-alias-label-secondary,#98a2b3); font-style:normal; }
      .av-collapse-body { padding:0 13px 10px; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10.5px; line-height:1.6; }
      .av-sync-note { margin:10px 0 0; padding:7px 10px; border-radius:6px; border:1px solid color-mix(in srgb,var(--dsw-alias-state-success-primary,#46a758) 30%,transparent); background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#46a758) 7%,transparent); color:var(--dsw-alias-state-success-primary,#46a758); font-size:11px; }
      .av-foot { color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; margin-top:14px; line-height:1.6; }
      .av-settings { display:flex; flex-wrap:wrap; gap:12px; align-items:center; margin:0 0 14px; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; }
      .av-settings label { display:flex; align-items:center; gap:5px; }
      .av-settings input[type=text] { height:26px; border:1px solid var(--dsw-alias-border-l1,#2a303b); border-radius:5px; background:var(--dsw-alias-bg-layer-1,#11141b); color:var(--dsw-alias-label-primary,#eef1f7); padding:0 7px; font:inherit; font-size:10px; }
      .av-impact, .av-compare { margin-top:12px; border:1px solid var(--dsw-alias-border-l1,#2a303b); border-radius:8px; background:var(--dsw-alias-bg-layer-1,#11141b); overflow:hidden; }
      .av-impact-head, .av-compare-head { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:8px 12px; border-bottom:1px solid var(--dsw-alias-border-l1,#2a303b); font-size:11px; }
      .av-impact-body { display:grid; grid-template-columns:repeat(4,1fr); gap:1px; background:var(--dsw-alias-border-l1,#2a303b); }
      .av-impact-body > div { background:var(--dsw-alias-bg-layer-1,#11141b); padding:9px 12px; }
      .av-impact-body span { display:block; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:9px; }
      .av-impact-body strong { display:block; margin-top:3px; font-size:10px; color:var(--dsw-alias-label-primary,#eef1f7); font-weight:500; }
      .av-compare-selects { display:flex; gap:8px; align-items:center; padding:9px 12px; }
      .av-compare-selects span { color:var(--dsw-alias-label-secondary,#98a2b3); }
      .av-compare-body { padding:0 12px 12px; }
      .av-compare-kpis { display:grid; grid-template-columns:repeat(5,1fr); gap:1px; background:var(--dsw-alias-border-l1,#2a303b); margin-bottom:10px; }
      .av-compare-kpis > div { background:var(--dsw-alias-bg-layer-1,#11141b); padding:7px 9px; }
      .av-compare-kpis span { display:block; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:9px; }
      .av-compare-kpis b { display:block; margin-top:2px; font-size:10px; }
      .av-compare-kpis em { font-size:9px; font-style:normal; color:var(--dsw-alias-state-success-primary,#46a758); }
      .av-compare-cols { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
      .av-compare-cols > div > b { display:block; margin-bottom:5px; font-size:10px; }
      .av-change { font-size:9px; padding:2px 0; color:var(--dsw-alias-label-secondary,#98a2b3); }
      .av-change.add { color:var(--dsw-alias-state-success-primary,#46a758); }
      .av-change.del { color:var(--dsw-alias-state-error-primary,#e5484d); }
      @media (max-width:760px) { .av-impact-body, .av-compare-kpis { grid-template-columns:repeat(2,1fr); } .av-compare-cols { grid-template-columns:1fr; } }
      .av-loading { padding:38px; text-align:center; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:12px; }
      @media (max-width:760px) { .av-page { padding:18px; } .av-stats { grid-template-columns:repeat(2,1fr); } .av-row { grid-template-columns:1fr 80px; } .av-row > :nth-child(3), .av-row > :nth-child(4) { display:none; } .av-project-head { flex-direction:column; } .av-kv { grid-template-columns:repeat(2,1fr); } }
    `;

    function ArcVistaIcon({ size = 18, active = false }) {
      return h('span', { style: { display: 'grid', placeItems: 'center', width: size, height: size, color: active ? 'var(--dsw-alias-brand-primary,#1d4ed8)' : 'inherit' } },
        h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
          h('circle', { cx: 12, cy: 12, r: 8.5 }), h('circle', { cx: 12, cy: 12, r: 3 }), h('path', { d: 'M12 3.5v5M12 15.5v5M3.5 12h5M15.5 12h5' })));
    }

    function statusTag(project) {
      if (project.status === 'risk') return h('span', { className: 'av-tag risk' }, '有风险');
      if (project.status === 'warn') return h('span', { className: 'av-tag warn' }, '需关注');
      if (project.latestVersion) return h('span', { className: 'av-tag ok' }, '已接入');
      return h('span', { className: 'av-tag' }, '待同步');
    }

    function Table({ columns, rows, empty = '暂无数据' }) {
      const grid = columns.map((column) => column.width || '1fr').join(' ');
      return h('div', { className: 'av-table' },
        h('div', { className: 'av-tr head', style: { gridTemplateColumns: grid } }, columns.map((column) => h('span', { key: column.key }, column.label))),
        rows.length ? rows.map((row, index) => h('div', { className: 'av-tr', key: row.id || row.key || index, style: { gridTemplateColumns: grid } }, columns.map((column) => h('span', { key: column.key }, column.render ? column.render(row) : row[column.key] ?? '—')))) : h('div', { className: 'av-empty' }, empty));
    }

    function ProjectDetailView({ project, onBack, onChanged, options, platformUrl }) {
      const [detail, setDetail] = useState(null);
      const [version, setVersion] = useState(null);
      const [snapshot, setSnapshot] = useState(null);
      const [tab, setTab] = useState('overview');
      const [loading, setLoading] = useState(true);
      const [busy, setBusy] = useState(false);
      const [syncing, setSyncing] = useState(false);
      const [syncMessage, setSyncMessage] = useState('');
      const [graphBusy, setGraphBusy] = useState(false);
      const [compareOpen, setCompareOpen] = useState(false);
      const [compareData, setCompareData] = useState(null);
      const [compareFrom, setCompareFrom] = useState('');
      const [compareTo, setCompareTo] = useState('');
      const [impact, setImpact] = useState(null);
      const [impactBusy, setImpactBusy] = useState('');
      const [error, setError] = useState('');

      const loadDetail = async (preferLatest = false) => {
        setLoading(true); setError('');
        try {
          const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}`);
          const data = await response.json();
          if (!response.ok) throw new Error(data.message || data.error || '读取项目失败');
          setDetail(data);
          const list = data.snapshots || [];
          setVersion((current) => preferLatest ? (list[0]?.version || null) : (list.some((item) => item.version === current) ? current : (list[0]?.version || null)));
        } catch (failure) { setError(String(failure.message || failure)); }
        finally { setLoading(false); }
      };
      useEffect(() => { loadDetail(); }, [project.id]);
      useEffect(() => {
        if (!version) { setSnapshot(null); return undefined; }
        let alive = true;
        fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/snapshots/${encodeURIComponent(version)}`)
          .then((response) => response.ok ? response.json() : Promise.reject(new Error('读取快照失败')))
          .then((data) => { if (alive) setSnapshot(data); })
          .catch(() => { if (alive) setSnapshot(null); });
        return () => { alive = false; };
      }, [project.id, version]);

      const analyze = async () => {
        setBusy(true); setError('');
        try {
          const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/analyze`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ useModel: Boolean(options?.useModel), commit: Boolean(options?.commit) }) });
          const data = await response.json();
          if (!response.ok) throw new Error(data.message || data.error || '分析失败');
          await loadDetail(true);
          onChanged?.();
          setTab('overview');
        } catch (failure) { setError(String(failure.message || failure)); }
        finally { setBusy(false); }
      };

      const syncPlatform = async () => {
        if (!version) return;
        setSyncing(true); setSyncMessage('');
        try {
          const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/sync`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ platformUrl, version }),
          });
          const data = await response.json();
          if (!response.ok) throw new Error(data.message || data.error || '同步失败');
          setSyncMessage(`已同步 ${version} 到平台`);
          onChanged?.();
        } catch (failure) { setSyncMessage(String(failure.message || failure)); }
        finally { setSyncing(false); }
      };

      const buildCodeGraph = async () => {
        setGraphBusy(true); setSyncMessage('');
        try {
          const indexed = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/codegraph`, { method: 'POST' });
          const indexResult = await indexed.json();
          if (!indexed.ok) throw new Error(indexResult.message || indexResult.error || '代码图谱构建失败');
          const analyzed = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/analyze`, {
            method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ useModel: Boolean(options?.useModel), commit: false }),
          });
          const result = await analyzed.json();
          if (!analyzed.ok) throw new Error(result.message || result.error || '代码图谱分析失败');
          await loadDetail(true);
          setSyncMessage('代码图谱已更新');
          onChanged?.();
        } catch (failure) { setSyncMessage(String(failure.message || failure)); }
        finally { setGraphBusy(false); }
      };

      const openCompare = async () => {
        const current = version || snapshots[0]?.version;
        const previous = snapshots.find((item) => item.version !== current)?.version;
        if (!current || !previous) return;
        setCompareOpen(true); setCompareFrom(previous); setCompareTo(current); setCompareData(null);
        try {
          const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/diff?from=${encodeURIComponent(previous)}&to=${encodeURIComponent(current)}`);
          if (!response.ok) throw new Error('对比失败');
          setCompareData(await response.json());
        } catch { setCompareData(null); }
      };

      const loadCompare = async (nextFrom, nextTo) => {
        setCompareFrom(nextFrom); setCompareTo(nextTo);
        try {
          const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/diff?from=${encodeURIComponent(nextFrom)}&to=${encodeURIComponent(nextTo)}`);
          if (!response.ok) throw new Error('对比失败');
          setCompareData(await response.json());
        } catch { setCompareData(null); }
      };

      const openImpact = async (endpoint) => {
        setImpactBusy(`${endpoint.method} ${endpoint.path}`); setImpact(null);
        try {
          const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/impact?path=${encodeURIComponent(endpoint.path)}&method=${encodeURIComponent(endpoint.method)}`);
          const data = await response.json();
          if (!response.ok) throw new Error(data.message || data.error || '影响面查询失败');
          setImpact(data);
        } catch (failure) { setImpact({ available: false, message: String(failure.message || failure) }); }
        finally { setImpactBusy(''); }
      };

      const payload = snapshot?.payload || null;
      const snapshots = detail?.snapshots || [];
      const requirements = payload?.requirements || [];
      const modules = payload?.modules || [];
      const endpoints = payload?.endpoints || [];
      const risks = payload?.risks || [];
      const comet = payload?.comet;
      const ddd = payload?.ddd;
      const map = payload?.map;
      const tabs = [['overview', '概览'], ['modules', '系统画像'], ['endpoints', '接口清单'], ['conventions', '规范'], ['wiki', '业务 Wiki'], ['workflow', '工作流']];

      const overview = h('div', { className: 'av-section' },
        h('div', { className: 'av-kv' },
          h('div', null, h('span', null, '健康度'), h('b', null, snapshot?.health ?? '—')),
          h('div', null, h('span', null, '接口'), h('b', null, endpoints.length || '—')),
          h('div', null, h('span', null, '模块'), h('b', null, modules.length || '—')),
          h('div', null, h('span', null, '风险'), h('b', null, risks.length || snapshot?.riskCount || 0)),
          h('div', null, h('span', null, '能力覆盖'), h('b', null, `${snapshot?.coverage ?? 0}%`)),
          h('div', null, h('span', null, '代码图谱'), h('b', null, map?.codeGraph ? `${map.codeGraph.crossUnitEdges} 条边` : '未接入'))),
        h('div', { className: 'av-section-head' }, '在途需求', h('span', null, `${requirements.length} 个`)),
        h(Table, {
          columns: [
            { key: 'title', label: '需求', width: 'minmax(200px,2fr)', render: (row) => h('b', null, row.title) },
            { key: 'owner', label: '负责人', width: '90px', render: (row) => row.ownerName || '未指定' },
            { key: 'stage', label: '阶段', width: '70px' },
            { key: 'progress', label: '进度', width: '110px', render: (row) => h('div', { className: 'av-progress', title: `${row.progress || 0}%` }, h('i', { style: { width: `${row.progress || 0}%` } })) },
          ],
          rows: requirements,
          empty: '还没有同步 SDD 需求',
        }),
        h('div', { className: 'av-section-head' }, '架构风险', h('span', null, `${risks.length} 条`)),
        risks.length ? risks.map((risk, index) => h('div', { className: 'av-risk', key: risk.id || index },
          h('span', { style: { color: 'var(--dsw-alias-state-warn-primary)' } }, '▲'),
          h('div', null, h('strong', null, risk.title), h('span', null, risk.detail)),
          h('em', { style: { fontStyle: 'normal', fontSize: 9, color: 'var(--dsw-alias-label-secondary)' } }, risk.severity || ''))) : h('div', { className: 'av-empty' }, '没有发现架构风险'));

      const modulesView = h('div', { className: 'av-section' },
        h('div', { className: 'av-section-head' }, '模块结构', h('span', null, `${modules.length} 个模块`)),
        h(Table, {
          columns: [
            { key: 'name', label: '模块', width: 'minmax(180px,2fr)', render: (row) => h('span', null, h('b', null, row.name), h('div', { className: 'av-meta' }, row.type)) },
            { key: 'unit', label: '单元', width: '160px' },
            { key: 'files', label: '文件', width: '70px' },
            { key: 'coverage', label: '覆盖', width: '70px', render: (row) => `${row.coverage ?? 0}%` },
            { key: 'risk', label: '风险', width: '60px', render: (row) => row.risk || '低' },
          ],
          rows: modules,
          empty: '当前快照没有模块 payload',
        }),
        ddd && h('div', { className: 'av-section-head' }, 'DDD 判定', h('span', null, `${ddd.score ?? '—'} / 100`)),
        ddd && h('div', { className: 'av-kv', style: { gridTemplateColumns: 'repeat(3,1fr)' } },
          h('div', null, h('span', null, '等级'), h('b', null, ddd.level || '—')),
          h('div', null, h('span', null, '上下文'), h('b', null, ddd.contexts ?? '—')),
          h('div', null, h('span', null, '聚合 / 事件'), h('b', null, `${ddd.aggregates ?? '—'} / ${ddd.events ?? '—'}`))));

      const endpointsView = h('div', { className: 'av-section' },
        h('div', { className: 'av-section-head' }, '接口清单', h('span', null, `${endpoints.length} 个端点`)),
        h(Table, {
          columns: [
            { key: 'method', label: '方法', width: '60px', render: (row) => h('span', { className: `av-method ${row.method}` }, row.method) },
            { key: 'path', label: '路径', width: 'minmax(220px,2fr)', render: (row) => h('b', null, row.path) },
            { key: 'service', label: '服务', width: '170px' },
            { key: 'auth', label: '鉴权', width: '90px', render: (row) => row.auth || '—' },
            { key: 'impact', label: '影响', width: '55px', render: (row) => h('button', { className: 'av-btn sm', type: 'button', disabled: impactBusy === `${row.method} ${row.path}`, onClick: () => openImpact(row) }, impactBusy === `${row.method} ${row.path}` ? '…' : '查看') },
          ],
          rows: endpoints,
          empty: '当前快照没有接口 payload',
        }));

      const conventions = payload?.conventions;
      const conventionsView = h('div', { className: 'av-section' },
        h('div', { className: 'av-section-head' }, '规范', h('span', null, `${conventions?.languages?.length || 0} 种语言`)),
        conventions?.languages?.length ? conventions.languages.map((language) => {
          const set = conventions.sets?.[language.id];
          return h('details', { className: 'av-collapse', key: language.id },
            h('summary', null, h('span', null, language.label), h('em', null, `${set?.score ?? '—'} 分 · ${set?.pass ?? 0} 通过 / ${set?.warn ?? 0} 提醒`)),
            h('div', { className: 'av-collapse-body' }, (set?.rules || []).map((rule) => h('div', { key: rule.title, style: { padding: '3px 0' } }, h('b', null, rule.title), ' — ', rule.detail))));
        }) : h('div', { className: 'av-empty' }, '当前快照没有规范 payload'));

      const wiki = payload?.wiki;
      const wikiView = h('div', { className: 'av-section' },
        h('div', { className: 'av-section-head' }, '业务 Wiki', h('span', null, `${wiki?.articles?.length || 0} 个条目`)),
        wiki?.articles?.length ? wiki.articles.map((article) => h('details', { className: 'av-collapse', key: article.id },
          h('summary', null, h('span', null, article.title), h('em', null, article.category)),
          h('div', { className: 'av-collapse-body' }, h('p', null, article.summary), (article.sections || []).flatMap((section) => section.paragraphs || []).join(' ')))) : h('div', { className: 'av-empty' }, '当前快照没有 Wiki payload'));

      const workflowView = h('div', { className: 'av-section' },
        h('div', { className: 'av-section-head' }, '工作流', h('span', null, comet?.detected ? 'Comet / SDD' : '未接入')),
        comet?.detected ? h('div', { className: 'av-kv' },
          h('div', null, h('span', null, '规范数量'), h('b', null, comet.specs || 0)),
          h('div', null, h('span', null, '产物目录'), h('b', null, comet.location || '—')),
          h('div', null, h('span', null, '需求映射'), h('b', null, '插件端维护'))) : h('div', { className: 'av-empty' }, '这个项目还没有工作流产物'));

      return h('div', null,
        h('button', { className: 'av-back', type: 'button', onClick: onBack }, '← 返回项目列表'),
        h('div', { className: 'av-project-head' },
          h('div', null,
            h('div', { className: 'av-kicker' }, `${project.kind || 'PROJECT'} / ${version || 'NO SNAPSHOT'}`),
            h('h1', null, project.name),
            h('p', null, `${project.path} · ${project.lastSyncedAt ? `已同步 ${new Date(project.lastSyncedAt).toLocaleString('zh-CN')}` : '未同步平台'} · ${snapshot?.createdAt ? new Date(snapshot.createdAt).toLocaleString('zh-CN') : '尚未分析'}`),
            h('div', { className: 'av-chips' }, (payload?.frameworks || []).slice(0, 8).map((tech) => h('span', { className: 'av-chip', key: tech }, tech)))),
          h('div', { className: 'av-actions' },
            snapshots.length > 0 && h('select', { className: 'av-select', value: version || '', onChange: (event) => setVersion(event.target.value) }, snapshots.map((item) => h('option', { key: item.version, value: item.version }, `${item.version} · ${item.createdAt ? new Date(item.createdAt).toLocaleDateString('zh-CN') : ''}`))),
            h('button', { className: 'av-btn', type: 'button', disabled: graphBusy || !version, onClick: buildCodeGraph }, graphBusy ? '建图中…' : '代码图谱'),
            h('button', { className: 'av-btn', type: 'button', disabled: !version || snapshots.length < 2, onClick: openCompare }, '版本对比'),
            h('button', { className: 'av-btn primary', type: 'button', disabled: busy || syncing || !version, onClick: analyze }, busy ? '分析中…' : '重新分析'),
            h('button', { className: 'av-btn', type: 'button', disabled: busy || syncing || !version, onClick: syncPlatform }, syncing ? '同步中…' : '同步到平台'))),
        error && h('div', { className: 'av-error', style: { marginTop: 12 } }, error),
        syncMessage && h('div', { className: 'av-sync-note' }, syncMessage),
        impact && h('div', { className: 'av-impact' },
          h('div', { className: 'av-impact-head' }, h('b', null, impact.available ? `接口影响 · ${impact.route}` : '接口影响'), h('button', { className: 'av-btn sm', type: 'button', onClick: () => setImpact(null) }, '关闭')),
          impact.available ? h('div', { className: 'av-impact-body' },
            h('div', null, h('span', null, '处理单元'), h('strong', null, (impact.handlers || []).map((item) => item.unit?.name).filter(Boolean).join('、') || '—')),
            h('div', null, h('span', null, '调用方'), h('strong', null, (impact.consumers || []).map((item) => item.unit?.name).filter(Boolean).join('、') || '—')),
            h('div', null, h('span', null, '下游调用'), h('strong', null, (impact.downstream || []).map((item) => `${item.unit} (${item.calls})`).join('、') || '—')),
            h('div', null, h('span', null, '方法调用'), h('strong', null, `${impact.methods?.length || 0} 条`))) : h('div', { className: 'av-impact-body' }, impact.message || '该接口没有可用的代码图谱影响面')),
        compareOpen && h('div', { className: 'av-compare' },
          h('div', { className: 'av-compare-head' }, h('b', null, '版本对比'), h('button', { className: 'av-btn sm', type: 'button', onClick: () => setCompareOpen(false) }, '关闭')),
          h('div', { className: 'av-compare-selects' },
            h('select', { className: 'av-select', value: compareFrom, onChange: (event) => loadCompare(event.target.value, compareTo) }, snapshots.map((item) => h('option', { key: item.version, value: item.version }, item.version))),
            h('span', null, '→'),
            h('select', { className: 'av-select', value: compareTo, onChange: (event) => loadCompare(compareFrom, event.target.value) }, snapshots.map((item) => h('option', { key: item.version, value: item.version }, item.version)))),
          compareData ? h('div', { className: 'av-compare-body' },
            h('div', { className: 'av-compare-kpis' }, ['health', 'endpointCount', 'moduleCount', 'riskCount', 'coverage'].map((key) => h('div', { key }, h('span', null, key), h('b', null, `${compareData.from?.[key] ?? '—'} → ${compareData.to?.[key] ?? '—'}`), h('em', null, compareData.delta?.[key] > 0 ? `+${compareData.delta[key]}` : compareData.delta?.[key])))),
            h('div', { className: 'av-compare-cols' },
              h('div', null, h('b', null, `接口 +${compareData.delta?.endpointsAdded || 0} −${compareData.delta?.endpointsRemoved || 0} ~${compareData.delta?.endpointsChanged || 0}`), (compareData.changes?.endpoints?.added || []).map((item) => h('div', { className: 'av-change add', key: `a-${item.method}-${item.path}` }, `+ ${item.method} ${item.path}`)), (compareData.changes?.endpoints?.removed || []).map((item) => h('div', { className: 'av-change del', key: `d-${item.method}-${item.path}` }, `− ${item.method} ${item.path}`))),
              h('div', null, h('b', null, `模块 +${compareData.delta?.modulesAdded || 0} −${compareData.delta?.modulesRemoved || 0} ~${compareData.delta?.modulesChanged || 0}`), (compareData.changes?.modules?.added || []).map((item) => h('div', { className: 'av-change add', key: `ma-${item.name}` }, `+ ${item.name}`)), (compareData.changes?.modules?.removed || []).map((item) => h('div', { className: 'av-change del', key: `md-${item.name}` }, `− ${item.name}`))))) : h('div', { className: 'av-loading' }, '读取对比…')),
        h('div', { className: 'av-tabs' }, tabs.map(([key, label]) => h('button', { type: 'button', className: `av-tab ${tab === key ? 'on' : ''}`, key, onClick: () => setTab(key) }, label))),
        loading ? h('div', { className: 'av-loading' }, '读取快照…') : !payload ? h('div', { className: 'av-empty' }, '还没有快照。点击「重新分析」生成第一份系统画像。') : tab === 'overview' ? overview : tab === 'modules' ? modulesView : tab === 'endpoints' ? endpointsView : tab === 'conventions' ? conventionsView : tab === 'wiki' ? wikiView : workflowView);
    }

    function ArcVistaMain() {
      const [projects, setProjects] = useState([]);
      const [loading, setLoading] = useState(false);
      const [error, setError] = useState('');
      const [path, setPath] = useState('');
      const [busy, setBusy] = useState('');
      const [selected, setSelected] = useState(null);
      const [options, setOptions] = useState(() => ({
        useModel: window.localStorage.getItem('arcvista.useModel') === '1',
        commit: window.localStorage.getItem('arcvista.commit') === '1',
      }));
      const [platformUrl, setPlatformUrl] = useState(() => window.localStorage.getItem('arcvista.platformUrl') || 'http://127.0.0.1:8787');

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
      useEffect(() => { window.localStorage.setItem('arcvista.platformUrl', platformUrl); }, [platformUrl]);
      useEffect(() => { window.localStorage.setItem('arcvista.useModel', options.useModel ? '1' : '0'); window.localStorage.setItem('arcvista.commit', options.commit ? '1' : '0'); }, [options]);

      const analyzeProject = async (project) => {
        setBusy(project.id); setError('');
        try {
          const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/analyze`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ useModel: Boolean(options.useModel), commit: Boolean(options.commit) }) });
          const data = await response.json();
          if (!response.ok) throw new Error(data.message || data.error || '分析失败');
          await load();
          setSelected({ ...project, latestVersion: data.snapshot?.version || project.latestVersion });
        } catch (failure) { setError(String(failure.message || failure)); }
        finally { setBusy(''); }
      };

      const removeProject = async (project) => {
        if (!window.confirm(`从 ArcVista 移除「${project.name}」？不会删除本地源码与 .arcvista 快照。`)) return;
        setBusy(project.id); setError('');
        try {
          const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}`, { method: 'DELETE' });
          const data = await response.json();
          if (!response.ok) throw new Error(data.message || data.error || '移除失败');
          if (selected?.id === project.id) setSelected(null);
          await load();
        } catch (failure) { setError(String(failure.message || failure)); }
        finally { setBusy(''); }
      };

      const importProject = async () => {
        if (!path.trim()) return;
        setBusy('import'); setError('');
        try {
          const response = await fetch('/arcvista/api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: path.trim() }) });
          const data = await response.json();
          if (!response.ok) throw new Error(data.message || data.error || '导入失败');
          setBusy('analyze');
          const analyzed = await fetch(`/arcvista/api/projects/${encodeURIComponent(data.project.id)}/analyze`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ useModel: Boolean(options.useModel), commit: Boolean(options.commit) }) });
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

      if (selected) return h('div', { className: 'av-page' }, h('div', { className: 'av-wrap' }, h(ProjectDetailView, { project: selected, onBack: () => setSelected(null), onChanged: load, options, platformUrl })));

      const projectList = loading
        ? h('div', { className: 'av-loading' }, '读取项目…')
        : projects.length
          ? h('div', { className: 'av-list' },
            h('div', { className: 'av-row head' }, h('span', null, '项目'), h('span', null, '状态'), h('span', null, '快照'), h('span', null, '操作')),
            projects.map((project) => h('div', { className: 'av-row', key: project.id },
              h('span', { className: 'av-name' }, h('b', null, project.name), h('small', null, project.path + (project.lastSyncedAt ? ` · 已同步 ${new Date(project.lastSyncedAt).toLocaleString('zh-CN')}` : ' · 未同步'))),
              h('span', null, statusTag(project)),
              h('span', { className: 'av-meta' }, project.latestVersion || '—'),
              h('span', { className: 'av-actions' },
                h('button', { className: 'av-btn sm', type: 'button', onClick: () => setSelected(project) }, '查看'),
                h('button', { className: 'av-btn sm primary', type: 'button', disabled: busy === project.id, onClick: () => analyzeProject(project) }, busy === project.id ? '分析中…' : '分析'),
                h('button', { className: 'av-btn sm', type: 'button', disabled: busy === project.id, onClick: () => removeProject(project) }, '移除')))))
          : h('div', { className: 'av-empty' }, '还没有项目。填一个本地目录开始。');

      return h('div', { className: 'av-page' }, h('div', { className: 'av-wrap' },
        h('div', { className: 'av-kicker' }, 'LOCAL PROJECTS · 系统接入'),
        h('div', { className: 'av-heading' }, h('div', null, h('h1', null, '本地系统，集中查看。'), h('p', null, '项目与源码留在本机；ArcVista 只读取目录，分析结果写入 .arcvista 快照。')), h('span', { className: 'av-mark' }, h(ArcVistaIcon, { size: 18 }))),
        h('div', { className: 'av-stats' },
          h('div', { className: 'av-stat' }, h('span', null, '已接入'), h('b', null, stats.total)),
          h('div', { className: 'av-stat' }, h('span', null, '已同步'), h('b', null, stats.synced)),
          h('div', { className: 'av-stat' }, h('span', null, '快照'), h('b', null, stats.snapshots)),
          h('div', { className: 'av-stat' }, h('span', null, '风险系统'), h('b', null, stats.risks))),
        h('div', { className: 'av-toolbar' },
          h('input', { value: path, onChange: (event) => setPath(event.target.value), placeholder: '/Users/you/projects/your-system', 'aria-label': '本地项目路径' }),
          h('button', { className: 'av-btn primary', type: 'button', disabled: !path.trim() || Boolean(busy), onClick: importProject }, busy === 'import' ? '导入中…' : busy === 'analyze' ? '分析中…' : '导入并分析')),
        h('div', { className: 'av-settings' },
          h('label', null, '平台 API', h('input', { type: 'text', value: platformUrl, onChange: (event) => setPlatformUrl(event.target.value), style: { width: 210 } })),
          h('label', null, h('input', { type: 'checkbox', checked: options.useModel, onChange: (event) => setOptions((current) => ({ ...current, useModel: event.target.checked })) }), '使用 DSH 模型'),
          h('label', null, h('input', { type: 'checkbox', checked: options.commit, onChange: (event) => setOptions((current) => ({ ...current, commit: event.target.checked })) }), '生成 Git 提交')),
        error && h('div', { className: 'av-error' }, error),
        projectList,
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
