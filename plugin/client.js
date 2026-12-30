window.__ModuleLoader__.load({
  id: 'dsh-arcvista',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useMemo, useRef, useState } = React;
    let activeLang = 'zh';
    let pendingHome = false;
    const homeListeners = new Set();
    const requestHome = () => { pendingHome = true; for (const listener of homeListeners) listener(); };
    const readLastView = () => { try { return JSON.parse(window.localStorage.getItem('arcvista.lastView') || 'null') || { page: 'overview' }; } catch { return { page: 'overview' }; } };
    const cleanProjectDescription = (value) => {
      const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
      return String(value || '')
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
        .replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/<[^>]*$/g, ' ')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/^>\s?/gm, '')
        .replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, code) => {
          if (code[0] === '#') {
            const hex = code[1] === 'x' || code[1] === 'X';
            const point = Number.parseInt(hex ? code.slice(2) : code.slice(1), hex ? 16 : 10);
            return Number.isFinite(point) && point >= 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match;
          }
          return entities[code] ?? match;
        })
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 320);
    };
    const tr = (zh, en) => activeLang === 'en' ? en : zh;
    // A restarted or overloaded host must fail fast instead of leaving the UI
    // waiting on a socket forever.
    const fetchWithTimeout = (url, init = {}, ms = 12000) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), ms);
      return fetch(url, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer));
    };

    const css = `
      .av-page { --av-pad-x:22px; height:100%; overflow-y:auto; scrollbar-width:none; -ms-overflow-style:none; padding:0 var(--av-pad-x) 12px; display:flex; flex-direction:column; background:var(--dsw-alias-bg-base,#0b0d12); color:var(--dsw-alias-label-primary,#eef1f7); }
      .av-wrap { width:100%; max-width:none; margin:0; flex:1; display:flex; flex-direction:column; }
      .av-page .av-wrap > :first-child { margin-top:20px; }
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
      .av-tr.head { padding-top:7px; padding-bottom:7px; background:var(--dsw-alias-bg-layer-2,#1a1f29); color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; text-transform:uppercase; letter-spacing:.06em; }
      .av-tr b { color:var(--dsw-alias-label-primary,#eef1f7); font-weight:500; }
      .av-risk { display:flex; gap:7px; align-items:flex-start; padding:8px 13px; border-bottom:1px solid var(--dsw-alias-border-l1,#2a303b); font-size:11px; }
      .av-risk:last-child { border-bottom:0; }
      .av-risk strong { display:block; color:var(--dsw-alias-label-primary,#eef1f7); font-weight:500; }
      .av-risk span { display:block; margin-top:2px; color:var(--dsw-alias-label-secondary,#98a2b3); }
      .av-progress { height:4px; border-radius:4px; background:var(--dsw-alias-bg-layer-2,#1a1f29); overflow:hidden; }
      .av-progress i { display:block; height:100%; background:var(--dsw-alias-brand-primary,#1d4ed8); }
      .av-method { font-size:10px; font-weight:600; color:var(--dsw-alias-state-success-primary,#46a758); }
      .av-method.POST { color:var(--dsw-alias-state-warn-primary,#f5a524); }
      .av-method.DELETE { color:var(--dsw-alias-state-error-primary,#e5484d); }
      .av-kv { display:grid; grid-template-columns:repeat(3,1fr); gap:1px; background:var(--dsw-alias-border-l1,#2a303b); border-bottom:1px solid var(--dsw-alias-border-l1,#2a303b); }
      .av-kv > div { background:var(--dsw-alias-bg-layer-1,#11141b); padding:10px 13px; }
      .av-kv span { display:block; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; }
      .av-kv b { display:block; margin-top:4px; font-size:16px; font-weight:600; }
      .av-collapse { border-bottom:1px solid var(--dsw-alias-border-l1,#2a303b); }
      .av-collapse:last-child { border-bottom:0; }
      .av-collapse summary { cursor:pointer; padding:9px 13px; display:flex; justify-content:space-between; gap:10px; color:var(--dsw-alias-label-primary,#eef1f7); font-size:11px; }
      .av-collapse summary em { color:var(--dsw-alias-label-secondary,#98a2b3); font-style:normal; }
      .av-collapse-body { padding:0 13px 10px; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10.5px; line-height:1.6; }
      .av-sync-note { margin:10px 0 0; padding:7px 10px; border-radius:6px; border:1px solid color-mix(in srgb,var(--dsw-alias-state-success-primary,#46a758) 30%,transparent); background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#46a758) 7%,transparent); color:var(--dsw-alias-state-success-primary,#46a758); font-size:11px; }
      .av-foot { color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; margin-top:14px; line-height:1.6; }
      .av-folder-scrim { position:fixed; inset:0; z-index:80; display:grid; place-items:center; padding:24px; background:rgba(5,7,4,.68); }
      .av-folder { width:min(560px,100%); max-height:80vh; display:flex; flex-direction:column; background:var(--dsw-alias-bg-layer-1,#11141b); border:1px solid var(--dsw-alias-border-l1,#2a303b); border-radius:8px; box-shadow:0 30px 90px rgba(0,0,0,.4); }
      .av-folder-head { display:flex; justify-content:space-between; gap:12px; align-items:flex-start; padding:16px; border-bottom:1px solid var(--dsw-alias-border-l1,#2a303b); }
      .av-folder-head h2 { margin:4px 0 0; font-size:18px; }
      .av-folder-path { padding:9px 16px; border-bottom:1px solid var(--dsw-alias-border-l1,#2a303b); color:var(--dsw-alias-label-secondary,#98a2b3); font:10px var(--mono); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .av-folder-crumbs { display:flex; flex-wrap:wrap; gap:4px; padding:8px 16px; border-bottom:1px solid var(--dsw-alias-border-l1,#2a303b); }
      .av-folder-crumbs button { border:0; background:transparent; color:var(--dsw-alias-brand-primary,#1d4ed8); font:10px var(--mono); cursor:pointer; padding:2px 3px; }
      .av-folder-list { overflow-y:auto; min-height:180px; max-height:390px; }
      .av-folder-entry { display:block; width:100%; text-align:left; padding:8px 16px; border:0; border-bottom:1px solid var(--dsw-alias-border-l1,#2a303b); background:transparent; color:var(--dsw-alias-label-primary,#eef1f7); font:11px var(--mono); cursor:pointer; }
      .av-folder-entry:hover { background:var(--dsw-alias-bg-layer-2,#1a1f29); }
      .av-folder-entry.hidden { opacity:.55; }
      .av-folder-foot { display:flex; justify-content:space-between; align-items:center; gap:12px; padding:12px 16px; border-top:1px solid var(--dsw-alias-border-l1,#2a303b); color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; }
      .av-head-actions { display:flex; align-items:center; gap:10px; }
      .av-settings-page { max-width:620px; border:1px solid var(--dsw-alias-border-l1,#2a303b); border-radius:8px; background:var(--dsw-alias-bg-layer-1,#11141b); padding:18px; }
      .av-setting-line { display:flex; align-items:center; justify-content:space-between; gap:16px; padding:12px 0; border-bottom:1px solid var(--dsw-alias-border-l1,#2a303b); color:var(--dsw-alias-label-primary,#eef1f7); font-size:12px; }
      .av-setting-line input[type=text] { width:min(300px,55%); height:30px; border:1px solid var(--dsw-alias-border-l1,#2a303b); border-radius:5px; background:var(--dsw-alias-bg-base,#0b0d12); color:var(--dsw-alias-label-primary,#eef1f7); padding:0 8px; font:inherit; font-size:11px; }
      .av-setting-line input[type=checkbox] { width:15px; height:15px; accent-color:var(--dsw-alias-brand-primary,#1d4ed8); }
      .av-setting-note { color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; line-height:1.6; padding:10px 0 14px; }
      .av-settings { display:flex; flex-wrap:wrap; gap:12px; align-items:center; margin:0 0 14px; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; }
      .av-settings label { display:flex; align-items:center; gap:5px; }
      .av-settings input[type=text] { height:26px; border:1px solid var(--dsw-alias-border-l1,#2a303b); border-radius:5px; background:var(--dsw-alias-bg-layer-1,#11141b); color:var(--dsw-alias-label-primary,#eef1f7); padding:0 7px; font:inherit; font-size:10px; }
      .av-impact, .av-compare { margin-top:12px; border:1px solid var(--dsw-alias-border-l1,#2a303b); border-radius:8px; background:var(--dsw-alias-bg-layer-1,#11141b); overflow:hidden; }
      .av-impact-head, .av-compare-head { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:8px 12px; border-bottom:1px solid var(--dsw-alias-border-l1,#2a303b); font-size:11px; }
      .av-impact-body { display:grid; grid-template-columns:repeat(4,1fr); gap:1px; background:var(--dsw-alias-border-l1,#2a303b); }
      .av-impact-body > div { background:var(--dsw-alias-bg-layer-1,#11141b); padding:9px 12px; }
      .av-impact-body span { display:block; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; }
      .av-impact-body strong { display:block; margin-top:3px; font-size:10px; color:var(--dsw-alias-label-primary,#eef1f7); font-weight:500; }
      .av-compare-selects { display:flex; gap:8px; align-items:center; padding:9px 12px; }
      .av-compare-selects span { color:var(--dsw-alias-label-secondary,#98a2b3); }
      .av-compare-body { padding:0 12px 12px; }
      .av-compare-kpis { display:grid; grid-template-columns:repeat(5,1fr); gap:1px; background:var(--dsw-alias-border-l1,#2a303b); margin-bottom:10px; }
      .av-compare-kpis > div { background:var(--dsw-alias-bg-layer-1,#11141b); padding:7px 9px; }
      .av-compare-kpis span { display:block; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:10px; }
      .av-compare-kpis b { display:block; margin-top:2px; font-size:10px; }
      .av-compare-kpis em { font-size:10px; font-style:normal; color:var(--dsw-alias-state-success-primary,#46a758); }
      .av-compare-cols { display:grid; grid-template-columns:1fr 1fr; gap:12px; }
      .av-compare-cols > div > b { display:block; margin-bottom:5px; font-size:10px; }
      .av-change { font-size:10px; padding:2px 0; color:var(--dsw-alias-label-secondary,#98a2b3); }
      .av-change.add { color:var(--dsw-alias-state-success-primary,#46a758); }
      .av-change.del { color:var(--dsw-alias-state-error-primary,#e5484d); }
      @media (max-width:760px) { .av-impact-body, .av-compare-kpis { grid-template-columns:repeat(2,1fr); } .av-compare-cols { grid-template-columns:1fr; } }
      .av-loading { padding:38px; text-align:center; color:var(--dsw-alias-label-secondary,#98a2b3); font-size:12px; }
      @media (max-width:760px) { .av-page { --av-pad-x:18px; padding:0 var(--av-pad-x) 12px; } .av-stats { grid-template-columns:repeat(2,1fr); } .av-row { grid-template-columns:1fr 80px; } .av-row > :nth-child(3), .av-row > :nth-child(4) { display:none; } .av-project-head { flex-direction:column; } .av-kv { grid-template-columns:repeat(2,1fr); } }
      /* ArcVista prototype visual language: warm night atlas, brass rules, instrument type */
      .av-page {
        --av-bg:#0c0e0a; --av-bg-soft:#0a0c08; --av-panel:#131710; --av-panel-2:#171c14; --av-panel-3:#1d2319;
        --av-ink:#ece7d9; --av-ink-2:#c8c3b2; --av-muted:#8a8b77; --av-faint:#5d6252;
        --av-line:#242a20; --av-line-2:#323a2c; --av-line-3:#485240;
        --av-rust:#e26c3d; --av-rust-soft:#2a1912; --av-on-rust:#150f09; --av-sage:#aec274; --av-amber:#d9a84e; --av-danger:#e2664a;
        --av-serif:"Fraunces","Noto Serif SC","Songti SC","Georgia",serif;
        --av-sans:"IBM Plex Sans","Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
        --av-mono:"IBM Plex Mono","Cascadia Mono","SFMono-Regular","Consolas",monospace;
        --av-af-paper:#0e120c; --av-af-dot:rgba(200,210,180,.10);
        --av-af-mask:#11160f; --av-af-lane-fill:#151b12; --av-af-lane-stroke:#273120; --av-af-arrow:#6f7a63;
        --av-af-text:#ece7d9; --av-af-text-muted:#a9a48f; --av-af-text-dim:#7d7968;
        --av-af-frontend-fill:#16221f; --av-af-frontend-stroke:#7fa39a;
        --av-af-backend-fill:#192114; --av-af-backend-stroke:#8fa87c;
        --av-af-cloud-fill:#241f13; --av-af-cloud-stroke:#c8a45e;
        --av-af-database-fill:#211b16; --av-af-database-stroke:#a98a76;
        --av-af-security-fill:#281713; --av-af-security-stroke:#d07a60;
        --av-af-messagebus-fill:#261d12; --av-af-messagebus-stroke:#d69a5e;
        --av-af-external-fill:#1c1d19; --av-af-external-stroke:#9a9484;
        --av-af-edge-default:#6f7a63; --av-af-edge-emphasis:#9db57a; --av-af-edge-security:#d07a60; --av-af-edge-dashed:#8a7f68;
        color-scheme:dark; background-color:var(--av-bg); background-image:linear-gradient(rgba(236,231,217,.035) 1px,transparent 1px),linear-gradient(90deg,rgba(236,231,217,.035) 1px,transparent 1px); background-size:56px 56px; color:var(--av-ink); font-family:var(--av-sans);
      }
      .av-page .av-kicker { color:var(--av-rust); font-family:var(--av-mono); font-size:10px; letter-spacing:.17em; }
      .av-page .av-heading { margin:10px 0 8px; }
      .av-page .av-heading h1 { font-family:var(--av-serif); font-size:clamp(34px,4vw,47px); line-height:1.06; font-weight:400; letter-spacing:-.035em; color:var(--av-ink); }
      .av-page .av-heading p { max-width:700px; margin-top:10px; color:var(--av-muted); font-size:12px; line-height:1.7; }
      .av-page .av-mark { width:38px; height:38px; border:1px solid var(--av-line-2); border-radius:3px; background:var(--av-rust-soft); color:var(--av-rust); }
      .av-page .av-stats { gap:0; border:1px solid var(--av-line); border-radius:2px; background:var(--av-panel); margin:22px 0 16px; overflow:hidden; }
      .av-page .av-stat { padding:18px 20px; border:0; border-right:1px solid var(--av-line); border-radius:0; background:transparent; }
      .av-page .av-stat:last-child { border-right:0; }
      .av-page .av-stat span { font:10px var(--av-mono); letter-spacing:.17em; text-transform:uppercase; color:var(--av-muted); }
      .av-page .av-stat b { margin-top:6px; font:400 32px/1 var(--av-serif); color:var(--av-ink); letter-spacing:-.02em; }
      .av-page .av-toolbar input, .av-page .av-settings input[type=text], .av-page .av-select { border:1px solid var(--av-line-2); border-radius:2px; background:var(--av-bg-soft); color:var(--av-ink-2); font-family:var(--av-mono); font-size:10px; height:32px; }
      .av-page .av-toolbar input:focus { border-color:var(--av-line-3); }
      .av-page .av-btn { height:32px; border:1px solid var(--av-line-2); border-radius:2px; background:var(--av-panel); color:var(--av-ink-2); font:10px var(--av-mono); letter-spacing:.06em; }
      .av-page .av-btn:hover { color:var(--av-ink); border-color:var(--av-line-3); background:var(--av-panel-2); }
      .av-page .av-btn.primary { background:var(--av-rust); border-color:var(--av-rust); color:var(--av-on-rust); }
      .av-page .av-btn.primary:hover { background:var(--av-rust); border-color:var(--av-rust); color:var(--av-on-rust); }
      .av-page .av-btn.sm { height:26px; padding:0 8px; font-size:10px; }
      .av-page .av-settings { color:var(--av-faint); font-family:var(--av-mono); font-size:10px; margin-bottom:18px; }
      .av-page .av-settings input[type=checkbox] { accent-color:var(--av-rust); }
      .av-page .av-list, .av-page .av-section, .av-page .av-project-head, .av-page .av-impact, .av-page .av-compare { background:var(--av-panel); border:1px solid var(--av-line); border-radius:2px; }
      .av-page .av-row { border-bottom:1px solid var(--av-line); padding:13px 16px; color:var(--av-muted); }
      .av-page .av-row:hover { background:var(--av-panel-2); }
      .av-page .av-row.head { background:var(--av-panel-2); color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.12em; text-transform:uppercase; }
      .av-page .av-name b { color:var(--av-ink); font:400 13px var(--av-sans); }
      .av-page .av-name small { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-meta { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-tag { border:1px solid var(--av-line-2); border-radius:1px; color:var(--av-muted); font:10px var(--av-mono); letter-spacing:.04em; padding:2px 5px; }
      .av-page .av-tag.ok { color:var(--av-sage); border-color:rgba(174,194,116,.3); }
      .av-page .av-tag.warn { color:var(--av-amber); border-color:rgba(217,168,78,.3); }
      .av-page .av-tag.risk { color:var(--av-danger); border-color:rgba(226,102,74,.3); }
      .av-page .av-plugin-card .av-tag.ok { border-color:color-mix(in srgb,var(--av-sage) 55%,transparent); background:color-mix(in srgb,var(--av-sage) 12%,transparent); }
      .av-page .av-back { color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.08em; }
      .av-page .av-back:hover { color:var(--av-ink); }
      .av-page .av-project-head { padding:20px; }
      .av-page .av-project-head h1 { font:400 39px/1.1 var(--av-serif); letter-spacing:-.03em; color:var(--av-ink); }
      .av-page .av-project-head p { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-chip { color:var(--av-muted); border-color:var(--av-line-2); border-radius:1px; font:10px var(--av-mono); }
      .av-page .av-tabs { position:sticky; top:0; z-index:30; width:auto; background:var(--av-panel); border-bottom:1px solid var(--av-line); gap:0; margin:14px 0 14px; padding:6px 0 0; align-items:center; box-shadow:0 10px 16px -14px rgba(20,16,10,.4); }
      .av-page .av-tabs.is-stuck { margin-left:calc(var(--av-pad-x) * -1); margin-right:calc(var(--av-pad-x) * -1); padding-left:var(--av-pad-x); padding-right:var(--av-pad-x); }
      .av-page .av-tab { padding:9px 13px; color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.08em; text-transform:uppercase; border-bottom:2px solid transparent; }
      .av-page .av-tab:hover { color:var(--av-ink-2); }
      .av-page .av-tab.on { color:var(--av-ink); border-bottom-color:var(--av-rust); }
      .av-page .av-tabs-actions { position:relative; margin-left:auto; display:flex; align-items:center; align-self:center; }
      .av-page .av-modules-btn { white-space:nowrap; }
      .av-page .av-module-pop { position:absolute; right:0; top:calc(100% + 6px); z-index:30; width:320px; padding:14px; background:var(--av-panel); border:1px solid var(--av-line); box-shadow:0 18px 40px rgba(0,0,0,.35); }
      .av-page .av-module-pop-head { display:grid; gap:4px; margin-bottom:10px; }
      .av-page .av-module-pop-head b { color:var(--av-ink); font:600 13px var(--av-sans); }
      .av-page .av-module-pop-head span { color:var(--av-faint); font:10px/1.5 var(--av-mono); }
      .av-page .av-module-list { display:grid; gap:4px; max-height:320px; overflow:auto; }
      .av-page .av-module-row { display:flex; align-items:flex-start; gap:8px; padding:6px; border:1px solid transparent; border-radius:2px; cursor:pointer; }
      .av-page .av-module-row:hover { border-color:var(--av-line); }
      .av-page .av-module-row.locked { opacity:.7; cursor:default; }
      .av-page .av-module-row input { margin-top:2px; accent-color:var(--av-rust); }
      .av-page .av-module-row span { display:grid; gap:2px; }
      .av-page .av-module-row b { color:var(--av-ink-2); font:600 12px var(--av-sans); }
      .av-page .av-module-row small { color:var(--av-muted); font:10px/1.4 var(--av-mono); }
      .av-page .av-module-error { margin-top:8px; color:var(--av-risk); font:10px var(--av-mono); }
      .av-page .av-module-foot { display:flex; align-items:center; gap:8px; margin-top:12px; border-top:1px solid var(--av-line); padding-top:10px; }
      .av-page .av-module-foot > span { flex:1; }
      .av-page .av-reanalysis { display:flex; align-items:center; flex-wrap:wrap; gap:8px; }
      .av-page .av-config-dialog { width:min(620px,92vw); padding:20px; background:var(--av-panel); border:1px solid var(--av-line); }
      .av-page .av-confirm-dialog { width:min(460px,92vw); padding:22px; background:var(--av-panel); border:1px solid var(--av-line); box-shadow:0 24px 60px rgba(0,0,0,.28); }
      .av-page .av-confirm-dialog.danger { border-color:rgba(181,86,63,.55); }
      .av-page .av-confirm-head h2 { margin:4px 0 0; color:var(--av-ink); font:400 28px/1.15 var(--av-serif); letter-spacing:-.02em; }
      .av-page .av-confirm-message { margin:14px 0 0; color:var(--av-ink-2); font:12px/1.7 var(--av-sans); }
      .av-page .av-confirm-foot { display:flex; justify-content:flex-end; gap:8px; margin-top:20px; }
      .av-page .av-confirm-foot .av-btn.danger { background:var(--av-danger); border-color:var(--av-danger); color:#fff; }
      .av-page .av-confirm-foot .av-btn.danger:disabled { opacity:.55; }
      .av-page .av-drill-prompt-dialog { display:flex; flex-direction:column; width:min(900px,94vw); max-height:86vh; background:var(--av-panel); border:1px solid var(--av-line); box-shadow:0 24px 60px rgba(0,0,0,.3); }
      .av-page .av-drill-prompt-head { display:flex; justify-content:space-between; align-items:flex-start; gap:16px; padding:18px 20px 12px; border-bottom:1px solid var(--av-line); }
      .av-page .av-drill-prompt-head h2 { margin:2px 0 0; color:var(--av-ink); font:400 26px/1.1 var(--av-serif); }
      .av-page .av-drill-prompt-head p { margin:5px 0 0; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-drill-prompt-body { display:grid; gap:12px; padding:14px 20px; overflow:auto; }
      .av-page .av-drill-prompt-stats { display:flex; flex-wrap:wrap; gap:6px; }
      .av-page .av-drill-prompt-stats span { border:1px solid var(--av-line-2); padding:3px 6px; color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-drill-prompt-stats em { color:var(--av-danger); font:10px var(--av-mono); }
      .av-page .av-drill-prompt-note { border-left:2px solid var(--av-rust); padding:8px 10px; background:rgba(181,86,63,.06); color:var(--av-ink-2); font:11px/1.6 var(--av-sans); }
      .av-page .av-drill-prompt-system summary { cursor:pointer; color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-drill-prompt-system pre,
      .av-page .av-drill-prompt-pre { margin:6px 0 0; padding:10px; max-height:260px; overflow:auto; white-space:pre-wrap; overflow-wrap:anywhere; background:var(--av-bg-soft); border:1px solid var(--av-line); color:var(--av-ink-2); font:10px/1.6 var(--av-mono); }
      .av-page .av-drill-prompt-field { display:grid; gap:6px; }
      .av-page .av-drill-prompt-field > span { color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-drill-prompt-field textarea { width:100%; resize:vertical; background:var(--av-bg-soft); border:1px solid var(--av-line-2); color:var(--av-ink-2); padding:8px 9px; font:11px/1.6 var(--av-mono); outline:none; }
      .av-page .av-drill-prompt-field textarea:focus { border-color:var(--av-line-3); }
      .av-page .av-drill-prompt-context { display:flex; align-items:center; gap:10px; color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-drill-prompt-foot { display:flex; justify-content:space-between; align-items:center; gap:12px; padding:12px 20px 16px; border-top:1px solid var(--av-line); }
      .av-page .av-drill-prompt-foot > span { color:var(--av-faint); font:10px/1.5 var(--av-mono); }
      .av-page .av-af-prompt-row { display:flex; align-items:center; gap:8px; padding:0 13px 8px; }
      .av-page .av-af-prompt-row em { color:var(--av-faint); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-af-prompt-btn { display:inline-flex; align-items:center; gap:6px; height:28px; padding:0 9px; border:1px solid var(--av-line-2); border-radius:2px; background:transparent; color:var(--av-muted); font:10px var(--av-mono); letter-spacing:.04em; cursor:pointer; }
      .av-page .av-af-prompt-btn svg { flex:0 0 auto; }
      .av-page .av-af-prompt-btn:hover { border-color:var(--av-rust); color:var(--av-rust); background:color-mix(in srgb,var(--av-rust-soft) 45%,transparent); }
      .av-page .av-af-prompt-btn:focus-visible { outline:1px solid var(--av-rust); outline-offset:2px; }
      .av-page .av-config-head { display:flex; justify-content:space-between; align-items:flex-start; gap:16px; margin-bottom:16px; }
      .av-page .av-config-head h2 { margin:2px 0 0; color:var(--av-ink); font:400 26px/1.1 var(--av-serif); }
      .av-page .av-config-body { display:grid; gap:16px; }
      .av-page .av-config-foot { display:flex; justify-content:space-between; align-items:center; gap:12px; margin-top:18px; border-top:1px solid var(--av-line); padding-top:12px; }
      .av-page .av-config-foot > span { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-drill-prompt-foot > div, .av-page .av-config-foot > div { display:flex; align-items:center; gap:8px; }
      .av-page .av-config-table-wrap { overflow-x:auto; }
      .av-page .av-config-table { width:100%; min-width:620px; table-layout:fixed; border-collapse:collapse; font:10px var(--av-mono); }
      .av-page .av-config-table th, .av-page .av-config-table td { height:34px; padding:0 6px; border-bottom:1px solid var(--av-line); text-align:center; vertical-align:middle; white-space:nowrap; }
      .av-page .av-config-table th { height:30px; color:var(--av-muted); font-weight:400; letter-spacing:.1em; background:var(--av-panel-2); }
      .av-page .av-config-table th:first-child, .av-page .av-config-table td:first-child { width:20%; padding-left:0; text-align:left; }
      .av-page .av-config-table td { color:var(--av-ink-2); }
      .av-page .av-config-table td b { color:var(--av-ink); font-weight:500; }
      .av-page .av-config-table tbody tr:hover td { background:var(--av-panel-2); }
      .av-page .av-config-dot { display:inline-block; width:8px; height:8px; border-radius:50%; background:var(--av-rust); vertical-align:middle; }
      .av-page .av-config-table td.off .av-config-dot { width:12px; height:1px; border-radius:0; background:var(--av-muted); }
      .av-page .av-config-table caption { caption-side:bottom; padding:10px 0 0; color:var(--av-muted); font:10px/1.6 var(--av-mono); text-align:left; }
      .av-page .av-tag-picker.av-config-tags { margin-top:14px; gap:8px 10px; }
      .av-page .av-config-tags .av-tag-chip { padding:6px 10px; letter-spacing:.02em; }
      .av-page .av-type-chip { border-color:var(--av-rust); color:var(--av-ink); }
      .av-page .av-chip-edit { border:1px dashed var(--av-line-2); background:transparent; color:var(--av-muted); cursor:pointer; font:10px var(--av-mono); }
      .av-page .av-section-head { padding:12px 15px; border-bottom:1px solid var(--av-line); color:var(--av-ink-2); font:400 16px var(--av-serif); }
      .av-page .av-section-head span { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-ep-summary { display:flex; flex-wrap:wrap; gap:20px; padding:11px 15px; border-bottom:1px solid var(--av-line); color:var(--av-muted); font:10px var(--av-mono); letter-spacing:.04em; }
      .av-page .av-ep-summary b { margin-right:4px; color:var(--av-ink); font:400 17px var(--av-serif); letter-spacing:0; }
      .av-page .av-ep-summary .pub b { color:var(--av-amber); }
      .av-page .av-ep-toolbar { display:flex; flex-wrap:wrap; gap:8px; align-items:center; padding:9px 15px; border-bottom:1px solid var(--av-line); background:var(--av-panel-2); }
      .av-page .av-ep-search { display:flex; align-items:center; gap:7px; flex:1 1 250px; min-width:190px; height:29px; padding:0 9px; border:1px solid var(--av-line-2); border-radius:2px; background:var(--av-panel); color:var(--av-faint); }
      .av-page .av-ep-search input { flex:1; min-width:0; border:0; outline:0; background:transparent; color:var(--av-ink); font:inherit; font-size:10px; }
      .av-page .av-ep-search input::placeholder { color:var(--av-faint); }
      .av-page .av-ep-methods, .av-page .av-ep-actions { display:flex; flex-wrap:wrap; gap:4px; }
      .av-page .av-ep-methods button, .av-page .av-ep-actions button { height:27px; padding:0 8px; border:1px solid var(--av-line-2); border-radius:2px; background:transparent; color:var(--av-muted); font:10px var(--av-mono); cursor:pointer; }
      .av-page .av-ep-methods button:hover, .av-page .av-ep-actions button:hover { color:var(--av-ink); border-color:var(--av-line-3); }
      .av-page .av-ep-methods button.on { color:var(--av-rust); border-color:var(--av-rust); }
      .av-page .av-ep-public { height:27px; padding:0 8px; border:1px solid var(--av-line-2); border-radius:2px; background:transparent; color:var(--av-muted); font:10px var(--av-mono); cursor:pointer; }
      .av-page .av-ep-public:hover { color:var(--av-ink); border-color:var(--av-line-3); }
      .av-page .av-ep-public.on { color:var(--av-rust); border-color:var(--av-rust); }
      .av-page .av-ep-actions button.on { color:var(--av-ink); border-color:var(--av-line-3); background:var(--av-panel-3); }
      .av-page .av-ep-group { border-bottom:1px solid var(--av-line); }
      .av-page .av-ep-group:last-of-type { border-bottom:0; }
      .av-page .av-ep-group-head { display:grid; grid-template-columns:13px minmax(0,1fr) auto auto 46px; gap:10px; align-items:center; width:100%; padding:9px 15px; border:0; background:transparent; color:var(--av-muted); text-align:left; cursor:pointer; }
      .av-page .av-ep-group-head:hover, .av-page .av-ep-group.open .av-ep-group-head { background:var(--av-panel-2); }
      .av-page .av-ep-caret { color:var(--av-faint); font-size:10px; }
      .av-page .av-ep-group-title { display:flex; align-items:baseline; gap:7px; min-width:0; }
      .av-page .av-ep-group-label { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-ink); font:400 16px var(--av-serif); letter-spacing:-.01em; }
      .av-page .av-ep-group-code { flex:0 1 auto; max-width:52%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-ep-group-service, .av-page .av-ep-group-methods { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-ep-group-count { justify-self:end; color:var(--av-ink-2); font:10px var(--av-mono); }
      .av-page .av-ep-rows { border-top:1px dashed var(--av-line); }
      .av-page .av-ep-row { display:grid; grid-template-columns:52px minmax(0,1fr) 62px 26px; gap:12px; align-items:center; padding:8px 15px; border-bottom:1px solid var(--av-line); }
      .av-page .av-ep-row:last-child { border-bottom:0; }
      .av-page .av-ep-row:hover { background:var(--av-panel-2); }
      .av-page .av-ep-main { display:flex; flex-direction:column; gap:2px; min-width:0; }
      .av-page .av-ep-main b { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-ink-2); font:400 12.5px var(--av-serif); }
      .av-page .av-ep-main code { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-ep-auth { color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-ep-auth.pub { color:var(--av-amber); }
      .av-page .av-ep-copy { height:24px; border:1px solid transparent; background:transparent; color:var(--av-faint); font:10px var(--av-mono); cursor:pointer; }
      .av-page .av-ep-copy:hover { color:var(--av-ink); border-color:var(--av-line-2); }
      .av-page .av-ep-empty { padding:30px 15px; color:var(--av-faint); font-size:11px; text-align:center; }
      .av-page .av-ep-foot { display:flex; justify-content:space-between; gap:12px; padding:8px 15px; border-top:1px solid var(--av-line); color:var(--av-faint); font:10px var(--av-mono); }
      @media (max-width:1100px) {
        .av-page .av-ep-group-head { grid-template-columns:13px minmax(0,1fr) auto auto 46px; }
        .av-page .av-ep-group-service { display:none; }
      }
      @media (max-width:760px) {
        .av-page .av-ep-group-head { grid-template-columns:13px minmax(0,1fr) auto 44px; }
        .av-page .av-ep-row { grid-template-columns:48px minmax(0,1fr) 26px; }
        .av-page .av-ep-auth { display:none; }
        .av-page .av-ep-group-methods { display:none; }
      }
      .av-page .av-tr { border-bottom:1px solid var(--av-line); padding:9px 15px; color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-tr.head { background:var(--av-panel-2); color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.1em; }
      .av-page .av-tr b { color:var(--av-ink-2); font:10px var(--av-mono); font-weight:400; }
      .av-page .av-kv { background:var(--av-line); border-color:var(--av-line); }
      .av-page .av-kv > div { background:var(--av-panel); padding:11px 15px; }
      .av-page .av-kv span { color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.08em; }
      .av-page .av-kv b { color:var(--av-ink); font:400 17px var(--av-serif); }
      .av-page .av-risk { border-color:var(--av-line); padding:10px 15px; }
      .av-page .av-risk strong { color:var(--av-ink-2); font-size:10px; }
      .av-page .av-risk span { color:var(--av-muted); }
      .av-page .av-collapse { border-color:var(--av-line); }
      .av-page .av-collapse summary { color:var(--av-ink-2); font:10px var(--av-mono); padding:10px 15px; }
      .av-page .av-collapse summary em { color:var(--av-faint); }
      .av-page .av-collapse-body { color:var(--av-muted); padding:0 15px 12px; }
      .av-page .av-analysis-banner { margin:12px 0; padding:12px 14px; border:1px solid var(--av-line-2); border-radius:2px; background:var(--av-panel); }
      .av-page .av-analysis-row { display:flex; align-items:center; gap:9px; color:var(--av-ink-2); font:11px var(--av-mono); }
      .av-page .av-analysis-row b { font-weight:400; }
      .av-page .av-analysis-row em { margin-left:auto; color:var(--av-rust); font-style:normal; }
      .av-page .av-analysis-dot { width:7px; height:7px; border-radius:50%; background:var(--av-rust); animation:av-pulse 1.2s ease-in-out infinite; }
      .av-page .av-analysis-banner .av-progress { margin:9px 0 7px; height:4px; }
      .av-page .av-analysis-banner small { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-analysis-empty { display:flex; flex-direction:column; align-items:center; gap:8px; padding:54px 20px; border:1px solid var(--av-line); border-radius:2px; background:var(--av-panel); color:var(--av-ink-2); }
      .av-page .av-analysis-empty b { font:400 19px var(--av-serif); }
      .av-page .av-analysis-empty p { color:var(--av-muted); font-size:12px; }
      @keyframes av-pulse { 0%,100% { opacity:.35; } 50% { opacity:1; } }
      .av-page .av-progress { background:var(--av-line); border-radius:0; height:3px; }
      .av-page .av-progress i { background:var(--av-rust); }
      .av-page .av-method { font:10px var(--av-mono); color:var(--av-sage); }
      .av-page .av-method.POST { color:var(--av-amber); }
      .av-page .av-method.DELETE { color:var(--av-danger); }
      .av-page .av-impact-head, .av-page .av-compare-head { border-color:var(--av-line); background:var(--av-panel-2); font:10px var(--av-mono); }
      .av-page .av-impact-body { background:var(--av-line); }
      .av-page .av-impact-body > div { background:var(--av-panel); }
      .av-page .av-compare-selects { border-bottom:1px solid var(--av-line); }
      .av-page .av-compare-kpis { background:var(--av-line); }
      .av-page .av-compare-kpis > div { background:var(--av-panel); }
      .av-page .av-change.add { color:var(--av-sage); }
      .av-page .av-change.del { color:var(--av-danger); }
      .av-page .av-wf { display:flex; flex-direction:column; gap:14px; }
      .av-page .av-wf-head { display:flex; align-items:flex-start; justify-content:space-between; gap:24px; padding:18px 20px; border:1px solid var(--av-line); border-radius:2px; background:linear-gradient(110deg,var(--av-panel),var(--av-panel-2)); }
      .av-page .av-wf-head h2 { margin:5px 0 7px; color:var(--av-ink); font:400 30px/1.12 var(--av-serif); letter-spacing:-.03em; }
      .av-page .av-wf-head p { max-width:760px; margin:0; color:var(--av-muted); font-size:11px; line-height:1.75; }
      .av-page .av-wf-actions { display:flex; flex-wrap:wrap; gap:7px; flex:0 0 auto; }
      .av-page .av-wf-kpis { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); border:1px solid var(--av-line); background:var(--av-panel); }
      .av-page .av-wf-kpi { min-width:0; padding:12px 14px; border-right:1px solid var(--av-line); }
      .av-page .av-wf-kpi:last-child { border-right:0; }
      .av-page .av-wf-kpi span { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.08em; text-transform:uppercase; }
      .av-page .av-wf-kpi b { display:block; margin-top:4px; color:var(--av-ink); font:400 25px/1 var(--av-serif); }
      .av-page .av-wf-kpi em { display:block; margin-top:5px; color:var(--av-sage); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-wf-kpi em.down { color:var(--av-danger); }
      .av-page .av-wf-phases { display:grid; grid-auto-flow:column; grid-auto-columns:1fr; border:1px solid var(--av-line); background:var(--av-panel); }
      .av-page .av-wf-phase { position:relative; padding:10px 12px 12px; border-right:1px solid var(--av-line); overflow:hidden; }
      .av-page .av-wf-phase:last-child { border-right:0; }
      .av-page .av-wf-phase span { display:block; color:var(--av-muted); font:10px var(--av-mono); letter-spacing:.08em; text-transform:uppercase; }
      .av-page .av-wf-phase b { display:block; margin-top:4px; color:var(--av-ink); font:400 21px var(--av-serif); }
      .av-page .av-wf-phase i { position:absolute; left:0; bottom:0; height:2px; background:var(--av-rust); }
      .av-page .av-wf-layout { display:grid; grid-template-columns:minmax(0,1fr) 310px; gap:14px; align-items:start; }
      .av-page .av-wf-main { min-width:0; }
      .av-page .av-wf-list { display:flex; flex-direction:column; }
      .av-page .av-wf-group { border:1px solid var(--av-line); background:var(--av-panel); }
      .av-page .av-wf-group + .av-wf-group { margin-top:12px; }
      .av-page .av-wf-group-invalid { border-color:rgba(217,168,78,.35); }
      .av-page .av-wf-group-head { display:flex; align-items:center; justify-content:space-between; padding:9px 14px; border-bottom:1px solid var(--av-line); background:var(--av-panel-2); }
      .av-page .av-wf-group-head b { color:var(--av-ink-2); font:400 15px var(--av-serif); }
      .av-page .av-wf-group-head span { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-group-note { margin:0; padding:8px 14px; border-bottom:1px solid var(--av-line); background:rgba(217,168,78,.08); color:var(--av-amber); font:10px var(--av-mono); line-height:1.6; }
      .av-page .av-wf-change { padding:13px 15px 12px; border-bottom:1px solid var(--av-line); cursor:pointer; }
      .av-page .av-wf-change:last-child { border-bottom:0; }
      .av-page .av-wf-change:hover { background:var(--av-panel-2); }
      .av-page .av-wf-change:focus-visible { outline:1px solid var(--av-rust); outline-offset:-2px; }
      .av-page .av-wf-change.invalid { border-left:2px solid var(--av-amber); }
      .av-page .av-wf-change-top { display:grid; grid-template-columns:auto minmax(0,1fr) auto; gap:10px; align-items:center; }
      .av-page .av-wf-tags { display:flex; align-items:center; gap:5px; }
      .av-page .av-wf-kind { padding:2px 5px; border:1px solid var(--av-line-2); color:var(--av-rust); font:10px var(--av-mono); letter-spacing:.05em; }
      .av-page .av-wf-change-top b { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-ink); font:400 13px var(--av-sans); }
      .av-page .av-wf-change-top em { color:var(--av-faint); font:10px var(--av-mono); font-style:normal; white-space:nowrap; }
      .av-page .av-wf-change-summary { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; margin:7px 0 0; color:var(--av-muted); font-size:10.5px; line-height:1.65; }
      .av-page .av-wf-change-meta { display:flex; flex-wrap:wrap; gap:5px 14px; margin-top:7px; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-progress { position:relative; height:3px; margin-top:9px; background:var(--av-line); }
      .av-page .av-wf-progress i { display:block; height:100%; background:var(--av-rust); }
      .av-page .av-wf-progress span { position:absolute; right:0; top:-14px; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-artifacts { display:flex; flex-wrap:wrap; gap:4px; margin-top:9px; }
      .av-page .av-wf-artifacts span { padding:2px 5px; border:1px solid var(--av-line-2); color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-wf-archive { margin-top:12px; border:1px solid var(--av-line); background:var(--av-panel); }
      .av-page .av-wf-archive > summary { display:flex; align-items:center; justify-content:space-between; padding:10px 14px; cursor:pointer; list-style:none; background:var(--av-panel-2); }
      .av-page .av-wf-archive > summary::-webkit-details-marker { display:none; }
      .av-page .av-wf-archive > summary b { color:var(--av-ink-2); font:400 15px var(--av-serif); }
      .av-page .av-wf-archive > summary span { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-archive .av-wf-group { border:0; border-top:1px solid var(--av-line); }
      .av-page .av-wf-side { display:flex; flex-direction:column; gap:10px; min-width:0; }
      .av-page .av-wf-side-card { padding:13px 14px; border:1px solid var(--av-line); background:var(--av-panel); }
      .av-page .av-wf-side-head { display:flex; align-items:baseline; justify-content:space-between; gap:8px; margin-bottom:10px; }
      .av-page .av-wf-side-head b { color:var(--av-ink-2); font:400 15px var(--av-serif); }
      .av-page .av-wf-side-head span { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-months { display:grid; grid-template-columns:repeat(6,1fr); gap:5px; align-items:end; height:92px; }
      .av-page .av-wf-month { display:flex; flex-direction:column; align-items:center; gap:4px; min-width:0; height:100%; }
      .av-page .av-wf-month-bars { display:flex; align-items:flex-end; gap:2px; width:100%; height:58px; border-bottom:1px solid var(--av-line); }
      .av-page .av-wf-month-bars i { display:block; flex:1; min-height:3px; background:var(--av-line-2); }
      .av-page .av-wf-month-bars i.started { background:var(--av-rust); }
      .av-page .av-wf-month-bars i.completed { background:var(--av-sage); }
      .av-page .av-wf-month span { color:var(--av-muted); font:10px var(--av-mono); white-space:nowrap; }
      .av-page .av-wf-month em { color:var(--av-faint); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-wf-legend { display:flex; gap:12px; margin-top:8px; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-legend span { display:flex; align-items:center; gap:4px; }
      .av-page .av-wf-legend i { width:5px; height:5px; background:var(--av-rust); }
      .av-page .av-wf-legend i.completed { background:var(--av-sage); }
      .av-page .av-wf-recent { display:flex; flex-direction:column; gap:3px; width:100%; padding:7px 0; border:0; border-bottom:1px solid var(--av-line); background:transparent; text-align:left; cursor:pointer; }
      .av-page .av-wf-recent:last-child { border-bottom:0; }
      .av-page .av-wf-recent:hover span { color:var(--av-ink); }
      .av-page .av-wf-recent span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-ink-2); font:11px var(--av-sans); }
      .av-page .av-wf-recent em { color:var(--av-faint); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-wf-dist { display:grid; grid-template-columns:72px minmax(0,1fr) 20px; gap:7px; align-items:center; padding:4px 0; color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-wf-dist i { display:block; height:3px; background:var(--av-line); }
      .av-page .av-wf-dist u { display:block; height:100%; background:var(--av-rust); text-decoration:none; }
      .av-page .av-wf-dist em { color:var(--av-faint); font-style:normal; text-align:right; }
      .av-page .av-wf-guide-card { display:flex; flex-direction:column; gap:4px; padding:14px; border:1px solid var(--av-line-2); background:var(--av-rust-soft); text-align:left; cursor:pointer; }
      .av-page .av-wf-guide-card b { color:var(--av-ink); font:400 18px var(--av-serif); }
      .av-page .av-wf-guide-card p { margin:2px 0 4px; color:var(--av-muted); font-size:10px; line-height:1.6; }
      .av-page .av-wf-guide-card em { color:var(--av-rust); font:10px var(--av-mono); font-style:normal; letter-spacing:.05em; }
      .av-page .av-wf-guide-card:focus-visible { outline:1px solid var(--av-rust); outline-offset:2px; }
      .av-page .av-wf-state { display:flex; flex-direction:column; align-items:center; gap:8px; padding:48px 20px; border:1px solid var(--av-line); background:var(--av-panel); text-align:center; }
      .av-page .av-wf-state b { color:var(--av-ink-2); font:400 20px var(--av-serif); }
      .av-page .av-wf-state p { max-width:520px; margin:0; color:var(--av-muted); font-size:11px; line-height:1.7; }
      .av-page .av-wf-state.error { border-color:rgba(226,102,74,.35); }
      .av-page .av-wf-state.error p { color:var(--av-danger); }
      .av-page .av-wf-side-empty { margin:4px 0; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-side-note { margin:8px 0 0; color:var(--av-faint); font:10px var(--av-mono); line-height:1.6; }
      .av-page .av-wf-drawer-scrim { position:fixed; inset:0; z-index:90; background:rgba(5,7,4,.62); backdrop-filter:blur(2px); }
      .av-page .av-wf-drawer { position:fixed; top:0; right:0; bottom:0; z-index:91; display:flex; flex-direction:column; width:min(680px,94vw); border-left:1px solid var(--av-line-2); background:var(--av-bg); box-shadow:-30px 0 80px rgba(0,0,0,.35); }
      .av-page .av-wf-drawer-head { display:flex; align-items:flex-start; justify-content:space-between; gap:14px; padding:18px 20px 14px; border-bottom:1px solid var(--av-line); background:var(--av-panel); }
      .av-page .av-wf-drawer-kicker { color:var(--av-rust); font:10px var(--av-mono); letter-spacing:.12em; }
      .av-page .av-wf-drawer-head h2 { margin:5px 0 0; color:var(--av-ink); font:400 25px/1.15 var(--av-serif); letter-spacing:-.02em; }
      .av-page .av-wf-drawer-updated { margin:6px 0 0; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-drawer-close { width:28px; height:28px; border:1px solid var(--av-line-2); background:transparent; color:var(--av-muted); cursor:pointer; font-size:17px; line-height:1; }
      .av-page .av-wf-drawer-close:hover { color:var(--av-ink); border-color:var(--av-line-3); }
      .av-page .av-wf-drawer-body { flex:1; overflow-y:auto; padding:18px 20px 40px; scroll-behavior:smooth; }
      .av-page .av-wf-detail-meta { display:flex; flex-wrap:wrap; gap:5px 16px; padding:9px 11px; border:1px solid var(--av-line); background:var(--av-panel); color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-detail-meta b { color:var(--av-ink-2); font-weight:400; }
      .av-page .av-wf-detail-summary { color:var(--av-ink-2); font-size:12px; line-height:1.75; }
      .av-page .av-wf-detail-section { margin-top:18px; }
      .av-page .av-wf-detail-section h3 { margin:0 0 8px; color:var(--av-muted); font:10px var(--av-mono); letter-spacing:.1em; text-transform:uppercase; }
      .av-page .av-wf-acceptance { border:1px solid var(--av-line); }
      .av-page .av-wf-acceptance-row { display:grid; grid-template-columns:34px minmax(0,1fr) 64px; gap:8px; padding:8px 10px; border-bottom:1px solid var(--av-line); align-items:start; }
      .av-page .av-wf-acceptance-row:last-child { border-bottom:0; }
      .av-page .av-wf-acceptance-row b { color:var(--av-rust); font:10px var(--av-mono); }
      .av-page .av-wf-acceptance-main { display:flex; flex-direction:column; gap:3px; min-width:0; }
      .av-page .av-wf-acceptance-main span { color:var(--av-ink-2); font-size:11px; line-height:1.6; }
      .av-page .av-wf-acceptance-reason { color:var(--av-muted); font:10px var(--av-sans); font-style:normal; line-height:1.55; }
      .av-page .av-wf-acceptance-source { color:var(--av-faint); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-wf-acceptance-row em.av-wf-acceptance-result { color:var(--av-faint); font:10px var(--av-mono); font-style:normal; text-align:right; }
      .av-page .av-wf-acceptance-row.passed .av-wf-acceptance-result { color:var(--av-sage); }
      .av-page .av-wf-acceptance-row.failed .av-wf-acceptance-result, .av-page .av-wf-acceptance-row.blocked .av-wf-acceptance-result { color:var(--av-danger); }
      .av-page .av-wf-truncated { margin:0 10px 8px; padding:5px 8px; border-left:2px solid var(--av-amber); background:rgba(217,168,78,.08); color:var(--av-amber); font:10px var(--av-mono); line-height:1.6; }
      .av-page .av-wf-guide-summary { margin-top:14px; padding:12px 14px; border:1px solid var(--av-line); background:var(--av-panel); }
      .av-page .av-wf-guide-summary h3 { margin:0 0 6px; color:var(--av-muted); font:10px var(--av-mono); letter-spacing:.1em; text-transform:uppercase; }
      .av-page .av-wf-guide-summary p { margin:0 0 7px; color:var(--av-muted); font-size:11px; line-height:1.7; }
      .av-page .av-wf-guide-summary p:last-child { margin-bottom:0; }
      .av-page .av-wf-artifact { border:1px solid var(--av-line); border-bottom:0; background:var(--av-panel); }
      .av-page .av-wf-artifact:last-child { border-bottom:1px solid var(--av-line); }
      .av-page .av-wf-artifact > summary { display:flex; align-items:baseline; justify-content:space-between; gap:10px; padding:8px 10px; cursor:pointer; list-style:none; }
      .av-page .av-wf-artifact > summary::-webkit-details-marker { display:none; }
      .av-page .av-wf-artifact > summary b { color:var(--av-ink-2); font:400 11px var(--av-sans); }
      .av-page .av-wf-artifact > summary span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-artifact > div, .av-page .av-wf-artifact > .av-md { padding:0 10px 10px; }
      .av-page .av-wf-artifact .av-md { color:var(--av-muted); font-size:11px; line-height:1.7; }
      .av-page .av-wf-artifact .av-md h1, .av-page .av-wf-artifact .av-md h2, .av-page .av-wf-artifact .av-md h3, .av-page .av-wf-artifact .av-md h4 { color:var(--av-ink-2); font-family:var(--av-serif); font-weight:400; }
      .av-page .av-wf-child { display:flex; gap:8px; align-items:baseline; padding:6px 0; border-bottom:1px solid var(--av-line); color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-wf-child b { color:var(--av-ink-2); font-weight:400; }
      .av-page .av-wf-child em { margin-left:auto; color:var(--av-faint); font-style:normal; }
      .av-page .av-wf-blocker, .av-page .av-wf-warning { margin:0 0 5px; padding:6px 8px; border-left:2px solid var(--av-amber); background:var(--av-panel); color:var(--av-muted); font-size:10px; line-height:1.6; }
      .av-page .av-wf-blocker-ids { margin-left:6px; color:var(--av-amber); font:10px var(--av-mono); }
      .av-page .av-wf-warning { border-left-color:var(--av-danger); }
      @media (max-width:1000px) { .av-page .av-wf-layout { grid-template-columns:1fr; } .av-page .av-wf-side { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); } }
      @media (max-width:760px) { .av-page .av-wf-head { flex-direction:column; } .av-page .av-wf-kpis { grid-template-columns:repeat(2,1fr); } .av-page .av-wf-kpi { border-bottom:1px solid var(--av-line); } .av-page .av-wf-phases { grid-auto-flow:row; grid-auto-columns:auto; grid-template-columns:repeat(2,1fr); } .av-page .av-wf-side { grid-template-columns:1fr; } .av-page .av-wf-change-top { grid-template-columns:1fr; gap:5px; } .av-page .av-wf-drawer { width:100vw; } }
      .av-page .av-wf-shell { display:flex; flex-direction:column; gap:14px; }
      .av-page .av-wf-top { display:flex; align-items:flex-start; justify-content:space-between; gap:24px; padding:2px 0 4px; }
      .av-page .av-wf-top h2 { margin:5px 0 6px; color:var(--av-ink); font:400 30px/1.1 var(--av-serif); letter-spacing:-.03em; }
      .av-page .av-wf-top p { max-width:720px; margin:0; color:var(--av-muted); font-size:11px; line-height:1.7; }
      .av-page .av-wf-stats { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:10px; }
      .av-page .av-wf-stat { min-width:0; padding:13px 15px 12px; border:1px solid var(--av-line); border-radius:2px; background:var(--av-panel); }
      .av-page .av-wf-stat-top { display:flex; align-items:flex-start; justify-content:space-between; gap:8px; }
      .av-page .av-wf-stat-top span { color:var(--av-muted); font:10px var(--av-mono); letter-spacing:.08em; text-transform:uppercase; }
      .av-page .av-wf-stat-top i { display:grid; place-items:center; width:24px; height:24px; border:1px solid var(--av-line-2); border-radius:50%; color:var(--av-rust); font-style:normal; font-size:11px; }
      .av-page .av-wf-stat b { display:block; margin-top:6px; color:var(--av-ink); font:400 30px/1 var(--av-serif); letter-spacing:-.02em; }
      .av-page .av-wf-stat-foot { display:flex; align-items:center; gap:7px; margin-top:8px; min-width:0; }
      .av-page .av-wf-stat-foot em { flex:0 0 auto; padding:2px 6px; border:1px solid var(--av-line-2); border-radius:1px; color:var(--av-sage); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-wf-stat-foot small { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-stat.teal .av-wf-stat-top i { color:var(--av-sage); }
      .av-page .av-wf-stat.amber .av-wf-stat-top i { color:var(--av-amber); }
      .av-page .av-wf-stat.violet .av-wf-stat-top i { color:var(--av-amber); }
      .av-page .av-wf-stat.danger .av-wf-stat-top i { color:var(--av-danger); }
      .av-page .av-wf-stat.danger .av-wf-stat-foot em { color:var(--av-danger); }
      .av-page .av-wf-grid { display:grid; grid-template-columns:276px minmax(0,1fr) 292px; gap:12px; align-items:start; }
      .av-page .av-wf-explorer, .av-page .av-wf-detail, .av-page .av-wf-rail { min-width:0; }
      .av-page .av-wf-explorer { border:1px solid var(--av-line); background:var(--av-panel); }
      .av-page .av-wf-explorer-head { display:flex; align-items:center; justify-content:space-between; padding:12px 13px 10px; border-bottom:1px solid var(--av-line); }
      .av-page .av-wf-explorer-head b { color:var(--av-ink-2); font:400 16px var(--av-serif); }
      .av-page .av-wf-explorer-head span { display:grid; place-items:center; min-width:20px; height:20px; padding:0 5px; border-radius:10px; background:var(--av-rust-soft); color:var(--av-rust); font:10px var(--av-mono); }
      .av-page .av-wf-filter { display:grid; grid-template-columns:repeat(3,1fr); border-bottom:1px solid var(--av-line); }
      .av-page .av-wf-filter-tab { display:flex; align-items:center; justify-content:center; gap:4px; padding:8px 4px; border:0; border-bottom:2px solid transparent; background:transparent; color:var(--av-faint); font:10px var(--av-mono); cursor:pointer; }
      .av-page .av-wf-filter-tab.on { color:var(--av-ink); border-bottom-color:var(--av-rust); }
      .av-page .av-wf-filter-tab span { color:var(--av-faint); font-size:10px; }
      .av-page .av-wf-list { max-height:calc(100vh - 330px); overflow-y:auto; }
      .av-page .av-wf-list-empty { padding:22px 14px; color:var(--av-faint); font:10px var(--av-mono); text-align:center; }
      .av-page .av-wf-item { display:block; width:100%; padding:11px 12px; border:0; border-bottom:1px solid var(--av-line); background:transparent; text-align:left; cursor:pointer; }
      .av-page .av-wf-item:hover { background:var(--av-panel-2); }
      .av-page .av-wf-item.on { background:var(--av-panel-2); box-shadow:inset 2px 0 var(--av-rust); }
      .av-page .av-wf-item.invalid { box-shadow:inset 2px 0 var(--av-danger); }
      .av-page .av-wf-item-top { display:flex; align-items:flex-start; justify-content:space-between; gap:7px; }
      .av-page .av-wf-item-top b { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-ink-2); font:400 11px var(--av-sans); }
      .av-page .av-wf-item-top .av-tag { flex:0 0 auto; }
      .av-page .av-wf-item-meta { display:flex; justify-content:space-between; gap:6px; margin-top:5px; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-item-meta em { font-style:normal; }
      .av-page .av-wf-item-bar { height:2px; margin-top:8px; background:var(--av-line); }
      .av-page .av-wf-item-bar i { display:block; height:100%; background:var(--av-sage); }
      .av-page .av-wf-item-invalid .av-wf-item-bar i { background:var(--av-danger); }
      .av-page .av-wf-item-foot { display:flex; justify-content:space-between; margin-top:5px; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-item-foot strong { color:var(--av-muted); font-weight:400; }
      .av-page .av-wf-detail { display:flex; flex-direction:column; gap:10px; }
      .av-page .av-wf-detail-head { padding:2px 0 8px; border-bottom:1px solid var(--av-line); }
      .av-page .av-wf-card { border:1px solid var(--av-line); background:var(--av-panel); }
      .av-page .av-wf-head-meta { margin-top:4px; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-card-head { display:flex; align-items:baseline; justify-content:space-between; gap:10px; padding:11px 14px; border-bottom:1px solid var(--av-line); }
      .av-page .av-wf-card-head b { color:var(--av-ink-2); font:400 16px var(--av-serif); }
      .av-page .av-wf-card-head > span { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-lifecycle { padding-bottom:6px; }
      .av-page .av-wf-stepper { display:flex; position:relative; margin:16px 10px 8px; }
      .av-page .av-wf-stepper::before { content:""; position:absolute; left:9%; right:9%; top:11px; height:1px; background:var(--av-line-2); }
      .av-page .av-wf-stepper-fill { position:absolute; left:9%; top:11px; height:1px; background:var(--av-sage); }
      .av-page .av-wf-step { position:relative; z-index:1; display:flex; flex:1; flex-direction:column; align-items:center; gap:6px; min-width:0; }
      .av-page .av-wf-step i { display:grid; place-items:center; width:23px; height:23px; border:1px solid var(--av-line-2); border-radius:50%; background:var(--av-panel); color:var(--av-faint); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-wf-step b { color:var(--av-faint); font:10px var(--av-mono); font-weight:400; }
      .av-page .av-wf-step em { color:var(--av-rust); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-wf-step.done i { border-color:var(--av-sage); background:var(--av-sage); color:var(--av-bg); }
      .av-page .av-wf-step.done b { color:var(--av-muted); }
      .av-page .av-wf-step.active i { border-color:var(--av-rust); color:var(--av-rust); box-shadow:0 0 0 3px var(--av-rust-soft); }
      .av-page .av-wf-step.active b { color:var(--av-ink); }
      .av-page .av-wf-step-note { margin:0 14px 8px; color:var(--av-faint); font:10px var(--av-mono); text-align:center; }
      .av-page .av-wf-artifact-list { padding:3px 14px 8px; }
      .av-page .av-wf-artifact-row { display:grid; grid-template-columns:10px minmax(0,1fr) 120px 14px; gap:8px; align-items:center; width:100%; padding:8px 0; border:0; border-bottom:1px solid var(--av-line); background:transparent; text-align:left; cursor:pointer; }
      .av-page .av-wf-artifact-row:last-child { border-bottom:0; }
      .av-page .av-wf-artifact-row:hover b { color:var(--av-ink); }
      .av-page .av-wf-artifact-row.disabled { cursor:default; opacity:.55; }
      .av-page .av-wf-artifact-dot { width:5px; height:5px; border-radius:50%; background:var(--av-rust); }
      .av-page .av-wf-artifact-row b { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-ink-2); font:400 10px var(--av-sans); }
      .av-page .av-wf-artifact-row em { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-faint); font:10px var(--av-mono); font-style:normal; text-align:right; }
      .av-page .av-wf-artifact-row i { color:var(--av-faint); font-style:normal; }
      .av-page .av-wf-two { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
      .av-page .av-wf-kv { display:grid; grid-template-columns:1fr auto; gap:6px 10px; padding:10px 14px; }
      .av-page .av-wf-kv span { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-kv b { max-width:170px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-ink-2); font:10px var(--av-mono); font-weight:400; text-align:right; }
      .av-page .av-wf-card-note { margin:0; padding:0 14px 11px; color:var(--av-faint); font-size:10px; line-height:1.6; }
      .av-page .av-wf-scope-stats { display:grid; grid-template-columns:repeat(3,1fr); gap:1px; margin:10px 14px 8px; background:var(--av-line); }
      .av-page .av-wf-scope-stats > div { padding:8px 4px; background:var(--av-panel-2); text-align:center; }
      .av-page .av-wf-scope-stats b { display:block; color:var(--av-ink); font:400 20px var(--av-serif); }
      .av-page .av-wf-scope-stats span { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-capabilities { padding:0 14px 12px; }
      .av-page .av-wf-capabilities > span { display:flex; align-items:center; justify-content:space-between; gap:6px; padding:5px 7px; margin-top:3px; border:1px solid var(--av-line); color:var(--av-ink-2); font:10px var(--av-mono); }
      .av-page .av-wf-capabilities em { color:var(--av-faint); font-style:normal; }
      .av-page .av-wf-accept-pill { padding:2px 7px; border:1px solid var(--av-line-2); color:var(--av-amber); font:10px var(--av-mono); }
      .av-page .av-wf-accept-pill.done { color:var(--av-sage); border-color:rgba(174,194,116,.35); }
      .av-page .av-wf-accept-bar { height:4px; margin:12px 14px 0; background:var(--av-line); }
      .av-page .av-wf-accept-bar i { display:block; height:100%; background:var(--av-sage); }
      .av-page .av-wf-accept-stats { display:grid; grid-template-columns:repeat(4,1fr); margin:10px 14px 4px; border:1px solid var(--av-line); }
      .av-page .av-wf-accept-stats > div { padding:7px; border-right:1px solid var(--av-line); text-align:center; }
      .av-page .av-wf-accept-stats > div:last-child { border-right:0; }
      .av-page .av-wf-accept-stats b { display:block; color:var(--av-ink); font:400 19px var(--av-serif); }
      .av-page .av-wf-accept-stats span { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-accept-list { padding:5px 14px 10px; }
      .av-page .av-wf-accept-item { margin-top:7px; padding:9px 10px; border:1px solid var(--av-line); border-left:2px solid var(--av-line-2); background:var(--av-panel-2); }
      .av-page .av-wf-accept-item.passed { border-left-color:var(--av-sage); }
      .av-page .av-wf-accept-item.failed { border-left-color:var(--av-danger); }
      .av-page .av-wf-accept-item.blocked { border-left-color:var(--av-amber); }
      .av-page .av-wf-accept-head { display:flex; align-items:center; gap:7px; }
      .av-page .av-wf-accept-head b { color:var(--av-rust); font:10px var(--av-mono); }
      .av-page .av-wf-accept-head span { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-accept-head em { margin-left:auto; color:var(--av-sage); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-wf-accept-item.failed .av-wf-accept-head em { color:var(--av-danger); }
      .av-page .av-wf-accept-item.blocked .av-wf-accept-head em { color:var(--av-amber); }
      .av-page .av-wf-accept-item p { margin:5px 0 0; color:var(--av-muted); font-size:10px; line-height:1.6; }
      .av-page .av-wf-accept-item small { display:block; margin-top:4px; color:var(--av-faint); font-size:10px; }
      .av-page .av-wf-checks { padding:0 14px 12px; }
      .av-page .av-wf-check { display:flex; align-items:baseline; gap:7px; padding:6px 0; border-bottom:1px solid var(--av-line); color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-wf-check:last-child { border-bottom:0; }
      .av-page .av-wf-check span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .av-page .av-wf-check em { margin-left:auto; color:var(--av-sage); font-style:normal; }
      .av-page .av-wf-check em.failed { color:var(--av-danger); }
      .av-page .av-wf-check small { display:none; }
      .av-page .av-wf-item.invalid .av-wf-item-bar i { background: var(--av-danger); }
      .av-page .av-wf-verification { border-top:1px solid var(--av-line); }
      .av-page .av-wf-verification summary { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 14px; cursor:pointer; list-style:none; color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-wf-verification summary::-webkit-details-marker { display:none; }
      .av-page .av-wf-verification summary em { color:var(--av-faint); font-style:normal; }
      .av-page .av-wf-verification .av-md { max-height:300px; overflow:auto; padding:0 14px 12px; }
      .av-page .av-wf-card-empty { margin:0; padding:14px; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-warning { margin:0 14px 8px; padding:6px 8px; border-left:2px solid var(--av-danger); background:var(--av-panel-2); color:var(--av-muted); font-size:10px; line-height:1.6; }
      .av-page .av-wf-rail { display:flex; flex-direction:column; gap:10px; }
      .av-page .av-wf-rail-card { border:1px solid var(--av-line); background:var(--av-panel); }
      .av-page .av-wf-rail-head { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:10px 12px; border-bottom:1px solid var(--av-line); }
      .av-page .av-wf-rail-head b { color:var(--av-ink-2); font:400 15px var(--av-serif); }
      .av-page .av-wf-rail-head span { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-rail-head span.warn { color:var(--av-amber); }
      .av-page .av-wf-rail-head span.ok { color:var(--av-sage); }
      .av-page .av-wf-rail-kv { display:grid; grid-template-columns:1fr auto; gap:7px 10px; padding:10px 12px; }
      .av-page .av-wf-rail-kv span { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-rail-kv b { max-width:150px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-ink-2); font:10px var(--av-mono); font-weight:400; text-align:right; }
      .av-page .av-wf-rail-note, .av-page .av-wf-rail-empty { margin:0; padding:9px 12px; color:var(--av-muted); font-size:10px; line-height:1.6; }
      .av-page .av-wf-rail-empty { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-drawer-sub { margin:5px 0 0; color:var(--av-faint); font:10px var(--av-mono); }
      @media (max-width:1200px) { .av-page .av-wf-grid { grid-template-columns:236px minmax(0,1fr) 260px; } .av-page .av-wf-stats { gap:7px; } }
      @media (max-width:900px) { .av-page .av-wf-grid { grid-template-columns:220px minmax(0,1fr); } .av-page .av-wf-rail { grid-column:1/-1; display:grid; grid-template-columns:repeat(3,1fr); } .av-page .av-wf-stats { grid-template-columns:repeat(3,1fr); } }
      @media (max-width:760px) { .av-page .av-wf-top { flex-direction:column; } .av-page .av-wf-stats { grid-template-columns:repeat(2,1fr); } .av-page .av-wf-grid { grid-template-columns:1fr; } .av-page .av-wf-list { max-height:320px; } .av-page .av-wf-rail { grid-template-columns:1fr; } .av-page .av-wf-two { grid-template-columns:1fr; } .av-page .av-wf-artifact-row { grid-template-columns:10px minmax(0,1fr) 14px; } .av-page .av-wf-artifact-row em { display:none; } }
      .av-page .av-wf-detail-head h3 { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; white-space:normal; font-size:22px; line-height:1.18; }
      .av-page .av-wf-card-head { padding:9px 12px; }
      .av-page .av-wf-card-head b { font-size:14px; }
      .av-page .av-wf-kv { padding:8px 12px; gap:5px 10px; }
      .av-page .av-wf-stepper { margin:10px 8px 6px; }
      .av-page .av-wf-step { gap:4px; }
      .av-page .av-wf-step i { width:20px; height:20px; }
      .av-page .av-wf-step-note { margin-bottom:7px; }
      .av-page .av-wf-artifact-list { padding:2px 12px 6px; }
      .av-page .av-wf-artifact-row { padding:6px 0; }
      .av-page .av-wf-item { padding:9px 11px; }
      .av-page .av-wf-item-top b { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; white-space:normal; line-height:1.35; }
      .av-page .av-wf-accept-list { max-height:360px; overflow-y:auto; padding:4px 12px 8px; }
      .av-page .av-wf-accept-item { padding:7px 9px; margin-top:5px; }
      .av-page .av-wf-accept-item p { display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden; margin-top:4px; font-size:10px; line-height:1.5; }
      .av-page .av-wf-accept-stats { margin:8px 12px 3px; }
      .av-page .av-wf-accept-stats > div { padding:5px; }
      .av-page .av-wf-accept-stats b { font-size:17px; }
      .av-page .av-wf-accept-bar { margin:9px 12px 0; }
      .av-page .av-wf-card-note { padding:0 12px 9px; }
      .av-page .av-wf-verification .av-md { max-height:240px; }
      .av-page .av-wf-verification-report { border-top:1px solid var(--av-line); padding:10px 14px 16px; }
      .av-page .av-wf-report-label { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:6px; color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-wf-report-label em { color:var(--av-faint); font-style:normal; }
      .av-page .av-wf-verification-report .av-md { color:var(--av-muted); font-size:10.5px; line-height:1.7; }
      .av-page .av-wf-verification-report .av-md h1, .av-page .av-wf-verification-report .av-md h2, .av-page .av-wf-verification-report .av-md h3, .av-page .av-wf-verification-report .av-md h4 { color:var(--av-ink-2); font-family:var(--av-serif); font-weight:400; }

      .av-page .av-wf-list { max-height:calc(100vh - 360px); }
      @media (max-width:1200px) { .av-page .av-wf-grid { grid-template-columns:220px minmax(0,1fr) 250px; } }
      @media (max-width:1080px) { .av-page .av-wf-grid { grid-template-columns:210px minmax(0,1fr) 238px; } }
      .av-page .av-wf-grid { grid-template-columns:260px minmax(0,1fr) 350px; }
      .av-page .av-wf-life-foot { display:flex; align-items:center; justify-content:space-between; gap:8px; margin:0 12px 10px; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-life-foot em { color:var(--av-sage); font-style:normal; }
      .av-page .av-wf-history { padding:6px 12px 10px; }
      .av-page .av-wf-history-row { display:grid; grid-template-columns:12px minmax(0,1fr) auto; gap:6px; align-items:baseline; padding:5px 0; border-bottom:1px solid var(--av-line); color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-wf-history-row:last-child { border-bottom:0; }
      .av-page .av-wf-history-row i { color:var(--av-rust); font-style:normal; font-size:10px; }
      .av-page .av-wf-history-row b { color:var(--av-faint); font-weight:400; text-align:right; }
      @media (max-width:1280px) { .av-page .av-wf-grid { grid-template-columns:240px minmax(0,1fr) 330px; } }
      @media (max-width:1080px) { .av-page .av-wf-grid { grid-template-columns:220px minmax(0,1fr) 310px; } }
      @media (max-width:960px) { .av-page .av-wf-grid { grid-template-columns:220px minmax(0,1fr); } .av-page .av-wf-rail { grid-column:1/-1; display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); } }
      @media (max-width:900px) { .av-page .av-wf-grid { grid-template-columns:1fr; } .av-page .av-wf-rail { grid-template-columns:1fr; } }
      .av-page .av-wf-lifecycle { padding-bottom:0; }
      .av-page .av-wf-lifecycle .av-wf-card-head { padding:14px 16px; }
      .av-page .av-wf-lifecycle .av-wf-card-head b { color:var(--av-ink); font:700 18px var(--av-sans); }
      .av-page .av-wf-archive-pill { padding:5px 12px; border-radius:999px; background:#eef2f7; color:#566274; font:10px var(--av-sans); }
      .av-page .av-wf-stage-pill { padding:5px 10px; border-radius:999px; background:rgba(37,99,235,.08); color:#2563eb; font:10px var(--av-sans); }
      .av-page .av-wf-lifecycle .av-wf-stepper { margin:22px 24px 8px; }
      .av-page .av-wf-lifecycle .av-wf-stepper::before { left:10%; right:10%; top:21px; height:2px; background:#dbe3ee; }
      .av-page .av-wf-lifecycle .av-wf-stepper-fill { left:10%; top:21px; height:2px; background:#2563eb; }
      .av-page .av-wf-lifecycle .av-wf-step { gap:10px; }
      .av-page .av-wf-lifecycle .av-wf-step i { width:44px; height:44px; border:2px solid #cbd5e1; background:var(--av-panel); color:#94a3b8; font:600 16px var(--av-sans); }
      .av-page .av-wf-lifecycle .av-wf-step b { color:#94a3b8; font:600 12px var(--av-sans); }
      .av-page .av-wf-lifecycle .av-wf-step.done i { border-color:#2563eb; background:#2563eb; color:#fff; }
      .av-page .av-wf-lifecycle .av-wf-step.done b { color:#2563eb; }
      .av-page .av-wf-lifecycle .av-wf-step.active i { border-color:#2563eb; background:#eff6ff; color:#2563eb; box-shadow:0 0 0 4px rgba(37,99,235,.12); }
      .av-page .av-wf-lifecycle .av-wf-step.active b { color:#2563eb; }
      .av-page .av-wf-loop-note { margin:10px 24px 0; padding-bottom:16px; color:#64748b; font:12px/1.5 var(--av-sans); text-align:center; }
      .av-page .av-wf-detail-head h3 { display:block; -webkit-line-clamp:unset; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-size:23px; }
      .av-page .av-wf-detail-head { display:flex; align-items:flex-start; justify-content:space-between; gap:18px; padding:0 0 12px; }
      .av-page .av-wf-title-block { flex:1 1 auto; min-width:0; }
      .av-page .av-wf-detail-head h3 { display:block; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; margin:0; color:var(--av-ink); font:500 30px/1.15 var(--av-sans); letter-spacing:-.03em; }
      .av-page .av-wf-head-meta { margin-top:6px; color:var(--av-faint); font:12px var(--av-sans); }
      .av-page .av-wf-header-status { flex:0 0 auto; padding:5px 14px; border-radius:999px; font:600 12px var(--av-sans); letter-spacing:.01em; }
      .av-page .av-wf-header-status.archive { background:#e8f5e9; color:#1b7a3a; }
      .av-page .av-wf-header-status.active { background:rgba(37,99,235,.1); color:#2563eb; }
      .av-page .av-wf-header-status.check { background:rgba(217,168,78,.14); color:#a06a12; }

      .av-page .av-wf-accept-head em { padding:2px 6px; border-radius:2px; background:rgba(174,194,116,.12); }
      .av-page .av-wf-accept-item.failed .av-wf-accept-head em { background:rgba(226,102,74,.14); }
      .av-page .av-wf-accept-item.blocked .av-wf-accept-head em { background:rgba(217,168,78,.14); }
      .av-page .av-wf-check-row > em { padding:2px 5px; border-radius:2px; background:rgba(174,194,116,.12); }
      .av-page .av-wf-check-row.failed > em { background:rgba(226,102,74,.14); }
      .av-page .av-wf-check-row.pending > em { background:rgba(217,168,78,.14); }
      .av-page .av-wf-history-top em { padding:2px 5px; border-radius:2px; background:rgba(174,194,116,.12); }
      .av-page .av-wf-history-item.failed .av-wf-history-top em { background:rgba(226,102,74,.14); }

      .av-page .av-wf-stat-top span { font-size:10px; }
      .av-page .av-wf-stat b { font-size:32px; }
      .av-page .av-wf-stat-foot em { font-size:10px; padding:3px 7px; background:rgba(174,194,116,.12); }
      .av-page .av-wf-stat-foot small { font-size:10px; }
      .av-page .av-wf-filter-tab { font-size:10px; padding:9px 4px; }
      .av-page .av-wf-item-top b { font-size:11.5px; line-height:1.4; }
      .av-page .av-wf-item-meta, .av-page .av-wf-item-foot { font-size:10px; }
      .av-page .av-wf-explorer-head b { font-size:17px; }
      .av-page .av-wf-head-meta { font-size:10px; }
      .av-page .av-wf-card-head b { font-size:16px; }
      .av-page .av-wf-card-head > span { font-size:10px; }
      .av-page .av-wf-kv span { font-size:10px; }
      .av-page .av-wf-kv b { font-size:10px; max-width:190px; }
      .av-page .av-wf-step b { font-size:10px; }
      .av-page .av-wf-step em, .av-page .av-wf-step-note, .av-page .av-wf-life-foot { font-size:10px; }
      .av-page .av-wf-step i { width:24px; height:24px; font-size:10px; }
      .av-page .av-wf-accept-stats b { font-size:21px; }
      .av-page .av-wf-accept-stats span { font-size:10px; }
      .av-page .av-wf-accept-item p { font-size:11px; -webkit-line-clamp:3; }
      .av-page .av-wf-accept-head b, .av-page .av-wf-accept-head span, .av-page .av-wf-accept-head em { font-size:10px; }
      .av-page .av-wf-accept-item small { font-size:10px; }
      .av-page .av-wf-accept-pill { font-size:10px; padding:3px 8px; background:rgba(217,168,78,.12); }
      .av-page .av-wf-accept-pill.done { background:rgba(174,194,116,.14); }
      .av-page .av-wf-rail-head b { font-size:16px; }
      .av-page .av-wf-rail-head span { font-size:10px; }
      .av-page .av-wf-rail-kv span, .av-page .av-wf-rail-kv b { font-size:10px; }
      .av-page .av-wf-artifact-row b { font-size:11px; }
      .av-page .av-wf-artifact-row em { font-size:10px; }
      .av-page .av-wf-capabilities > span { font-size:10px; }
      .av-page .av-wf-shell .av-tag { padding:3px 7px; font-size:10px; font-weight:600; }
      .av-page .av-wf-shell .av-tag.ok { color:var(--av-sage); background:rgba(174,194,116,.14); border-color:rgba(174,194,116,.35); }
      .av-page .av-wf-shell .av-tag.warn { color:var(--av-amber); background:rgba(217,168,78,.14); border-color:rgba(217,168,78,.35); }
      .av-page .av-wf-shell .av-tag.risk { color:var(--av-danger); background:rgba(226,102,74,.14); border-color:rgba(226,102,74,.35); }
      .av-page .av-wf-check-list { padding:4px 12px 10px; }
      .av-page .av-wf-check-row { display:grid; grid-template-columns:20px minmax(0,1fr) 42px 72px; gap:8px; align-items:start; padding:8px 0; border-bottom:1px solid var(--av-line); }
      .av-page .av-wf-check-row:last-child { border-bottom:0; }
      .av-page .av-wf-check-row > i { display:grid; place-items:center; width:18px; height:18px; border-radius:50%; background:rgba(174,194,116,.14); color:var(--av-sage); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-wf-check-row.failed > i { background:rgba(226,102,74,.14); color:var(--av-danger); }
      .av-page .av-wf-check-row.pending > i { background:rgba(217,168,78,.14); color:var(--av-amber); }
      .av-page .av-wf-check-main { min-width:0; }
      .av-page .av-wf-check-main b { display:block; color:var(--av-ink-2); font:11px var(--av-sans); line-height:1.45; }
      .av-page .av-wf-check-main small { display:block; margin-top:3px; color:var(--av-faint); font-size:10px; line-height:1.55; }
      .av-page .av-wf-check-row > em { color:var(--av-sage); font:10px var(--av-mono); font-style:normal; text-align:right; }
      .av-page .av-wf-check-row.failed > em { color:var(--av-danger); }
      .av-page .av-wf-check-row.pending > em { color:var(--av-amber); }
      .av-page .av-wf-check-row > code { color:var(--av-faint); font:10px var(--av-mono); text-align:right; white-space:nowrap; }
      .av-page .av-wf-history { max-height:340px; overflow-y:auto; padding:4px 12px 10px; }
      .av-page .av-wf-history-item { margin-top:6px; padding:8px 9px; border:1px solid var(--av-line); border-left:2px solid var(--av-sage); background:var(--av-panel-2); }
      .av-page .av-wf-history-item.failed { border-left-color:var(--av-danger); }
      .av-page .av-wf-history-item.pending { border-left-color:var(--av-amber); }
      .av-page .av-wf-history-top { display:flex; align-items:baseline; gap:6px; }
      .av-page .av-wf-history-top b { color:var(--av-rust); font:10px var(--av-mono); }
      .av-page .av-wf-history-top span { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-wf-history-top em { margin-left:auto; color:var(--av-sage); font:10px var(--av-mono); font-style:normal; font-weight:600; }
      .av-page .av-wf-history-item.failed .av-wf-history-top em { color:var(--av-danger); }
      .av-page .av-wf-history-item p { display:-webkit-box; -webkit-line-clamp:3; -webkit-box-orient:vertical; overflow:hidden; margin:5px 0 0; color:var(--av-muted); font-size:10px; line-height:1.55; }
      .av-page .av-wf-history-item small { display:block; margin-top:5px; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-md img.av-md-zoomable { cursor:zoom-in; }
      .av-page .av-wf-lightbox { position:fixed; inset:0; z-index:120; display:grid; place-items:center; padding:32px; background:rgba(5,7,4,.82); backdrop-filter:blur(4px); }
      .av-page .av-wf-lightbox > img { max-width:92vw; max-height:88vh; border:1px solid var(--av-line-2); background:var(--av-panel); box-shadow:0 30px 90px rgba(0,0,0,.5); cursor:default; }
      .av-page .av-wf-lightbox-close { position:fixed; top:18px; right:20px; width:34px; height:34px; border:1px solid rgba(255,255,255,.3); border-radius:50%; background:rgba(0,0,0,.35); color:#fff; font-size:22px; line-height:1; cursor:pointer; }
      .av-page .av-wf-detail-head { background:var(--av-panel); border:1px solid var(--av-line); padding:16px 18px; }
      .av-page .av-wf-detail-head h3 { font-size:20px; line-height:1.3; }
      .av-page .av-wf-head-meta { margin-top:8px; font-size:13px; }
      .av-page .av-wf-header-status { padding:5px 13px; font-size:11px; }
      .av-page .av-wf-lifecycle .av-wf-card-head { padding:14px 18px; }
      .av-page .av-wf-lifecycle .av-wf-card-head b { font:600 15px var(--av-sans); }
      .av-page .av-wf-archive-pill { padding:5px 12px; background:var(--av-panel-2); color:var(--av-muted); font:11px var(--av-sans); }
      .av-page .av-wf-lifecycle .av-wf-stepper { margin:18px 28px 6px; }
      .av-page .av-wf-lifecycle .av-wf-stepper::before { left:var(--wf-step-left); right:var(--wf-step-left); top:16px; height:2px; background:var(--av-line-2); }
      .av-page .av-wf-lifecycle .av-wf-stepper-fill { left:var(--wf-step-left); top:16px; height:2px; background:var(--av-rust); }
      .av-page .av-wf-lifecycle .av-wf-step { gap:8px; }
      .av-page .av-wf-lifecycle .av-wf-step i { width:34px; height:34px; border:1px solid var(--av-line-2); background:var(--av-panel); color:var(--av-faint); font:600 12px var(--av-sans); }
      .av-page .av-wf-lifecycle .av-wf-step b { color:var(--av-faint); font:500 11px var(--av-sans); }
      .av-page .av-wf-lifecycle .av-wf-step.done i { border-color:var(--av-ink-2); background:var(--av-ink-2); color:var(--av-panel); }
      .av-page .av-wf-lifecycle .av-wf-step.done b { color:var(--av-ink-2); }
      .av-page .av-wf-lifecycle .av-wf-step.active i { border-color:var(--av-rust); background:var(--av-rust-soft); color:var(--av-rust); box-shadow:0 0 0 4px var(--av-rust-soft); }
      .av-page .av-wf-lifecycle .av-wf-step.active b { color:var(--av-rust); }
      .av-page .av-wf-loop-note { margin:8px 24px 14px; padding-bottom:0; color:var(--av-faint); font:11px/1.5 var(--av-sans); }
      /* Archify artifact renderer: the authored atlas, re-skinned in the ArcVista drawer */
      .av-page .av-af { border:1px solid var(--av-line); border-radius:2px; background:var(--av-panel); overflow:hidden; }
      .av-page .av-af-head { display:none; }
      .av-page .av-af-title > .av-kicker,
      .av-page .av-af-title > h2,
      .av-page .av-af-title > p,
      .av-page .av-af-head .av-af-meta { display:none; }
      .av-page .av-af-title h2 { margin:4px 0 0; color:var(--av-ink); font:400 26px/1.15 var(--av-serif); letter-spacing:-.02em; }
      .av-page .av-af-title p { margin:5px 0 0; color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.04em; }
      .av-page .av-af-path { display:flex; align-items:center; gap:7px; min-width:0; margin:7px 0 0; }
      .av-page .av-af-path span { flex:0 0 auto; padding:1px 5px; border:1px solid var(--av-line-2); color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.1em; text-transform:uppercase; }
      .av-page .av-af-path code { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-ink-2); font:10px var(--av-mono); }
      .av-page .av-af-warning { margin-top:7px; padding:5px 8px; border:1px solid rgba(217,168,78,.35); border-radius:2px; color:var(--av-amber); font:10px/1.5 var(--av-mono); }
      .av-page .av-af-meta { display:flex; flex-direction:column; align-items:flex-end; gap:3px; max-width:44%; color:var(--av-faint); font:10px var(--av-mono); text-align:right; }
      .av-page .av-af-meta a { color:var(--av-rust); text-decoration:none; }
      .av-page .av-af-meta a:hover { text-decoration:underline; }
      .av-page .av-drill-crumbs { display:flex; align-items:center; gap:8px; flex-wrap:wrap; padding:10px 14px; border-bottom:1px solid var(--av-line); background:color-mix(in srgb,var(--av-rust-soft) 26%,var(--av-panel)); color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-drill-crumbs button { padding:0; border:0; background:transparent; color:var(--av-rust); font:inherit; cursor:pointer; }
      .av-page .av-drill-crumbs button:hover { color:var(--av-ink); }
      .av-page .av-drill-crumbs i { color:var(--av-line-3); font-style:normal; }
      .av-page .av-drill-crumbs strong { color:var(--av-ink-2); font-weight:400; }
      .av-page .av-af-toolbar { display:flex; align-items:center; gap:10px; flex-wrap:wrap; padding:8px 14px; border-bottom:1px solid var(--av-line); background:var(--av-panel-2); }
      .av-page .av-af-kinds { display:flex; align-items:center; gap:5px; flex-wrap:wrap; }
      .av-page .av-af-kind { display:inline-flex; align-items:center; gap:6px; height:25px; padding:0 8px; border:1px solid var(--av-line-2); border-radius:2px; background:var(--av-panel); color:var(--av-ink-2); font:10px var(--av-mono); letter-spacing:.05em; cursor:pointer; }
      .av-page .av-af-kind:hover { border-color:var(--av-line-3); }
      .av-page .av-af-kind.off { opacity:.38; }
      .av-page .av-af-kind i { width:6px; height:6px; border-radius:50%; flex:0 0 auto; }
      .av-page .av-af-kind em { color:var(--av-faint); font-style:normal; }
      .av-page .av-af-search { display:flex; align-items:center; gap:6px; height:25px; padding:0 8px; border:1px solid var(--av-line-2); border-radius:2px; background:var(--av-bg-soft); color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-af-search input { width:118px; border:0; background:transparent; color:var(--av-ink-2); font:10px var(--av-mono); outline:none; }
      .av-page .av-af-search input::placeholder { color:var(--av-faint); }
      .av-page .av-af-tools { display:flex; align-items:center; gap:5px; margin-left:auto; }
      .av-page .av-af-tools button { height:25px; min-width:25px; padding:0 7px; border:1px solid var(--av-line-2); border-radius:2px; background:var(--av-panel); color:var(--av-ink-2); font:10px var(--av-mono); cursor:pointer; }
      .av-page .av-af-tools button:hover { color:var(--av-ink); border-color:var(--av-line-3); }
      .av-page .av-af-tools button.on { color:var(--av-rust); border-color:rgba(226,108,61,.55); background:rgba(226,108,61,.08); }
      .av-page .av-af-tools .av-af-zoom { min-width:44px; color:var(--av-muted); font-size:10px; }
      .av-page .av-af-method { display:inline-flex; align-items:center; gap:6px; height:25px; padding:0 8px; border:1px solid rgba(174,194,116,.38); border-radius:2px; background:rgba(174,194,116,.06); color:var(--av-sage); font:10px var(--av-mono); letter-spacing:.04em; cursor:pointer; }
      .av-page .av-af-method:hover { border-color:rgba(174,194,116,.65); background:rgba(174,194,116,.12); }
      .av-page .av-af-method i { width:6px; height:6px; border-radius:50%; background:currentColor; flex:0 0 auto; }
      .av-page .av-af-method em { color:var(--av-faint); font-style:normal; }
      .av-page .av-af-method.scan { color:var(--av-amber); border-color:rgba(217,168,78,.4); background:rgba(217,168,78,.07); }
      .av-page .av-af-method.reference, .av-page .av-af-method.unknown { color:var(--av-faint); border-color:var(--av-line-2); background:var(--av-panel); }
      .av-page .av-method-dialog { width:min(780px,100%); }
      .av-page .av-method-lead { display:flex; gap:10px; flex-wrap:wrap; align-items:flex-start; padding:12px; border:1px solid var(--av-line-2); border-radius:2px; background:var(--av-panel-2); }
      .av-page .av-method-lead p { flex:1 1 320px; margin:0; color:var(--av-muted); font-size:11px; line-height:1.65; }
      .av-page .av-method-lead .av-af-warning { flex:1 1 100%; margin-top:2px; }
      .av-page .av-method-badge { display:inline-flex; align-items:center; gap:6px; height:22px; padding:0 8px; border:1px solid rgba(174,194,116,.4); border-radius:2px; color:var(--av-sage); font:10px var(--av-mono); letter-spacing:.06em; white-space:nowrap; }
      .av-page .av-method-badge i { width:6px; height:6px; border-radius:50%; background:currentColor; }
      .av-page .av-method-badge.scan { color:var(--av-amber); border-color:rgba(217,168,78,.4); }
      .av-page .av-method-badge.reference, .av-page .av-method-badge.unknown { color:var(--av-faint); border-color:var(--av-line-2); }
      .av-page .av-method-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:8px; }
      .av-page .av-method-cell { min-width:0; padding:9px 10px; border:1px solid var(--av-line); border-radius:2px; background:var(--av-bg-soft); }
      .av-page .av-method-cell span { display:block; color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.08em; text-transform:uppercase; }
      .av-page .av-method-cell b { display:block; margin-top:5px; color:var(--av-ink); font:11px/1.5 var(--av-sans); font-weight:500; overflow-wrap:anywhere; }
      .av-page .av-method-section { border-top:1px solid var(--av-line); padding-top:12px; }
      .av-page .av-method-section > h3 { margin:0 0 8px; color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.14em; text-transform:uppercase; }
      .av-page .av-method-steps { display:flex; flex-direction:column; gap:7px; max-height:280px; overflow:auto; padding-right:4px; }
      .av-page .av-method-step { padding:9px 10px; border:1px solid var(--av-line); border-left:2px solid var(--av-line-3); }
      .av-page .av-method-step.ok { border-left-color:var(--av-sage); }
      .av-page .av-method-step.failed { border-left-color:var(--av-danger); }
      .av-page .av-method-step-head { display:flex; gap:10px; justify-content:space-between; align-items:baseline; }
      .av-page .av-method-step-head b { color:var(--av-ink-2); font:11px var(--av-sans); font-weight:500; }
      .av-page .av-method-step-head em { color:var(--av-faint); font:10px var(--av-mono); font-style:normal; white-space:nowrap; }
      .av-page .av-method-step p { margin:6px 0 0; color:var(--av-muted); font-size:10px; line-height:1.55; }
      .av-page .av-method-step code { display:block; margin-top:5px; color:var(--av-faint); font:10px/1.6 var(--av-mono); white-space:pre-wrap; overflow-wrap:anywhere; }
      .av-page .av-method-step code.in { color:var(--av-ink-2); }
      .av-page .av-method-path { display:flex; gap:10px; align-items:baseline; margin-top:6px; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-method-path span { flex:0 0 56px; text-transform:uppercase; letter-spacing:.08em; }
      .av-page .av-method-path code { min-width:0; color:var(--av-ink-2); font:10px var(--av-mono); overflow-wrap:anywhere; }
      .av-page .av-method-empty { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-af-body { display:grid; grid-template-columns:minmax(0,1fr) 322px; height:clamp(520px,78vh,880px); }
      .av-page .av-af-canvas { position:relative; overflow:hidden; touch-action:none; cursor:grab; background-color:var(--av-af-paper); background-image:radial-gradient(var(--av-af-dot) .6px,transparent .7px); background-size:14px 14px; }
      .av-page .av-af-canvas.dragging { cursor:grabbing; }
      .av-page .av-af-canvas:focus { outline:none; }
      .av-page .av-af-canvas:focus-visible { outline:1px solid var(--av-rust); outline-offset:-1px; }
      .av-page .av-af-svg-host { position:absolute; inset:0; }
      .av-page .av-af-svg-host, .av-page .av-af-svg-host svg { --mask:var(--av-af-mask); --grid:var(--av-af-lane-stroke); --lane-fill:var(--av-af-lane-fill); --lane-stroke:var(--av-af-lane-stroke); --arrow:var(--av-af-arrow); --text:var(--av-af-text); --text-muted:var(--av-af-text-muted); --text-dim:var(--av-af-text-dim); --frontend-stroke:var(--av-af-frontend-stroke); --backend-stroke:var(--av-af-backend-stroke); --database-stroke:var(--av-af-database-stroke); --cloud-stroke:var(--av-af-cloud-stroke); --security-stroke:var(--av-af-security-stroke); --messagebus-stroke:var(--av-af-messagebus-stroke); --external-stroke:var(--av-af-external-stroke); }
      .av-page .av-af-svg-host svg { display:block; width:100%; height:100%; transform-origin:0 0; will-change:transform; }
      .av-page .av-af-svg-host svg text { font-family:var(--av-mono); }
      .av-page .av-af-svg-host .c-grid { stroke:transparent; fill:none; }
      .av-page .av-af-svg-host .c-bg-rect { fill:var(--av-af-paper); }
      .av-page .av-af-svg-host .c-region { fill:color-mix(in srgb, var(--av-af-cloud-stroke) 9%, transparent); stroke:var(--av-af-cloud-stroke); stroke-dasharray:9 4; }
      .av-page .av-af-svg-host .c-lane,
      .av-page .av-af-svg-host .c-lane-wash { fill:var(--av-af-lane-fill); stroke:none; }
      .av-page .av-af-svg-host .c-lane-rule { stroke:var(--av-af-lane-stroke); fill:none; opacity:.7; }
      .av-page .av-af-svg-host .c-security-group { fill:transparent; stroke:var(--av-af-security-stroke); stroke-dasharray:4 4; }
      .av-page .av-af-svg-host .c-mask { fill:var(--av-af-mask); stroke:none; }
      .av-page .av-af-svg-host .c-frontend { fill:var(--av-af-frontend-fill); stroke:var(--av-af-frontend-stroke); }
      .av-page .av-af-svg-host .c-backend { fill:var(--av-af-backend-fill); stroke:var(--av-af-backend-stroke); }
      .av-page .av-af-svg-host .c-cloud { fill:var(--av-af-cloud-fill); stroke:var(--av-af-cloud-stroke); }
      .av-page .av-af-svg-host .c-database { fill:var(--av-af-database-fill); stroke:var(--av-af-database-stroke); }
      .av-page .av-af-svg-host .c-security { fill:var(--av-af-security-fill); stroke:var(--av-af-security-stroke); }
      .av-page .av-af-svg-host .c-messagebus { fill:var(--av-af-messagebus-fill); stroke:var(--av-af-messagebus-stroke); }
      .av-page .av-af-svg-host .c-external { fill:var(--av-af-external-fill); stroke:var(--av-af-external-stroke); }
      .av-page .av-af-svg-host [data-node-id] > rect:not(.c-mask) { stroke-width:1.25px; filter:drop-shadow(0 1px 1px rgba(37,40,31,.04)); }
      .av-page .av-af-svg-host [data-node-id] { cursor:pointer; transition:opacity .16s ease; }
      .av-page .av-af-svg-host .t-primary { fill:var(--av-af-text); font-family:var(--av-sans); }
      .av-page .av-af-svg-host .t-muted { fill:var(--av-af-text-muted); }
      .av-page .av-af-svg-host .t-dim { fill:var(--av-af-text-dim); }
      .av-page .av-af-svg-host .t-frontend { fill:var(--av-af-frontend-stroke); }
      .av-page .av-af-svg-host .t-backend { fill:var(--av-af-backend-stroke); }
      .av-page .av-af-svg-host .t-database { fill:var(--av-af-database-stroke); }
      .av-page .av-af-svg-host .t-cloud { fill:var(--av-af-cloud-stroke); }
      .av-page .av-af-svg-host .t-security { fill:var(--av-af-security-stroke); }
      .av-page .av-af-svg-host .t-messagebus { fill:var(--av-af-messagebus-stroke); }
      .av-page .av-af-svg-host .t-external { fill:var(--av-af-external-stroke); }
      .av-page .av-af-svg-host .t-edge-default { fill:var(--av-af-edge-default); }
      .av-page .av-af-svg-host .t-edge-emphasis { fill:var(--av-af-edge-emphasis); }
      .av-page .av-af-svg-host .a-default { stroke:var(--av-af-edge-default); fill:none; }
      .av-page .av-af-svg-host .a-emphasis { stroke:var(--av-af-edge-emphasis); fill:none; }
      .av-page .av-af-svg-host .a-security { stroke:var(--av-af-edge-security); fill:none; stroke-dasharray:5 5; }
      .av-page .av-af-svg-host .a-dashed { stroke:var(--av-af-edge-dashed); fill:none; stroke-dasharray:4 4; }
      .av-page .av-af-svg-host .m-default { fill:var(--av-af-edge-default); }
      .av-page .av-af-svg-host .m-emphasis { fill:var(--av-af-edge-emphasis); }
      .av-page .av-af-svg-host .m-security { fill:var(--av-af-edge-security); }
      .av-page .av-af-svg-host .m-dashed { fill:var(--av-af-edge-dashed); }
      .av-page .av-af-svg-host .semantic-sigil { fill:none; stroke:currentColor; stroke-width:1.35; stroke-linecap:round; stroke-linejoin:round; opacity:.76; pointer-events:none; }
      .av-page .av-af-svg-host .semantic-sigil > * { vector-effect:non-scaling-stroke; }
      .av-page .av-af-svg-host .semantic-sigil .sigil-fill { fill:currentColor; stroke:none; }
      .av-page .av-af-svg-host .s-frontend { color:var(--av-af-frontend-stroke); }
      .av-page .av-af-svg-host .s-backend { color:var(--av-af-backend-stroke); }
      .av-page .av-af-svg-host .s-database { color:var(--av-af-database-stroke); }
      .av-page .av-af-svg-host .s-cloud { color:var(--av-af-cloud-stroke); }
      .av-page .av-af-svg-host .s-security { color:var(--av-af-security-stroke); }
      .av-page .av-af-svg-host .s-messagebus { color:var(--av-af-messagebus-stroke); }
      .av-page .av-af-svg-host .s-external { color:var(--av-af-external-stroke); }
      .av-page .av-af-svg-host [data-edge-from] { transition:opacity .16s ease; }
      .av-page .av-af-svg-host .av-af-dim { opacity:.2; }
      .av-page .av-af-svg-host .av-af-hot > rect:not(.c-mask) { stroke-width:2px; filter:drop-shadow(0 5px 10px rgba(37,40,31,.13)); }
      .av-page .av-af-svg-host .av-af-near > rect:not(.c-mask) { stroke-width:1.7px; }
      .av-page .av-af-svg-host .av-af-find > rect:not(.c-mask) { stroke:#e26c3d; stroke-width:1.9px; }
      .av-page .av-af-svg-host .av-af-path > rect:not(.c-mask) { stroke:#b5563f; stroke-width:2.1px; }
      .av-page .av-af-svg-host .av-af-edge-dim { opacity:.12; }
      .av-page .av-af-svg-host .av-af-edge-hot { opacity:1; }
      .av-page .av-af-svg-host .av-af-edge-path { opacity:1; }
      .av-page .av-af-svg-host path.av-af-edge-path { stroke:#b5563f; stroke-width:2px; stroke-dasharray:none; }
      .av-page .av-af-svg-host .av-af-edge-path .t-edge-default { fill:#b5563f; }
      .av-page .av-af-svg-host .av-af-edge-particle { opacity:.95; filter:drop-shadow(0 0 2px currentColor); pointer-events:none; }
      .av-page .av-af-svg-host .av-af-edge-particle.av-af-edge-dim { opacity:.1; }
      @media (prefers-reduced-motion: reduce) { .av-page .av-af-svg-host .av-af-edge-particle { display:none; } }
      .av-page .av-af-svg-host [data-legend] { display:none; }
      .av-page .av-af-hint { position:absolute; left:13px; bottom:10px; z-index:2; padding:4px 7px; border:1px solid #e2dccb; background:rgba(251,249,243,.9); color:#9a9484; font:10px var(--av-mono); letter-spacing:.05em; pointer-events:none; }
      .av-page .av-af-pathbar { position:absolute; left:13px; top:12px; z-index:2; display:flex; align-items:center; gap:9px; max-width:calc(100% - 26px); padding:5px 8px; border:1px solid #e2dccb; background:rgba(251,249,243,.94); color:#4e5145; font:10px var(--av-mono); }
      .av-page .av-af-pathbar span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .av-page .av-af-pathbar button { flex:0 0 auto; height:20px; padding:0 6px; border:1px solid #d9d2c1; background:#fbf9f3; color:#777467; font:10px var(--av-mono); cursor:pointer; }
      .av-page .av-af-rail { border-left:1px solid var(--av-line); background:var(--av-bg-soft); overflow-y:auto; scrollbar-width:none; }
      .av-page .av-af-rail::-webkit-scrollbar { display:none; }
      .av-page .av-af-rail-head { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:11px 13px 7px; color:var(--av-ink-2); font:10px var(--av-mono); letter-spacing:.1em; text-transform:uppercase; }
      .av-page .av-af-rail-head span { color:var(--av-faint); }
      .av-page .av-af-cards { border-bottom:1px solid var(--av-line); }
      .av-page .av-af-card { padding:7px 13px 10px; border-top:1px solid var(--av-line); }
      .av-page .av-af-card h4 { display:flex; align-items:center; gap:7px; margin:2px 0 5px; color:var(--av-ink-2); font:400 13px var(--av-serif); }
      .av-page .av-af-card h4 i { width:6px; height:6px; border-radius:50%; flex:0 0 auto; }
      .av-page .av-af-card ul { margin:0; padding:0; list-style:none; }
      .av-page .av-af-card li { position:relative; margin:4px 0; padding-left:9px; color:var(--av-muted); font-size:10px; line-height:1.55; }
      .av-page .av-af-card li::before { content:'·'; position:absolute; left:0; color:var(--av-faint); }
      .av-page .av-af-passport { padding:12px 13px; border-bottom:1px solid var(--av-line); }
      .av-page .av-af-passport-head { display:flex; align-items:center; justify-content:space-between; gap:8px; }
      .av-page .av-af-kindchip { display:inline-flex; align-items:center; height:18px; padding:0 6px; border:1px solid var(--af-kind,#8a8574); border-radius:1px; color:var(--af-kind,#8a8574); font:10px var(--av-mono); letter-spacing:.08em; text-transform:uppercase; }
      .av-page .av-af-close { width:22px; height:22px; border:1px solid var(--av-line-2); border-radius:2px; background:transparent; color:var(--av-muted); font:12px/1 var(--av-mono); cursor:pointer; }
      .av-page .av-af-close:hover { color:var(--av-ink); border-color:var(--av-line-3); }
      .av-page .av-af-passport h3 { margin:8px 0 2px; color:var(--av-ink); font:400 22px/1.15 var(--av-serif); letter-spacing:-.02em; }
      .av-page .av-af-sub { margin:0 0 8px; color:var(--av-muted); font-size:10px; }
      .av-page .av-af-chips { display:flex; flex-wrap:wrap; gap:4px; margin-bottom:10px; }
      .av-page .av-af-chips span, .av-page .av-af-chips code { padding:2px 5px; border:1px solid var(--av-line-2); border-radius:1px; color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-af-sec { display:flex; align-items:center; justify-content:space-between; gap:8px; margin:12px 0 4px; color:var(--av-ink-2); font:10px var(--av-mono); letter-spacing:.1em; text-transform:uppercase; }
      .av-page .av-af-sec em { color:var(--av-faint); font-style:normal; }
      .av-page .av-af-source { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:2px 8px; padding:5px 0; border-bottom:1px solid var(--av-line); color:var(--av-muted); text-decoration:none; }
      .av-page .av-af-source strong { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-ink-2); font:10px var(--av-mono); font-weight:400; }
      .av-page .av-af-source small { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-af-source span { grid-column:1/-1; color:var(--av-faint); font-size:10px; }
      .av-page a.av-af-source:hover strong { color:var(--av-rust); }
      .av-page .av-af-rel { display:flex; align-items:center; gap:6px; width:100%; padding:5px 0; border:0; border-bottom:1px solid var(--av-line); background:transparent; color:var(--av-muted); font:10px var(--av-mono); text-align:left; cursor:pointer; }
      .av-page .av-af-rel:hover { color:var(--av-ink); }
      .av-page .av-af-rel i { width:5px; height:5px; border-radius:50%; flex:0 0 auto; }
      .av-page .av-af-rel b { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-ink-2); font-weight:400; }
      .av-page .av-af-rel em { margin-left:auto; color:var(--av-faint); font-style:normal; font-size:10px; }
      .av-page .av-af-none { margin:4px 0 0; color:var(--av-faint); font-size:10px; }
      .av-page .av-af-index { padding:0 13px 12px; }
      .av-page .av-af-index button { display:grid; grid-template-columns:7px minmax(0,1fr) auto; gap:7px; align-items:center; width:100%; padding:5px 0; border:0; border-bottom:1px solid var(--av-line); background:transparent; color:var(--av-muted); font:10px var(--av-mono); text-align:left; cursor:pointer; }
      .av-page .av-af-index button:hover, .av-page .av-af-index button.on { color:var(--av-ink-2); }
      .av-page .av-af-index button.on b { color:var(--av-rust); }
      .av-page .av-af-index i { width:5px; height:5px; border-radius:50%; }
      .av-page .av-af-index b { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:400; }
      .av-page .av-af-index em { color:var(--av-faint); font-style:normal; font-size:10px; }
      @keyframes avDrillSpin { to { transform: rotate(360deg); } }
      .av-page .av-drill-badge { pointer-events:none; }
      .av-page .av-drill-badge.ready { pointer-events:all; cursor:pointer; }
      .av-page .av-drill-badge.ready:hover .bdg-bg { stroke:var(--av-rust); }
      .av-page .av-drill-badge .bdg-bg { fill:var(--av-panel); stroke:var(--av-line-3); stroke-width:1; }
      .av-page .av-drill-badge.ready .bdg-bg { fill:var(--av-sage); stroke:var(--av-panel-2); stroke-width:1.5; }
      .av-page .av-drill-badge.failed .bdg-bg { fill:var(--av-panel); stroke:var(--av-danger); }
      .av-page .av-drill-badge .bdg-glyph { fill:none; stroke:var(--av-rust); stroke-width:1.6; stroke-linecap:round; stroke-linejoin:round; }
      .av-page .av-drill-badge.ready .bdg-glyph { stroke:#151a10; stroke-width:1.8; }
      .av-page .av-drill-badge.failed .bdg-glyph { stroke:var(--av-danger); stroke-width:2.2; }
      .av-page .av-drill-badge .bdg-track { fill:none; stroke:var(--av-line-2); stroke-width:1.4; }
      .av-page .av-drill-badge .bdg-arc { fill:none; stroke:var(--av-rust); stroke-width:1.6; stroke-linecap:round; }
      .av-page .av-drill-badge .bdg-spin { transform-box:fill-box; transform-origin:center; animation:avDrillSpin 1.5s linear infinite; }
      .av-page .av-af-foot { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; row-gap:6px; padding:8px 14px; border-top:1px solid var(--av-line); background:var(--av-panel-2); color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-af-foot-right { display:flex; align-items:center; gap:9px; min-width:0; margin-left:auto; }
      .av-page .av-af-artifact-path { display:flex; align-items:center; gap:7px; min-width:0; max-width:min(700px,58vw); }
      .av-page .av-af-artifact-path em { flex:0 0 auto; padding:1px 5px; border:1px solid var(--av-line-2); color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.1em; text-transform:uppercase; font-style:normal; }
      .av-page .av-af-artifact-path code { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-ink-2); font:10px var(--av-mono); }
      .av-page .av-af-browser { display:inline-flex; align-items:center; justify-content:center; gap:0; flex:0 0 auto; width:26px; height:23px; padding:0; border:1px solid var(--av-line-2); border-radius:1px; background:var(--av-panel); color:var(--av-ink-2); font:10px var(--av-mono); cursor:pointer; }
      .av-page .av-af-browser:hover { border-color:var(--av-rust); color:var(--av-rust); }
      .av-page .av-af-browser:disabled { opacity:.55; cursor:default; }
      .av-page .av-af-open-error { color:var(--av-danger); font:10px var(--av-mono); }
      .av-page .av-af-drill { display:flex; flex-direction:column; gap:6px; padding:2px 0 4px; }
      .av-page .av-af-drill-summary { margin:0; color:var(--av-ink-2); font-size:10px; line-height:1.6; }
      .av-page .av-af-drill .av-progress { height:3px; margin:3px 0; }
      .av-page .av-af-drill-error { display:block; margin:2px 0; padding:6px 7px; border:1px solid rgba(226,102,74,.3); color:var(--av-danger); font:10px/1.5 var(--av-mono); white-space:pre-wrap; }
      .av-page .av-drill-modal { width:min(1240px,96vw); height:min(86vh,900px); display:flex; flex-direction:column; overflow:hidden; border:1px solid var(--av-line-2); border-radius:3px; background:var(--av-panel); box-shadow:0 40px 120px rgba(0,0,0,.5); }
      .av-page .av-drill-modal-head { display:flex; align-items:flex-start; justify-content:space-between; gap:14px; padding:14px 18px; border-bottom:1px solid var(--av-line); }
      .av-page .av-drill-modal-head h2 { margin:3px 0 0; color:var(--av-ink); font:400 24px/1.15 var(--av-serif); }
      .av-page .av-drill-modal-head p { margin:4px 0 0; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-drill-modal-body { flex:1; min-height:0; display:grid; grid-template-columns:minmax(0,1.35fr) minmax(340px,.65fr); }
      .av-page .av-drill-diagram { position:relative; height:100%; overflow:hidden; cursor:default; border-right:1px solid var(--av-line); }
      .av-page .av-drill-diagram .av-af-svg-host { position:absolute; inset:0; }
      .av-page .av-drill-detail { overflow-y:auto; padding:16px 18px; background:var(--av-bg-soft); }
      .av-page .av-drill-summary { margin:0 0 12px; color:var(--av-ink-2); font-size:11px; line-height:1.65; }
      .av-page .av-drill-block { margin-bottom:13px; }
      .av-page .av-drill-block > b { display:block; margin-bottom:5px; color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.12em; text-transform:uppercase; }
      .av-page .av-drill-block ul { margin:0; padding:0; list-style:none; }
      .av-page .av-drill-block li { position:relative; margin:4px 0; padding-left:9px; color:var(--av-muted); font-size:10px; line-height:1.55; }
      .av-page .av-drill-block li::before { content:'·'; position:absolute; left:0; color:var(--av-faint); }
      .av-page .av-drill-row { display:grid; grid-template-columns:auto minmax(0,1fr) auto; gap:7px; align-items:center; padding:5px 0; border-bottom:1px solid var(--av-line); color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-drill-row em { color:var(--av-faint); font-style:normal; font-size:10px; text-align:right; }
      .av-page .av-drill-path { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-ink-2); }
      .av-page .av-drill-dir { color:var(--av-rust); }
      .av-page .av-drill-evidence { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:2px 8px; padding:5px 0; border-bottom:1px solid var(--av-line); color:var(--av-muted); text-decoration:none; }
      .av-page .av-drill-evidence span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-ink-2); font:10px var(--av-mono); }
      .av-page .av-drill-evidence em { color:var(--av-faint); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-drill-evidence small { grid-column:1/-1; color:var(--av-faint); font-size:10px; }
      .av-page a.av-drill-evidence:hover span { color:var(--av-rust); }
      .av-page .av-drill-foot { margin-top:10px; color:var(--av-faint); font:10px var(--av-mono); }
      @media (max-width:1000px) {
        .av-page .av-drill-modal-body { grid-template-columns:minmax(0,1fr); grid-template-rows:minmax(260px,1fr) minmax(220px,.8fr); }
        .av-page .av-drill-diagram { border-right:0; border-bottom:1px solid var(--av-line); }
      }
      @media (max-width:1100px) {
        .av-page .av-af-body { grid-template-columns:minmax(0,1fr); height:auto; }
        .av-page .av-af-canvas { height:64vh; }
        .av-page .av-af-rail { border-left:0; border-top:1px solid var(--av-line); max-height:420px; }
        .av-page .av-af-meta { max-width:100%; align-items:flex-start; text-align:left; }
        .av-page .av-af-head { flex-direction:column; }
        .av-page .av-af-path code { white-space:normal; overflow:visible; text-overflow:clip; overflow-wrap:anywhere; }
      }
      .av-page .av-af-state { display:flex; flex-direction:column; align-items:center; gap:9px; padding:64px 24px; border:1px solid var(--av-line); border-radius:2px; background:var(--av-panel); text-align:center; }
      .av-page .av-af-state b { color:var(--av-ink); font:400 21px/1.2 var(--av-serif); }
      .av-page .av-af-state p { max-width:560px; margin:0; color:var(--av-muted); font-size:11px; line-height:1.65; }
      .av-page .av-af-state .av-af-state-note { color:var(--av-faint); font-size:10px; }
      .av-page .av-af-state code { max-width:720px; margin:2px 0; padding:7px 10px; border:1px solid rgba(226,102,74,.3); border-radius:2px; background:rgba(226,102,74,.06); color:var(--av-danger); font:10px/1.5 var(--av-mono); white-space:pre-wrap; text-align:left; }
      .av-page .av-af-repair { width:100%; max-width:720px; margin:3px 0; padding:11px 13px; border:1px solid var(--av-line-2); border-radius:2px; background:var(--av-panel-2); text-align:left; }
      .av-page .av-af-repair > strong { display:block; margin-bottom:5px; color:var(--av-ink-2); font:400 12px var(--av-serif); }
      .av-page .av-af-repair ul { margin:0; padding-left:16px; color:var(--av-muted); font-size:10.5px; line-height:1.65; }
      .av-page .av-af-repair li { margin:3px 0; }
      .av-page .av-af-state .av-btn { margin-top:4px; padding:0 16px; }
      .av-page .av-af-state.running { align-items:stretch; text-align:left; padding:28px 30px; }
      .av-page .av-af-progress-head { display:flex; align-items:center; justify-content:space-between; gap:12px; }
      .av-page .av-af-progress-head em { color:var(--av-rust); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-af-state .av-progress { width:100%; margin:8px 0 6px; }
      .av-page .av-af-meta-line { color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-af-stages { display:flex; flex-wrap:wrap; gap:5px; margin-top:8px; }
      .av-page .av-af-stage { padding:3px 6px; border:1px solid var(--av-line-2); border-radius:2px; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-af-stage.ok { color:var(--av-sage); border-color:rgba(174,194,116,.3); }
      .av-page .av-af-stage.running { color:var(--av-amber); border-color:rgba(217,168,78,.35); }
      .av-page .av-af-stage.failed { color:var(--av-danger); border-color:rgba(226,102,74,.35); }
      .av-page .av-af-process { margin-top:10px; border:1px solid var(--av-line-2); border-radius:2px; background:rgba(0,0,0,.08); }
      .av-page .av-af-process.compact { margin:0; border:0; border-top:1px solid var(--av-line); background:transparent; }
      .av-page .av-af-process summary { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:8px 10px; color:var(--av-ink-2); font:10px var(--av-mono); letter-spacing:.08em; cursor:pointer; list-style:none; }
      .av-page .av-af-process summary::-webkit-details-marker { display:none; }
      .av-page .av-af-process summary b { color:var(--av-ink-2); font-weight:400; }
      .av-page .av-af-process summary span { color:var(--av-faint); }
      .av-page .av-af-process-list { border-top:1px solid var(--av-line); }
      .av-page .av-af-process-step { padding:8px 10px; border-bottom:1px solid var(--av-line); }
      .av-page .av-af-process-step:last-child { border-bottom:0; }
      .av-page .av-af-process-head { display:flex; align-items:center; justify-content:space-between; gap:10px; color:var(--av-ink-2); font:10px var(--av-mono); }
      .av-page .av-af-process-head em { color:var(--av-faint); font-style:normal; }
      .av-page .av-af-process-step.ok .av-af-process-head > span { color:var(--av-sage); }
      .av-page .av-af-process-step.failed .av-af-process-head > span { color:var(--av-danger); }
      .av-page .av-af-process-step.running .av-af-process-head > span { color:var(--av-amber); }
      .av-page .av-af-process-note { margin:4px 0; color:var(--av-faint); font-size:10px; line-height:1.5; }
      .av-page .av-af-process-io { display:grid; grid-template-columns:28px minmax(0,1fr); gap:5px; margin:3px 0 0; color:var(--av-muted); font-size:10px; line-height:1.5; }
      .av-page .av-af-process-io b { color:var(--av-faint); font:10px var(--av-mono); font-weight:400; padding-top:1px; }
      .av-page .av-af-process-io span { overflow-wrap:anywhere; }
      .av-page .av-af-process-io.output span { color:var(--av-ink-2); }
      .av-page .av-af-process-step code { display:block; margin-top:4px; color:var(--av-danger); font:10px/1.5 var(--av-mono); white-space:pre-wrap; overflow-wrap:anywhere; }
      .av-page .av-af-process.compact summary { padding-top:9px; padding-bottom:9px; }
      .av-page .av-arch-dialog { width:min(640px,100%); max-height:86vh; overflow:auto; border:1px solid var(--av-line-2); border-radius:3px; background:var(--av-panel); box-shadow:0 30px 90px rgba(0,0,0,.5); }
      .av-page .av-arch-dialog-head { display:flex; align-items:flex-start; justify-content:space-between; gap:14px; padding:18px 20px 14px; border-bottom:1px solid var(--av-line); }
      .av-page .av-arch-dialog-head h2 { margin:4px 0 0; color:var(--av-ink); font:400 24px/1.15 var(--av-serif); letter-spacing:-.02em; }
      .av-page .av-arch-dialog-head p { margin:5px 0 0; color:var(--av-muted); font-size:10px; }
      .av-page .av-arch-dialog-body { display:flex; flex-direction:column; gap:14px; padding:16px 20px; }
      .av-page .av-arch-target { display:flex; align-items:center; gap:8px; padding:9px 10px; border:1px solid var(--av-line-2); border-radius:2px; background:var(--av-panel-2); color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-arch-target span { letter-spacing:.08em; text-transform:uppercase; }
      .av-page .av-arch-target b { color:var(--av-ink); font:12px var(--av-sans); font-weight:500; }
      .av-page .av-arch-target code { margin-left:auto; color:var(--av-faint); font:10px var(--av-mono); overflow-wrap:anywhere; }
      .av-page .av-arch-error { padding:7px 9px; border:1px solid rgba(226,102,74,.35); border-radius:2px; color:var(--av-danger); font:10px/1.5 var(--av-mono); }
      .av-page .av-arch-field { display:flex; flex-direction:column; gap:6px; color:var(--av-ink-2); font:10px var(--av-mono); letter-spacing:.08em; text-transform:uppercase; }
      .av-page .av-arch-textarea { width:100%; min-height:96px; padding:9px 10px; border:1px solid var(--av-line-2); border-radius:2px; background:var(--av-bg-soft); color:var(--av-ink-2); font:10px/1.6 var(--av-sans); resize:vertical; outline:none; }
      .av-page .av-arch-textarea:focus { border-color:var(--av-line-3); }
      .av-page .av-arch-dialog-foot { display:flex; align-items:center; justify-content:space-between; gap:14px; padding:12px 20px 16px; border-top:1px solid var(--av-line); }
      .av-page .av-arch-dialog-foot span { max-width:360px; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-arch-dialog-foot > div { display:flex; gap:8px; }
      .av-page .av-af-state.loading .av-analysis-dot { margin-bottom:2px; }
      .av-page .av-arch-banner { display:flex; align-items:center; gap:9px; margin:12px 0 0; padding:9px 12px; border:1px solid var(--av-line-2); border-radius:2px; background:var(--av-panel); color:var(--av-ink-2); font:10px var(--av-mono); }
      .av-page .av-arch-banner b { font-weight:400; }
      .av-page .av-arch-banner em { margin-left:auto; color:var(--av-faint); font-style:normal; }
      .av-page .av-arch-banner .av-btn { margin-left:8px; }
      .av-page .av-af-version { display:inline-flex; align-items:center; height:18px; padding:0 6px; border:1px solid rgba(174,194,116,.35); border-radius:1px; color:var(--av-sage); font:10px var(--av-mono); letter-spacing:.08em; text-transform:uppercase; }
      .av-page .av-sync-note { border-radius:2px; font:10px var(--av-mono); border-color:rgba(174,194,116,.3); background:rgba(174,194,116,.06); color:var(--av-sage); }
      .av-page .av-error { border-radius:2px; font:10px var(--av-mono); }
      .av-page .av-foot { color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.03em; margin-top:auto; padding-top:24px; text-align:left; }
      .av-page .av-loading { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page::-webkit-scrollbar, .av-page *::-webkit-scrollbar { width:0; height:0; display:none; }
      .av-page * { scrollbar-width:none; -ms-overflow-style:none; }
      .av-page .av-import-scrim { position:fixed; inset:0; z-index:70; display:grid; place-items:center; padding:32px; background:rgba(5,7,4,.64); backdrop-filter:blur(3px); }
      .av-page .av-import-modal { width:min(1200px,calc(100vw - 64px)); height:min(820px,calc(100vh - 80px)); display:grid; grid-template-columns:260px minmax(0,1fr); overflow:hidden; border:1px solid var(--av-line-2); border-radius:3px; background:var(--av-panel); box-shadow:0 40px 120px rgba(0,0,0,.45); }
      .av-page .av-import-rail { display:flex; flex-direction:column; padding:30px 24px 24px; border-right:1px solid var(--av-line); background:var(--av-panel-2); }
      .av-page .av-import-brand { display:flex; align-items:center; gap:10px; }
      .av-page .av-import-mark { width:48px; height:48px; display:grid; place-items:center; border:1px solid var(--av-line-2); border-radius:50%; color:var(--av-rust); background:var(--av-rust-soft); }
      .av-page .av-import-brand b { display:block; color:var(--av-ink); font:400 22px/1 var(--av-serif); }
      .av-page .av-import-brand small { display:block; margin-top:5px; color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.16em; }
      .av-page .av-import-steps { margin:38px 0 0; padding:0; list-style:none; }
      .av-page .av-import-steps li { position:relative; display:flex; gap:12px; padding:0 0 30px; color:var(--av-faint); }
      .av-page .av-import-steps li::before { content:""; position:absolute; left:14px; top:31px; bottom:0; width:1px; background:var(--av-line-2); }
      .av-page .av-import-steps li:last-child::before { display:none; }
      .av-page .av-import-number { width:30px; height:30px; flex:0 0 auto; display:grid; place-items:center; border:1px solid var(--av-line-2); border-radius:50%; font:10px var(--av-mono); background:var(--av-panel-2); }
      .av-page .av-import-steps li.on .av-import-number { border-color:var(--av-rust); background:var(--av-rust); color:var(--av-on-rust); }
      .av-page .av-import-steps li.on b { color:var(--av-ink-2); }
      .av-page .av-import-steps b { display:block; color:var(--av-ink-2); font:400 13px var(--av-sans); }
      .av-page .av-import-steps small { display:block; margin-top:3px; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-import-privacy { margin-top:auto; padding-top:18px; border-top:1px solid var(--av-line); color:var(--av-faint); font:10px/1.7 var(--av-mono); }
      .av-page .av-import-privacy b { display:block; margin-bottom:6px; color:var(--av-muted); font-weight:400; }
      .av-page .av-import-main { position:relative; min-width:0; overflow-y:auto; padding:28px 38px 22px; }
      .av-page .av-import-close { position:absolute; right:22px; top:22px; width:34px; height:34px; border:1px solid var(--av-line); border-radius:2px; background:transparent; color:var(--av-muted); font:20px var(--av-serif); cursor:pointer; }
      .av-page .av-import-close:hover { color:var(--av-ink); border-color:var(--av-line-3); }
      .av-page .av-import-main h1 { margin:8px 0 8px; color:var(--av-ink); font:400 clamp(32px,4vw,44px)/1.1 var(--av-serif); letter-spacing:-.03em; }
      .av-page .av-import-lead { margin:0; max-width:760px; color:var(--av-muted); font-size:13px; line-height:1.7; }
      .av-page .av-import-tabs { display:flex; gap:24px; margin:22px 0 16px; border-bottom:1px solid var(--av-line); }
      .av-page .av-import-tabs button { border:0; border-bottom:2px solid transparent; background:transparent; color:var(--av-faint); padding:8px 0 9px; font:13px var(--av-sans); cursor:pointer; }
      .av-page .av-import-tabs button.on { color:var(--av-ink-2); border-bottom-color:var(--av-rust); }
      .av-page .av-import-tabs button:disabled { opacity:.45; cursor:default; }
      .av-page .av-import-drop { width:100%; min-height:205px; padding:24px; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:6px; border:1px dashed var(--av-rust); border-radius:2px; background:var(--av-rust-soft); color:var(--av-ink-2); cursor:pointer; text-align:center; }
      .av-page .av-import-drop:hover { background:color-mix(in srgb,var(--av-rust-soft) 70%,var(--av-panel)); }
      .av-page .av-import-drop.is-selected { border-color:var(--av-sage); background:color-mix(in srgb,var(--av-sage) 14%,var(--av-panel)); }
      .av-page .av-import-drop.is-selected:hover { background:color-mix(in srgb,var(--av-sage) 20%,var(--av-panel)); }
      .av-page .av-import-drop.is-selected .av-import-folder-icon { border-color:var(--av-sage); color:var(--av-sage); }
      .av-page .av-import-drop.is-selected em { color:var(--av-sage); border-color:color-mix(in srgb,var(--av-sage) 42%,var(--av-line-2)); }
      .av-page .av-import-folder-icon { display:grid; place-items:center; width:54px; height:54px; margin-bottom:9px; border:1px solid var(--av-rust); border-radius:50%; color:var(--av-rust); background:var(--av-panel); }
      .av-page .av-import-folder-icon.small { width:26px; height:26px; margin:0; border:0; background:transparent; color:var(--av-rust); }
      .av-page .av-import-drop b { font:400 19px var(--av-serif); }
      .av-page .av-import-drop small { max-width:640px; color:var(--av-muted); font:11px/1.6 var(--av-mono); }
      .av-page .av-import-drop em { margin-top:5px; padding:3px 7px; border:1px solid var(--av-line-2); background:var(--av-panel); color:var(--av-rust); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-import-meta { display:grid; gap:10px; margin-top:16px; }
      .av-page .av-import-meta label { display:grid; grid-template-columns:110px minmax(0,1fr); align-items:center; gap:12px; }
      .av-page .av-import-meta label > span { color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-import-meta input, .av-page .av-import-meta textarea { width:100%; border:1px solid var(--av-line-2); border-radius:2px; background:var(--av-bg-soft); color:var(--av-ink-2); padding:8px 9px; font:12px var(--av-sans); outline:none; resize:vertical; }
      .av-page .av-import-meta input:focus, .av-page .av-import-meta textarea:focus { border-color:var(--av-line-3); }
      .av-page .av-desc-busy { margin-left:8px; color:var(--av-rust); font:10px var(--av-mono); font-style:normal; letter-spacing:.04em; }
      .av-page .av-desc-note { margin:6px 0 10px 122px; color:var(--av-faint); font:10px/1.5 var(--av-mono); }
      .av-page .av-import-config { display:grid; gap:14px; margin-top:16px; }
      .av-page .av-import-field > span { display:block; margin-bottom:8px; color:var(--av-muted); font:10px var(--av-mono); letter-spacing:.04em; }
      .av-page .av-type-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; }
      .av-page .av-type-card { display:grid; gap:4px; border:1px solid var(--av-line-2); border-radius:2px; background:var(--av-bg-soft); color:var(--av-ink-2); padding:10px; text-align:left; cursor:pointer; font:inherit; }
      .av-page .av-type-card.on { border-color:var(--av-rust); box-shadow:inset 0 0 0 1px var(--av-rust); }
      .av-page .av-type-card b { font:600 12px var(--av-sans); }
      .av-page .av-type-card small { color:var(--av-muted); font:10px/1.5 var(--av-mono); }
      .av-page .av-tag-picker { display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
      .av-page .av-tag-chip { border:1px solid var(--av-line-2); border-radius:2px; background:transparent; color:var(--av-muted); padding:5px 8px; font:10px var(--av-mono); cursor:pointer; }
      .av-page .av-tag-chip.on { border-color:var(--av-rust); color:var(--av-ink); }
      .av-page .av-tag-add { display:flex; align-items:center; gap:6px; }
      .av-page .av-tag-add input { width:120px; border:1px solid var(--av-line-2); border-radius:2px; background:var(--av-bg-soft); color:var(--av-ink-2); padding:5px 7px; font:10px var(--av-mono); outline:none; }
      @media (max-width:760px) { .av-page .av-desc-note { margin-left:0; } .av-page .av-type-grid { grid-template-columns:1fr; } }

      .av-page .av-import-recents-head { padding-bottom:8px; border-bottom:1px solid var(--av-line); color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.1em; }
      .av-page .av-import-recent { display:flex; align-items:center; gap:11px; width:100%; padding:9px 0; border:0; border-bottom:1px solid var(--av-line); background:transparent; text-align:left; color:var(--av-ink-2); cursor:pointer; }
      .av-page .av-import-recent:hover b { color:var(--av-rust); }
      .av-page .av-import-recent > span:last-child { min-width:0; }
      .av-page .av-import-recent b { display:block; font:400 13px var(--av-sans); color:var(--av-ink-2); }
      .av-page .av-import-recent small { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-faint); font:10px var(--av-mono); margin-top:2px; }
      .av-page .av-import-pickers { display:flex; align-items:center; justify-content:space-between; gap:10px; margin-top:8px; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-import-foot { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-top:26px; padding:14px 0 18px; border-top:1px solid var(--av-line); color:var(--av-faint); font:10px var(--av-mono); position:sticky; bottom:0; background:var(--av-panel); z-index:2; }
      .av-page .av-import-foot > div { display:flex; gap:9px; }
      .av-page .av-import-foot .av-btn { height:38px; padding:0 16px; }
      .av-page .av-import-foot .av-btn.primary { min-width:112px; }
      @media (max-width:900px) { .av-page .av-import-scrim { padding:12px; } .av-page .av-import-modal { width:calc(100vw - 24px); height:calc(100vh - 24px); grid-template-columns:1fr; } .av-page .av-import-rail { display:none; } .av-page .av-import-main { padding:24px 20px 18px; } .av-page .av-import-foot { flex-wrap:wrap; } }
      .av-page .av-folder-scrim { background:rgba(5,7,4,.78); }
      .av-page .av-folder { background:var(--av-panel); border:1px solid var(--av-line-2); border-radius:2px; box-shadow:0 30px 90px rgba(0,0,0,.5); }
      .av-page .av-folder-head { border-color:var(--av-line); }
      .av-page .av-folder-head h2 { font:400 23px var(--av-serif); }
      .av-page .av-folder-path { border-color:var(--av-line); color:var(--av-muted); font-family:var(--av-mono); }
      .av-page .av-detect { display:flex; flex-wrap:wrap; gap:7px 12px; align-items:baseline; padding:8px 16px; border-bottom:1px solid var(--av-line); background:var(--av-rust-soft); color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-detect b { color:var(--av-rust); font-weight:400; }
      .av-page .av-detect span { color:var(--av-ink-2); }

      .av-page .av-folder-crumbs { border-color:var(--av-line); }
      .av-page .av-folder-crumbs button { color:var(--av-rust); font:10px var(--av-mono); }
      .av-page .av-folder-entry { border-color:var(--av-line); color:var(--av-ink-2); font:10px var(--av-mono); }
      .av-page .av-folder-entry:hover { background:var(--av-panel-2); }
      .av-page .av-folder-foot { border-color:var(--av-line); color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-remove-dialog { width:min(540px,100%); background:var(--av-panel); border:1px solid var(--av-line-2); border-radius:2px; box-shadow:0 30px 90px rgba(0,0,0,.5); }
      .av-page .av-remove-head { display:flex; align-items:flex-start; justify-content:space-between; gap:14px; padding:16px 18px 12px; border-bottom:1px solid var(--av-line); }
      .av-page .av-remove-head h2 { margin:4px 0 0; color:var(--av-ink); font:400 24px/1.15 var(--av-serif); }
      .av-page .av-remove-copy { margin:0; padding:14px 18px 6px; color:var(--av-muted); font-size:12px; line-height:1.7; }
      .av-page .av-remove-options { display:flex; flex-direction:column; gap:6px; padding:8px 18px 14px; }
      .av-page .av-remove-option { display:flex; align-items:flex-start; gap:9px; padding:10px 11px; border:1px solid var(--av-line); background:var(--av-panel-2); cursor:pointer; }
      .av-page .av-remove-option:hover { border-color:var(--av-line-3); }
      .av-page .av-remove-option input { flex:0 0 auto; width:14px; height:14px; margin:2px 0 0; accent-color:var(--av-danger); }
      .av-page .av-remove-option code { color:var(--av-ink-2); font:10px var(--av-mono); }
      .av-page .av-remove-option small { display:block; margin-top:3px; color:var(--av-faint); font-size:10px; line-height:1.5; }
      .av-page .av-remove-foot { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:12px 18px 16px; border-top:1px solid var(--av-line); }
      .av-page .av-remove-actions { display:flex; align-items:center; gap:10px; }
      .av-page .av-remove-foot > span { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-remove-foot .av-btn.danger { background:var(--av-danger); border-color:var(--av-danger); color:#fff; }
      .av-page .av-remove-foot .av-btn.danger:disabled { opacity:.55; }
      .av-page .av-segment { display:flex; flex-wrap:wrap; gap:4px; margin-left:auto; }
      .av-page .av-segment button { height:30px; padding:0 10px; border:1px solid var(--av-line-2); border-radius:2px; background:transparent; color:var(--av-muted); font:10px var(--av-mono); cursor:pointer; }
      .av-page .av-segment button:hover { color:var(--av-ink-2); border-color:var(--av-line-3); }
      .av-page .av-segment button.on { color:var(--av-on-rust); background:var(--av-rust); border-color:var(--av-rust); }
      .av-page .av-model-picker { display:flex; gap:6px; margin-left:auto; }
      .av-page .av-model-picker .av-select { max-width:170px; }
      .av-page .av-settings-warning { margin:8px 0 0; padding:8px 9px; border:1px solid rgba(226,102,74,.3); border-radius:2px; background:rgba(226,102,74,.06); color:var(--av-danger); font:10px/1.6 var(--av-mono); }
      .av-page .av-sync-pill.down i { background:var(--av-danger); }
      .av-page .av-sync-pill.checking i { background:var(--av-amber); }
      .av-page .av-health { display:flex; align-items:center; gap:9px; margin-left:auto; }
      .av-page .av-health-dot { display:inline-flex; align-items:center; gap:5px; color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-health-dot::before { content:""; width:6px; height:6px; border-radius:50%; background:var(--av-faint); }
      .av-page .av-health-dot.online { color:var(--av-sage); }
      .av-page .av-health-dot.online::before { background:var(--av-sage); }
      .av-page .av-health-dot.offline { color:var(--av-danger); }
      .av-page .av-health-dot.offline::before { background:var(--av-danger); }
      .av-page .av-health-dot.checking { color:var(--av-amber); }
      .av-page .av-health-dot.checking::before { background:var(--av-amber); }
      .av-page .av-health em { color:var(--av-faint); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-sync-pill.off i { background:var(--av-faint); }
      .av-page .av-plugin-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:14px; margin-top:22px; }
      .av-page .av-plugin-card { display:flex; flex-direction:column; min-height:190px; padding:18px; border:1px solid var(--av-line); border-radius:2px; background:var(--av-panel); }
      .av-page .av-plugin-head { display:flex; align-items:flex-start; justify-content:space-between; gap:10px; }
      .av-page .av-plugin-kicker { color:var(--av-rust); font:10px var(--av-mono); letter-spacing:.1em; }
      .av-page .av-plugin-card h2 { margin:5px 0 0; color:var(--av-ink); font:400 25px var(--av-serif); }
      .av-page .av-plugin-card p { margin:14px 0 0; color:var(--av-muted); font-size:12px; line-height:1.7; }
      .av-page .av-plugin-path { display:flex; align-items:center; gap:8px; margin-top:auto; padding-top:10px; }
      .av-page .av-plugin-path code { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-plugin-path .av-btn { flex:0 0 auto; }
      .av-page .av-plugin-foot { display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin-top:12px; padding-top:11px; border-top:1px solid var(--av-line); color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-plugin-children { display:flex; gap:4px; }
      .av-page .av-plugin-children em { padding:2px 5px; border:1px solid var(--av-line-2); border-radius:1px; color:var(--av-muted); font-style:normal; }
      .av-page .av-plugin-head-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
      .av-page .av-plugin-onboard { display:flex; flex-direction:column; gap:4px; margin-top:16px; padding:11px 14px; border:1px solid rgba(217,168,78,.45); background:rgba(217,168,78,.06); color:var(--av-ink-2); font-size:11px; line-height:1.6; }
      .av-page .av-plugin-onboard b { color:var(--av-amber); font:10px var(--av-mono); }
      .av-page .av-plugin-onboard-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-top:5px; }
      .av-page .av-url-row { display:flex; align-items:center; gap:7px; min-width:0; }
      .av-page .av-url-row .av-api-input { min-width:0; flex:1; }
      .av-page .av-url-status { color:var(--av-faint); font:10px var(--av-mono); white-space:nowrap; }
      .av-page .av-url-status.ok { color:var(--av-sage); }
      .av-page .av-url-status.error { color:var(--av-danger); white-space:normal; }
      .av-page .av-plugin-version { display:flex; align-items:center; gap:8px; margin-top:12px; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-plugin-version em { color:var(--av-amber); font-style:normal; }
      .av-page .av-plugin-version { margin-top:10px; }
      .av-page .av-plugin-job { margin-top:10px; }
      .av-page .av-plugin-job-row { display:flex; justify-content:space-between; gap:8px; color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-plugin-job-row em { color:var(--av-faint); font-style:normal; }
      .av-page .av-plugin-error { display:block; margin-top:8px; color:var(--av-danger); font:10px/1.5 var(--av-mono); }
      .av-page .av-plugin-actions { display:flex; gap:6px; margin-left:auto; }
      .av-page .av-icon-btn { display:inline-flex; align-items:center; justify-content:center; flex:0 0 auto; width:26px; height:26px; padding:0; border:1px solid var(--av-line-2); border-radius:1px; background:var(--av-panel); color:var(--av-faint); cursor:pointer; }
      .av-page .av-icon-btn:hover { border-color:var(--av-rust); color:var(--av-rust); }
      .av-page .av-plugin-source { color:var(--av-faint); }
      .av-page .av-copy-btn { display:inline-flex; align-items:center; justify-content:center; flex:0 0 auto; width:24px; height:24px; padding:0; border:0; background:transparent; color:var(--av-faint); cursor:pointer; }
      .av-page .av-copy-btn:hover { color:var(--av-rust); }
      .av-page .av-plugin-kind { padding:1px 5px; border:1px solid var(--av-line-2); border-radius:1px; color:var(--av-muted); font-size:10px; }
      @media (max-width:1000px) { .av-page .av-plugin-grid { grid-template-columns:1fr; } }
      .av-page .av-settings-grid { display:grid; grid-template-columns:minmax(0,1fr) 300px; gap:18px; align-items:start; margin-top:22px; }
      .av-page .av-settings-col { display:flex; flex-direction:column; gap:14px; }
      .av-page .av-panel { border:1px solid var(--av-line); border-radius:2px; background:var(--av-panel); overflow:hidden; }
      .av-page .av-panel-head { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:11px 15px; border-bottom:1px solid var(--av-line); }
      .av-page .av-panel-title { color:var(--av-ink-2); font:400 16px var(--av-serif); }
      .av-page .av-panel-body { padding:0 15px; }
      .av-page .av-setting-row { display:flex; align-items:center; gap:16px; padding:13px 0; border-bottom:1px solid var(--av-line); }
      .av-page .av-setting-row:last-child { border-bottom:0; }
      .av-page .av-sr-main { min-width:0; flex:1; }
      .av-page .av-sr-main b { display:block; color:var(--av-ink-2); font:400 11px var(--av-sans); }
      .av-page .av-sr-main span { display:block; margin-top:2px; color:var(--av-faint); font:10px var(--av-mono); line-height:1.5; }
      .av-page .av-sr-val { margin-left:auto; padding:4px 8px; border:1px solid var(--av-line); border-radius:2px; color:var(--av-muted); font:10px var(--av-mono); white-space:nowrap; }
      .av-page .av-api-input { margin-left:auto; width:min(240px,50%); height:28px; border:1px solid var(--av-line-2); border-radius:2px; background:var(--av-bg-soft); color:var(--av-ink-2); padding:0 8px; font:10px var(--av-mono); outline:none; }
      .av-page .av-api-input:focus { border-color:var(--av-line-3); }
      .av-page .av-switch { margin-left:auto; width:32px; height:18px; border:1px solid var(--av-line-2); border-radius:10px; background:var(--av-bg-soft); position:relative; cursor:pointer; flex:0 0 auto; padding:0; }
      .av-page .av-switch i { position:absolute; top:2px; left:2px; width:12px; height:12px; border-radius:50%; background:var(--av-faint); transition:left .16s ease, background .16s ease; }
      .av-page .av-switch.on { background:var(--av-rust-soft); border-color:var(--av-rust); }
      .av-page .av-switch.on i { left:16px; background:var(--av-rust); }
      .av-page .av-save-row { display:flex; justify-content:flex-end; padding:12px 0; border-top:1px solid var(--av-line); }
      .av-page .av-settings-head { position:sticky; top:-20px; z-index:20; align-items:flex-start; gap:20px; padding:10px 0 12px; margin:-8px 0 8px; background:color-mix(in srgb,var(--av-bg) 93%,transparent); backdrop-filter:blur(10px); border-bottom:1px solid transparent; }
      .av-page .av-settings-head.saved { border-bottom-color:var(--av-line); }
      .av-page .av-settings-actions { display:flex; flex:0 0 auto; align-items:center; gap:10px; padding-top:2px; }
      .av-page .av-settings-actions .av-btn.primary { box-shadow:0 8px 24px rgba(0,0,0,.18); }
      .av-page .av-settings-rail { display:flex; flex-direction:column; gap:14px; }
      .av-page .av-about { padding:16px; }
      .av-page .av-about p { color:var(--av-muted); font-size:10px; line-height:1.7; margin-top:8px; }
      .av-page .av-stat-row { display:flex; justify-content:space-between; gap:10px; padding:6px 0; border-top:1px solid var(--av-line); color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-stat-row b { color:var(--av-ink-2); font-weight:400; }
      .av-page .av-code-block { margin:12px 0 0; padding:10px; border:1px solid var(--av-line); background:var(--av-bg-soft); color:var(--av-muted); font:10px/1.7 var(--av-mono); white-space:pre-wrap; }
      .av-page .av-overview { display:grid; grid-template-columns:minmax(0,1fr) 300px; gap:16px; align-items:start; }
      .av-page .av-matrix .av-row { grid-template-columns:minmax(170px,2fr) 92px 84px 100px 42px 46px 54px minmax(138px,auto); }
      .av-page .av-matrix .av-row > :nth-child(3) { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .av-page .av-status-cell { display:flex; align-items:center; gap:5px; min-width:0; flex-wrap:wrap; }
      .av-page .av-status-cell em { color:var(--av-faint); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-status-hint { color:var(--av-amber) !important; }
      .av-page .av-sys-ident { display:flex; align-items:center; gap:9px; min-width:0; }
      .av-page .av-sys-ident > div { min-width:0; }
      .av-page .av-sys-ident b { display:block; color:var(--av-ink); font:400 13px var(--av-sans); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .av-page .av-sys-ident small { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-faint); font:10px var(--av-mono); margin-top:2px; }
      .av-page .av-status-dot { width:6px; height:6px; border-radius:50%; background:var(--av-faint); flex:0 0 auto; box-shadow:0 0 0 3px rgba(236,231,217,.04); }
      .av-page .av-status-dot.risk { background:var(--av-danger); box-shadow:0 0 0 3px rgba(226,102,74,.1); }
      .av-page .av-status-dot.warn { background:var(--av-amber); box-shadow:0 0 0 3px rgba(217,168,78,.1); }
      .av-page .av-status-dot.ok { background:var(--av-sage); }
      .av-page .av-cov { display:flex; align-items:center; gap:7px; }
      .av-page .av-cov-bars { display:flex; gap:2px; width:54px; }
      .av-page .av-cov-bars i { width:4px; height:9px; background:var(--av-line-2); border-radius:0; display:block; }
      .av-page .av-cov-bars i.on { background:var(--av-sage); }
      .av-page .av-cov-bars i.hot { background:var(--av-danger); }
      .av-page .av-cov em { color:var(--av-muted); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-risk-n { color:var(--av-muted); font:11px var(--av-serif); }
      .av-page .av-rail { display:flex; flex-direction:column; gap:12px; }
      .av-page .av-rail-panel { border:1px solid var(--av-line); background:var(--av-panel); border-radius:2px; overflow:hidden; }
      .av-page .av-rail-head { display:flex; justify-content:space-between; gap:8px; padding:10px 12px; border-bottom:1px solid var(--av-line); color:var(--av-ink-2); font:400 15px var(--av-serif); }
      .av-page .av-rail-head span { color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.12em; }
      .av-page .av-attn { padding:9px 12px; border-bottom:1px solid var(--av-line); }
      .av-page .av-attn:last-child { border-bottom:0; }
      .av-page .av-attn strong { display:block; color:var(--av-ink); font:400 11px var(--av-sans); }
      .av-page .av-attn span { display:block; margin-top:2px; color:var(--av-amber); font:10px var(--av-mono); }
      .av-page .av-act { display:grid; grid-template-columns:52px minmax(0,1fr) auto; gap:7px; align-items:baseline; padding:8px 12px; border-bottom:1px solid var(--av-line); }
      .av-page .av-act:last-child { border-bottom:0; }
      .av-page .av-act span { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-act b { color:var(--av-ink-2); font:400 10px var(--av-sans); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .av-page .av-act em { color:var(--av-faint); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-rail-empty { padding:16px 12px; color:var(--av-faint); font:10px var(--av-mono); line-height:1.6; }
      @media (max-width:980px) { .av-page .av-overview { grid-template-columns:1fr; } .av-page .av-matrix .av-row { grid-template-columns:minmax(170px,2fr) 86px minmax(140px,auto); } .av-page .av-matrix .av-row > :nth-child(3), .av-page .av-matrix .av-row > :nth-child(4), .av-page .av-matrix .av-row > :nth-child(5), .av-page .av-matrix .av-row > :nth-child(6), .av-page .av-matrix .av-row > :nth-child(7) { display:none; } }

      /* Day surface, aligned with prototype day theme */
      .av-page.av-theme-ink {
        color-scheme:dark;
        --av-bg:#0d1118; --av-bg-soft:#0a0e14; --av-panel:#141b25; --av-panel-2:#192230; --av-panel-3:#202c3d;
        --av-ink:#e6edf7; --av-ink-2:#c2cfdf; --av-muted:#8090a3; --av-faint:#536174;
        --av-line:#202b3a; --av-line-2:#2d3d51; --av-line-3:#435a73;
        --av-rust:#d7a24b; --av-rust-soft:#2b2214; --av-on-rust:#17120a; --av-sage:#88b8a7; --av-amber:#d7a24b; --av-danger:#d97663;
        --av-af-paper:#0f151d; --av-af-dot:rgba(180,200,230,.10);
        --av-af-mask:#111925; --av-af-lane-fill:#17202c; --av-af-lane-stroke:#263445; --av-af-arrow:#6c7d90;
        --av-af-text:#e6edf7; --av-af-text-muted:#98a6b8; --av-af-text-dim:#6a7a8e;
        --av-af-frontend-fill:#16232a; --av-af-frontend-stroke:#7fa7b8;
        --av-af-backend-fill:#19251d; --av-af-backend-stroke:#8fb39a;
        --av-af-cloud-fill:#252015; --av-af-cloud-stroke:#d1ad66;
        --av-af-database-fill:#221c1a; --av-af-database-stroke:#b0927f;
        --av-af-security-fill:#291a18; --av-af-security-stroke:#d5836d;
        --av-af-messagebus-fill:#282015; --av-af-messagebus-stroke:#dba464;
        --av-af-external-fill:#1c2028; --av-af-external-stroke:#9da8b7;
        --av-af-edge-default:#6c7d90; --av-af-edge-emphasis:#93b38b; --av-af-edge-security:#d5836d; --av-af-edge-dashed:#8c8271;
        background-color:var(--av-bg);
        background-image:linear-gradient(rgba(230,237,247,.035) 1px,transparent 1px),linear-gradient(90deg,rgba(230,237,247,.035) 1px,transparent 1px);
      }
      .av-page.av-theme-day {
        color-scheme:light;
        --av-bg:#f1ede3; --av-bg-soft:#ece7da; --av-panel:#fbf8f0; --av-panel-2:#f5f1e6; --av-panel-3:#ede8da;
        --av-ink:#1b1d15; --av-ink-2:#42463a; --av-muted:#777763; --av-faint:#a19b88;
        --av-line:#ddd7c6; --av-line-2:#c9c2ae; --av-line-3:#afa78f;
        --av-rust:#b34c25; --av-rust-soft:#f4e3d8; --av-on-rust:#fff8ed; --av-sage:#5f7a48; --av-amber:#97701f; --av-danger:#a63d27;
        --av-af-paper:#f7f4ec; --av-af-dot:rgba(112,102,78,.22);
        --av-af-mask:#f7f4ec; --av-af-lane-fill:#f1ecdf; --av-af-lane-stroke:#e2dccb; --av-af-arrow:#b3ad9d;
        --av-af-text:#25281f; --av-af-text-muted:#6f6b5c; --av-af-text-dim:#9a9484;
        --av-af-frontend-fill:#eef1ec; --av-af-frontend-stroke:#6c868b;
        --av-af-backend-fill:#eff1e4; --av-af-backend-stroke:#5f7955;
        --av-af-cloud-fill:#f7efdd; --av-af-cloud-stroke:#a98a4d;
        --av-af-database-fill:#f2ece4; --av-af-database-stroke:#8a6f5a;
        --av-af-security-fill:#f7e9e4; --av-af-security-stroke:#b5563f;
        --av-af-messagebus-fill:#f8efe2; --av-af-messagebus-stroke:#c47f3f;
        --av-af-external-fill:#f2f1ec; --av-af-external-stroke:#8a8574;
        --av-af-edge-default:#b3ad9d; --av-af-edge-emphasis:#7c9a68; --av-af-edge-security:#b5563f; --av-af-edge-dashed:#b9aa8a;
        background-color:var(--av-bg);
        background-image:linear-gradient(rgba(27,29,21,.045) 1px,transparent 1px),linear-gradient(90deg,rgba(27,29,21,.045) 1px,transparent 1px);
      }
      /* Readability: deliberately larger than the dense prototype */
      .av-page { font-size:15px; line-height:1.65; }
      .av-page .av-kicker { font-size:11px; }
      .av-page .av-heading p { font-size:14px; line-height:1.75; }
      .av-page .av-stat span { font-size:11px; }
      .av-page .av-stat b { font-size:38px; }
      .av-page .av-toolbar input, .av-page .av-settings input[type=text], .av-page .av-select { height:38px; font-size:13px; }
      .av-page .av-btn { height:38px; font-size:12px; padding:0 14px; }
      .av-page .av-btn.sm { height:32px; font-size:11px; padding:0 10px; }
      .av-page .av-row { padding:15px 18px; font-size:13px; }
      .av-page .av-row.head { font-size:10px; }
      .av-page .av-sys-ident b { font-size:16px; }
      .av-page .av-sys-ident small { font-size:11px; }
      .av-page .av-meta { font-size:12px; }
      .av-page .av-tag { font-size:10px; padding:2px 6px; }
      .av-page .av-cov-bars { width:64px; }
      .av-page .av-cov-bars i { width:5px; height:11px; }
      .av-page .av-cov em { font-size:10px; }
      .av-page .av-risk-n { font-size:14px; }
      .av-page .av-project-head h1 { font-size:43px; }
      .av-page .av-project-head p { font-size:11px; }
      .av-page .av-project-description { margin-top:6px !important; color:var(--av-muted) !important; font:12px/1.6 var(--av-sans) !important; max-width:760px; }
      .av-page .av-project-git { display:flex; align-items:center; gap:8px; min-width:0; margin-top:9px; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-project-git code, .av-page .av-project-git a { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-ink-2); text-decoration:none; }
      .av-page .av-project-git a:hover { color:var(--av-rust); }
      .av-page .av-project-git em { color:var(--av-faint); font-style:normal; white-space:nowrap; }
      .av-page .av-codegraph-source { display:flex; align-items:baseline; flex-wrap:wrap; gap:6px 24px; padding:12px 15px; border-bottom:1px solid var(--av-line); background:var(--av-panel-2); }
      .av-page .av-codegraph-source-cell { display:flex; align-items:baseline; gap:7px; min-width:0; }
      .av-page .av-codegraph-source-cell > span { color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.1em; text-transform:uppercase; }
      .av-page .av-codegraph-source-cell > code { max-width:min(620px,60vw); }
      .av-page .av-codegraph-source b { color:var(--av-rust); font:400 11px var(--av-mono); }
      .av-page .av-codegraph-source code { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-ink-2); font:10px var(--av-mono); }
      .av-page .av-codegraph-missing { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-codegraph-source-note { grid-column:1 / -1; margin:0; padding-top:8px; border-top:1px solid var(--av-line); color:var(--av-faint); font-size:10px; line-height:1.55; }
      .av-page .av-codegraph-meta { display:flex; align-items:center; gap:16px; flex-wrap:wrap; padding:11px 14px; border-bottom:1px solid var(--av-line); color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-codegraph-meta span { display:flex; align-items:center; gap:5px; }
      .av-page .av-codegraph-meta b { color:var(--av-ink-2); font-weight:400; }
      .av-page .av-codegraph-meta .av-btn { margin-left:auto; }
      .av-page .av-graphify-loading { padding:28px 16px; color:var(--av-faint); font:10px var(--av-mono); text-align:center; }
      .av-page .av-graphify-error { margin:10px 14px; padding:8px 10px; border:1px solid rgba(226,102,74,.3); color:var(--av-danger); font:10px var(--av-mono); }
      .av-page .av-graphify-view { border-bottom:1px solid var(--av-line); background:var(--av-panel); }
      .av-page .av-graphify-head { display:flex; align-items:center; justify-content:space-between; gap:14px; flex-wrap:wrap; padding:12px 14px 8px; }
      .av-page .av-graphify-title { display:flex; align-items:baseline; gap:10px; flex-wrap:wrap; }
      .av-page .av-graphify-title b { color:var(--av-ink-2); font:400 16px var(--av-serif); }
      .av-page .av-graphify-title span { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-graphify-hint { color:var(--av-faint); font:10px var(--av-mono); font-style:normal; letter-spacing:.03em; }
      .av-page .av-graphify-meta { display:flex; align-items:center; gap:8px 16px; flex-wrap:wrap; padding:9px 14px; border-bottom:1px solid var(--av-line); background:var(--av-panel-2); color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-graphify-meta > span { display:inline-flex; align-items:center; gap:5px; min-width:0; }
      .av-page .av-graphify-meta b { color:var(--av-ink-2); font-weight:400; }
      .av-page .av-graphify-meta code { max-width:min(520px,48vw); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-graphify-meta .av-btn { margin-left:auto; }
      .av-page .av-graphify-open { display:inline-flex; align-items:center; justify-content:center; width:22px; height:22px; padding:0; border:1px solid var(--av-line-2); border-radius:1px; background:var(--av-panel); cursor:pointer; }
      .av-page .av-graphify-open:hover { border-color:var(--av-rust); }
      .av-page .av-graphify-open:disabled { opacity:.55; cursor:default; }
      .av-page .av-graphify-open-error { color:var(--av-danger); font:10px var(--av-mono); }
      .av-page .av-graphify-note { margin:0; padding:9px 14px 11px; border-bottom:1px solid var(--av-line); color:var(--av-faint); font:10px/1.65 var(--av-mono); }
      .av-page .av-graphify-rebuild { display:inline-flex; align-items:center; gap:5px; height:27px; padding:0 9px; border:1px solid var(--av-line-2); border-radius:1px; background:var(--av-panel); color:var(--av-ink-2); font:10px var(--av-mono); cursor:pointer; }
      .av-page .av-graphify-rebuild span { color:var(--av-rust); font-size:12px; line-height:1; }
      .av-page .av-graphify-rebuild:hover { border-color:var(--av-rust); }
      .av-page .av-graphify-rebuild:disabled { opacity:.55; cursor:default; }
      .av-page .av-graphify-controls { display:flex; align-items:center; gap:7px; flex-wrap:wrap; }
      .av-page .av-graphify-search { display:flex; align-items:center; gap:5px; height:27px; padding:0 8px; border:1px solid var(--av-line-2); border-radius:1px; background:var(--av-bg-soft); color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-graphify-search input { width:150px; border:0; outline:none; background:transparent; color:var(--av-ink-2); font:10px var(--av-mono); }
      .av-page .av-graphify-search input::placeholder { color:var(--av-faint); }
      .av-page .av-graphify-controls .av-select { height:27px; font:10px var(--av-mono); }
      .av-page .av-graphify-zoom { display:flex; gap:3px; }
      .av-page .av-graphify-zoom button { height:27px; min-width:27px; padding:0 7px; border:1px solid var(--av-line-2); border-radius:1px; background:var(--av-panel); color:var(--av-ink-2); font:10px var(--av-mono); cursor:pointer; }
      .av-page .av-graphify-zoom .av-graphify-level { min-width:42px; color:var(--av-muted); }
      .av-page .av-graphify-lock { display:inline-flex; align-items:center; justify-content:center; width:28px; height:27px; padding:0; border:1px solid var(--av-line-2); border-radius:1px; background:var(--av-panel); color:var(--av-faint); cursor:pointer; }
      .av-page .av-graphify-lock:hover { border-color:var(--av-line-3); color:var(--av-ink-2); }
      .av-page .av-graphify-lock.on { border-color:rgba(226,108,61,.55); background:rgba(226,108,61,.08); color:var(--av-rust); }
      .av-page .av-graphify-results { display:flex; align-items:center; gap:8px; flex-wrap:wrap; padding:0 14px 7px; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-graphify-results button { display:flex; align-items:baseline; gap:5px; max-width:260px; padding:2px 5px; border:1px solid var(--av-line); background:transparent; color:var(--av-ink-2); font:10px var(--av-mono); cursor:pointer; }
      .av-page .av-graphify-results button:hover { border-color:var(--av-rust); color:var(--av-rust); }
      .av-page .av-graphify-results em { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-faint); font-style:normal; }
      .av-page .av-graphify-canvas { position:relative; overflow:hidden; touch-action:none; cursor:grab; background-color:var(--av-af-paper); background-image:radial-gradient(var(--av-af-dot) .6px,transparent .7px); background-size:14px 14px; }
      .av-page .av-graphify-canvas:active { cursor:grabbing; }
      .av-page .av-graphify-canvas svg { display:block; width:100%; height:min(66vh,680px); }
      .av-page .av-graphify-edge { opacity:.36; stroke-width:1; }
      .av-page .av-graphify-edge.hot { opacity:.85; stroke-width:2; }
      .av-page .av-graphify-edge.dim { opacity:.04; }
      .av-page .av-graphify-node { cursor:pointer; }
      .av-page .av-graphify-node.dim { opacity:.12; }
      .av-page .av-graphify-node.hot circle { filter:drop-shadow(0 0 4px var(--av-rust)); }
      .av-page .av-graphify-label { fill:var(--av-ink-2); font:10px var(--av-mono); paint-order:stroke; stroke:var(--av-panel); stroke-width:3px; }
      .av-page .av-graphify-selected { position:absolute; top:12px; right:12px; width:min(300px,calc(100% - 24px)); max-height:calc(100% - 24px); overflow:auto; display:flex; flex-direction:column; gap:6px; padding:12px; border:1px solid var(--av-line-2); background:color-mix(in srgb,var(--av-panel) 94%,transparent); box-shadow:0 12px 34px rgba(0,0,0,.2); }
      .av-page .av-graphify-selected > b { color:var(--av-ink); font:400 19px var(--av-serif); word-break:break-word; }
      .av-page .av-graphify-selected > code { color:var(--av-muted); font:10px var(--av-mono); word-break:break-all; }
      .av-page .av-graphify-selected > p { margin:0; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-graphify-selected .av-af-close { align-self:flex-end; }
      .av-page .av-graphify-related { display:flex; flex-direction:column; gap:3px; margin-top:4px; padding-top:6px; border-top:1px solid var(--av-line); }
      .av-page .av-graphify-related button { display:flex; justify-content:space-between; gap:8px; padding:2px 0; border:0; background:transparent; color:var(--av-ink-2); font:10px var(--av-sans); text-align:left; cursor:pointer; }
      .av-page .av-graphify-related em { color:var(--av-faint); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-graphify-truncated { margin:0; padding:6px 14px 9px; color:var(--av-amber); font:10px var(--av-mono); }
      .av-page .av-graphify-report { border-bottom:1px solid var(--av-line); background:var(--av-panel); }
      .av-page .av-graphify-report-head { display:flex; align-items:flex-end; justify-content:space-between; gap:14px; padding:14px 16px 9px; border-bottom:1px solid var(--av-line); }
      .av-page .av-graphify-report-head b { display:block; margin-top:4px; color:var(--av-ink-2); font:400 20px var(--av-serif); }
      .av-page .av-graphify-report-head > span { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-graphify-report-body { max-height:560px; overflow:auto; padding:14px 18px 18px; }
      .av-page .av-md { color:var(--av-muted); font-size:12px; line-height:1.75; }
      .av-page .av-md h2, .av-page .av-md h3, .av-page .av-md h4, .av-page .av-md h5 { color:var(--av-ink-2); font-family:var(--av-serif); font-weight:400; line-height:1.3; margin:16px 0 6px; }
      .av-page .av-md h2 { font-size:22px; } .av-page .av-md h3 { font-size:17px; } .av-page .av-md h4 { font-size:14px; } .av-page .av-md h5 { font-size:12px; }
      .av-page .av-md p { margin:6px 0; }
      .av-page .av-md ul, .av-page .av-md ol { margin:5px 0 10px; padding-left:20px; }
      .av-page .av-md li { margin:2px 0; }
      .av-page .av-md code { color:var(--av-rust); font:10px var(--av-mono); }
      .av-page .av-md strong { color:var(--av-ink-2); font-weight:500; }
      .av-page .av-md a { color:var(--av-rust); text-decoration:none; border-bottom:1px solid var(--av-line-2); }
      .av-page .av-md a:hover { color:var(--av-ink); border-color:var(--av-rust); }
      .av-page .av-md h2, .av-page .av-md h3, .av-page .av-md h4 { scroll-margin-top:10px; }
      .av-page .av-md pre { overflow:auto; padding:9px; border:1px solid var(--av-line); background:var(--av-bg-soft); font:10px/1.6 var(--av-mono); }
      .av-page .av-md img { display:block; width:100%; max-width:100%; height:auto; margin:10px 0 14px; border:1px solid var(--av-line-2); background:var(--av-bg-soft); }
      .av-page .av-md .av-md-table-wrap { margin:10px 0 14px; overflow-x:auto; }
      .av-page .av-md table { width:100%; border-collapse:collapse; font-size:10.5px; line-height:1.55; }
      .av-page .av-md th, .av-page .av-md td { padding:5px 7px; border:1px solid var(--av-line); text-align:left; vertical-align:top; }
      .av-page .av-md th { color:var(--av-rust); background:var(--av-panel); font:10px var(--av-mono); font-weight:400; letter-spacing:.06em; }
      .av-page .av-md td { color:var(--av-muted); }
      .av-page .av-md th code, .av-page .av-md td code { font-size:10px; }
      .av-page .av-graphify-empty { padding:28px 16px; color:var(--av-faint); font:10px var(--av-mono); text-align:center; }
      .av-page .av-codegraph-graph { padding:12px 14px 8px; border-bottom:1px solid var(--av-line); background:var(--av-panel); }
      .av-page .av-codegraph-graph-head { display:flex; align-items:baseline; gap:10px; flex-wrap:wrap; }
      .av-page .av-codegraph-graph-head b { color:var(--av-ink-2); font:400 15px var(--av-serif); }
      .av-page .av-codegraph-graph-head span { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-codegraph-graph-head em { margin-left:auto; color:var(--av-faint); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-codegraph-legend { display:flex; align-items:center; gap:12px; flex-wrap:wrap; margin:8px 0 2px; color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-codegraph-legend span { display:inline-flex; align-items:center; gap:5px; }
      .av-page .av-codegraph-legend i { width:6px; height:6px; border-radius:50%; }
      .av-page .av-codegraph-legend em { color:var(--av-faint); font-style:normal; }
      .av-page .av-codegraph-graph svg { display:block; width:100%; height:auto; margin-top:4px; }
      .av-page .av-cg-edge path { opacity:.42; }
      .av-page .av-cg-edge.hot path { opacity:.95; stroke-width:3; }
      .av-page .av-cg-weight { fill:var(--av-faint); font:10px var(--av-mono); paint-order:stroke; stroke:var(--av-panel); stroke-width:3px; }
      .av-page .av-cg-node { cursor:default; transition:opacity .12s ease; }
      .av-page .av-cg-node rect { fill:var(--av-panel-2); stroke-width:1.2; }
      .av-page .av-cg-node.dim { opacity:.26; }
      .av-page .av-cg-node.hot rect { fill:color-mix(in srgb,var(--av-rust) 8%,var(--av-panel-2)); stroke-width:2; }
      .av-page .av-cg-node-name { fill:var(--av-ink-2); font:10px var(--av-sans); }
      .av-page .av-cg-node-kind { fill:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-codegraph-graph-empty { margin:12px 14px; padding:24px; border:1px dashed var(--av-line-2); color:var(--av-faint); font-size:11px; text-align:center; }
      .av-page .av-codegraph-empty { display:flex; flex-direction:column; align-items:center; gap:12px; padding:44px 24px; text-align:center; color:var(--av-muted); font-size:12px; }
      .av-page .av-codegraph-empty p { margin:0; max-width:620px; line-height:1.7; }
      .av-page .av-codegraph-job { padding:13px 15px 12px; border-bottom:1px solid var(--av-line); background:var(--av-panel-2); }
      .av-page .av-codegraph-job-head { display:flex; align-items:flex-start; justify-content:space-between; gap:14px; }
      .av-page .av-codegraph-job-head b { display:block; margin-top:4px; color:var(--av-ink); font:400 19px/1.2 var(--av-serif); }
      .av-page .av-codegraph-job-head em { color:var(--av-faint); font:10px var(--av-mono); font-style:normal; white-space:nowrap; }
      .av-page .av-codegraph-job .av-progress { height:4px; margin:9px 0 6px; }
      @keyframes avCgStripe { from { background-position:0 0; } to { background-position:14px 0; } }
      .av-page .av-codegraph-job.running .av-progress i { background-image:linear-gradient(45deg,rgba(255,255,255,.22) 25%,transparent 25%,transparent 50%,rgba(255,255,255,.22) 50%,rgba(255,255,255,.22) 75%,transparent 75%,transparent); background-size:14px 14px; animation:avCgStripe .8s linear infinite; }
      .av-page .av-codegraph-job-stage { margin:6px 0 0; color:var(--av-muted); font-size:10.5px; line-height:1.5; }
      .av-page .av-codegraph-stages { display:flex; flex-wrap:wrap; gap:5px; margin-top:8px; }
      .av-page .av-codegraph-stage { padding:2px 6px; border:1px solid var(--av-line-2); border-radius:1px; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-codegraph-stage.ok { color:var(--av-sage); border-color:rgba(122,146,92,.38); }
      .av-page .av-codegraph-stage.running { color:var(--av-rust); border-color:rgba(226,108,61,.45); }
      .av-page .av-codegraph-stage.failed { color:var(--av-danger); border-color:rgba(226,102,74,.4); }
      .av-page .av-codegraph-job-note { margin:7px 0 0; color:var(--av-faint); font:10px var(--av-mono); line-height:1.6; }
      .av-page .av-codegraph-error { display:block; margin-top:8px; padding:8px 10px; border:1px solid rgba(226,102,74,.35); background:rgba(226,102,74,.05); color:var(--av-danger); font:10px/1.6 var(--av-mono); white-space:pre-wrap; }
      .av-page .av-codegraph-insight { padding:14px 15px; border-top:1px solid var(--av-line); background:var(--av-panel); }
      .av-page .av-codegraph-insight-head { display:flex; align-items:baseline; justify-content:space-between; gap:10px; margin-bottom:7px; }
      .av-page .av-codegraph-insight-head b { color:var(--av-ink-2); font:400 16px var(--av-serif); }
      .av-page .av-codegraph-insight-head em { color:var(--av-faint); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-codegraph-insight > p { margin:0 0 10px; color:var(--av-muted); font-size:11.5px; line-height:1.7; }
      .av-page .av-codegraph-insight-group { margin-top:9px; }
      .av-page .av-codegraph-insight-group > span { display:block; margin-bottom:4px; color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.1em; text-transform:uppercase; }
      .av-page .av-codegraph-insight-group > div { display:grid; grid-template-columns:minmax(120px,auto) minmax(0,1fr); gap:10px; padding:4px 0; border-bottom:1px solid var(--av-line); }
      .av-page .av-codegraph-insight-group b { color:var(--av-ink-2); font:10px var(--av-mono); font-weight:400; }
      .av-page .av-codegraph-insight-group em { color:var(--av-muted); font:10px var(--av-sans); font-style:normal; line-height:1.55; }
      .av-page .av-project-head .av-head-actions { gap:4px; padding:4px; border:1px solid var(--av-line); border-radius:2px; background:var(--av-panel-2); }
      .av-page .av-project-head .av-head-actions .av-select,
      .av-page .av-project-head .av-head-actions .av-btn { height:32px; border-color:transparent; background:transparent; }
      .av-page .av-project-head .av-head-actions .av-select { color:var(--av-ink-2); font:10px var(--av-mono); }
      .av-page .av-version-select { position:relative; }
      .av-page .av-version-trigger { display:flex; align-items:center; gap:8px; height:32px; padding:0 9px; border:1px solid transparent; border-radius:1px; background:transparent; color:var(--av-ink-2); font:10px var(--av-mono); cursor:pointer; white-space:nowrap; }
      .av-page .av-version-trigger:hover { border-color:var(--av-line-2); background:var(--av-panel); }
      .av-page .av-version-trigger i { color:var(--av-faint); font-style:normal; font-size:11px; line-height:1; transition:transform .12s ease; }
      .av-page .av-version-trigger i.open { transform:rotate(180deg); }
      .av-page .av-version-menu { position:absolute; right:0; top:calc(100% + 7px); z-index:60; min-width:224px; padding:4px; border:1px solid var(--av-line-2); border-radius:2px; background:var(--av-panel); box-shadow:0 18px 44px rgba(0,0,0,.26); animation:av-pop .12s ease-out; }
      .av-page .av-version-option { display:grid; grid-template-columns:14px 46px minmax(78px,1fr) auto; align-items:center; gap:7px; width:100%; padding:8px; border:0; border-radius:1px; background:transparent; color:var(--av-muted); font:10px var(--av-mono); text-align:left; cursor:pointer; }
      .av-page .av-version-option:hover, .av-page .av-version-option:focus-visible { outline:none; background:var(--av-panel-2); color:var(--av-ink); }
      .av-page .av-version-option.on { background:color-mix(in srgb,var(--av-rust) 9%,var(--av-panel)); color:var(--av-ink); }
      .av-page .av-version-check { color:var(--av-rust); font-size:10px; text-align:center; }
      .av-page .av-version-option b { color:var(--av-ink-2); font-weight:400; }
      .av-page .av-version-option em { color:var(--av-muted); font-style:normal; }
      .av-page .av-version-option small { color:var(--av-faint); font-size:10px; }
      @keyframes av-pop { from { opacity:0; transform:translateY(-3px); } to { opacity:1; transform:translateY(0); } }
      .av-page .av-compare-dialog { position:relative; width:min(720px,calc(100vw - 48px)); padding:24px 26px 20px; border:1px solid var(--av-line-2); border-radius:3px; background:var(--av-panel); box-shadow:0 40px 120px rgba(0,0,0,.45); }
      .av-page .av-compare-dialog-head { display:flex; align-items:flex-start; justify-content:space-between; gap:18px; }
      .av-page .av-compare-dialog-head h2 { margin:7px 0 6px; color:var(--av-ink); font:400 28px/1.15 var(--av-serif); letter-spacing:-.02em; }
      .av-page .av-compare-dialog-head p { margin:0; max-width:540px; color:var(--av-muted); font-size:12px; line-height:1.65; }
      .av-page .av-compare-picks { display:grid; grid-template-columns:minmax(0,1fr) auto minmax(0,1fr); align-items:end; gap:12px; margin-top:20px; padding:12px; border:1px solid var(--av-line); border-radius:2px; background:var(--av-panel-2); }
      .av-page .av-compare-picks label { display:flex; flex-direction:column; gap:7px; min-width:0; }
      .av-page .av-compare-picks label > span { color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.1em; text-transform:uppercase; }
      .av-page .av-compare-picks .av-version-select { width:100%; }
      .av-page .av-compare-picks .av-version-trigger { width:100%; height:34px; justify-content:space-between; border-color:var(--av-line-2); background:var(--av-panel); }
      .av-page .av-compare-picks .av-version-menu { left:0; right:auto; width:100%; }
      .av-page .av-compare-picks > i { color:var(--av-rust); font:15px var(--av-serif); font-style:normal; padding-bottom:8px; }
      .av-page .av-compare-history { margin-top:18px; }
      .av-page .av-compare-history-head { display:flex; align-items:center; justify-content:space-between; padding-bottom:7px; border-bottom:1px solid var(--av-line); color:var(--av-muted); font-size:11px; }
      .av-page .av-compare-history-head span { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-compare-history-item { display:grid; grid-template-columns:auto minmax(0,1fr) auto; align-items:center; gap:12px; width:100%; padding:9px 0; border:0; border-bottom:1px solid var(--av-line); background:transparent; color:var(--av-ink-2); text-align:left; cursor:pointer; }
      .av-page .av-compare-history-item:hover { background:color-mix(in srgb,var(--av-rust-soft) 34%,transparent); }
      .av-page .av-compare-history-item span { font:10px var(--av-mono); white-space:nowrap; }
      .av-page .av-compare-history-item em { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-faint); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-compare-history-item i { color:var(--av-rust); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-compare-history > p { margin:12px 0 0; color:var(--av-faint); font-size:11px; }
      .av-page .av-compare-dialog-foot { display:flex; align-items:center; justify-content:space-between; gap:14px; margin-top:20px; padding-top:14px; border-top:1px solid var(--av-line); color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-compare-dialog-foot > div { display:flex; gap:8px; }
      .av-page .av-compare-report { margin-top:14px; padding:22px 24px; border:1px solid var(--av-line); border-radius:2px; background:var(--av-panel); }
      .av-page .av-report-head { display:flex; align-items:flex-start; justify-content:space-between; gap:18px; padding-bottom:16px; border-bottom:1px solid var(--av-line); }
      .av-page .av-report-head h2 { margin:8px 0 6px; color:var(--av-ink); font:400 34px/1.15 var(--av-serif); letter-spacing:-.03em; }
      .av-page .av-report-head p { margin:0; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-report-actions { display:flex; gap:7px; flex:0 0 auto; }
      .av-page .av-report-summary { display:flex; align-items:flex-start; gap:14px; padding:18px 0; border-bottom:1px solid var(--av-line); }
      .av-page .av-report-verdict { flex:0 0 auto; padding:4px 9px; border:1px solid var(--av-line-2); border-radius:1px; color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-report-verdict.good { border-color:rgba(122,146,92,.5); color:var(--av-sage); }
      .av-page .av-report-verdict.bad { border-color:rgba(226,102,74,.5); color:var(--av-danger); }
      .av-page .av-report-verdict.warn { border-color:rgba(201,154,67,.5); color:var(--av-amber); }
      .av-page .av-report-summary p { margin:0; color:var(--av-ink-2); font-size:13px; line-height:1.8; }
      .av-page .av-report-section { padding:16px 0 0; }
      .av-page .av-report-section h3 { margin:0 0 9px; color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.12em; text-transform:uppercase; }
      .av-page .av-report-section ul { margin:0; padding:0; list-style:none; display:grid; gap:7px; }
      .av-page .av-report-section li { position:relative; padding-left:13px; color:var(--av-muted); font-size:12px; line-height:1.7; }
      .av-page .av-report-section li::before { content:"—"; position:absolute; left:0; color:var(--av-rust); }
      .av-page .av-report-section p { margin:0; color:var(--av-muted); font-size:12px; line-height:1.8; }
      .av-page .av-report-changes { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
      .av-page .av-report-change { padding:11px 12px; border:1px solid var(--av-line); border-left:2px solid var(--av-line-3); background:var(--av-panel-2); }
      .av-page .av-report-change.positive { border-left-color:var(--av-sage); }
      .av-page .av-report-change.negative { border-left-color:var(--av-danger); }
      .av-page .av-report-change > span { color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.08em; text-transform:uppercase; }
      .av-page .av-report-change b { display:block; margin-top:4px; color:var(--av-ink-2); font:400 13px var(--av-sans); }
      .av-page .av-report-change p { margin:4px 0 0; color:var(--av-muted); font-size:11px; line-height:1.6; }
      .av-page .av-report-columns { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:22px; }
      @media (max-width:760px) { .av-page .av-compare-picks, .av-page .av-report-changes, .av-page .av-report-columns { grid-template-columns:1fr; } .av-page .av-compare-picks > i { display:none; } .av-page .av-report-head { flex-direction:column; } }
      .av-page .av-project-head .av-head-actions .av-btn:hover { background:var(--av-panel); border-color:var(--av-line-2); }
      .av-page .av-project-head .av-head-actions .av-btn.primary { background:var(--av-rust); border-color:var(--av-rust); color:var(--av-on-rust); }
      .av-page .av-project-head .av-head-actions .av-btn.primary:hover { background:color-mix(in srgb,var(--av-rust) 88%,var(--av-ink)); }

      .av-page .av-chip { font-size:10px; }
      .av-page .av-back { font-size:12px; }
      .av-page .av-tabs .av-tab, .av-page .av-tab { font-size:12px; padding:11px 15px; }
      .av-page .av-section-head { font-size:19px; }
      .av-page .av-section-head span { font-size:10px; }
      .av-page .av-tr { font-size:12px; padding:11px 18px; }
      .av-page .av-tr.head { font-size:10px; }
      .av-page .av-tr b { font-size:12px; }
      .av-page .av-kv span { font-size:10px; }
      .av-page .av-kv b { font-size:20px; }
      .av-page .av-risk strong { font-size:13px; }
      .av-page .av-risk span { font-size:12px; }
      .av-page .av-collapse summary { font-size:12px; padding:12px 18px; }
      .av-page .av-collapse-body { font-size:12px; }
      .av-page .av-foot { font-size:11px; margin-top:auto; padding-top:24px; }
      .av-page .av-empty, .av-page .av-loading { font-size:13px; }
      .av-page .av-segment { display:flex; flex-wrap:wrap; gap:4px; margin-left:auto; }
      .av-page .av-segment button { height:30px; padding:0 10px; border:1px solid var(--av-line-2); border-radius:2px; background:transparent; color:var(--av-muted); font:10px var(--av-mono); cursor:pointer; }
      .av-page .av-segment button:hover { color:var(--av-ink-2); border-color:var(--av-line-3); }
      .av-page .av-segment button.on { color:var(--av-on-rust); background:var(--av-rust); border-color:var(--av-rust); }
      .av-page .av-model-picker { display:flex; gap:6px; margin-left:auto; }
      .av-page .av-model-picker .av-select { max-width:170px; }
      .av-page .av-settings-warning { margin:8px 0 0; padding:8px 9px; border:1px solid rgba(226,102,74,.3); border-radius:2px; background:rgba(226,102,74,.06); color:var(--av-danger); font:10px/1.6 var(--av-mono); }
      .av-page .av-sync-pill.down i { background:var(--av-danger); }
      .av-page .av-sync-pill.checking i { background:var(--av-amber); }
      .av-page .av-health { display:flex; align-items:center; gap:9px; margin-left:auto; }
      .av-page .av-health-dot { display:inline-flex; align-items:center; gap:5px; color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-health-dot::before { content:""; width:6px; height:6px; border-radius:50%; background:var(--av-faint); }
      .av-page .av-health-dot.online { color:var(--av-sage); }
      .av-page .av-health-dot.online::before { background:var(--av-sage); }
      .av-page .av-health-dot.offline { color:var(--av-danger); }
      .av-page .av-health-dot.offline::before { background:var(--av-danger); }
      .av-page .av-health-dot.checking { color:var(--av-amber); }
      .av-page .av-health-dot.checking::before { background:var(--av-amber); }
      .av-page .av-health em { color:var(--av-faint); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-sync-pill.off i { background:var(--av-faint); }
      .av-page .av-plugin-grid { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:14px; margin-top:22px; }
      .av-page .av-plugin-card { display:flex; flex-direction:column; min-height:190px; padding:18px; border:1px solid var(--av-line); border-radius:2px; background:var(--av-panel); }
      .av-page .av-plugin-head { display:flex; align-items:flex-start; justify-content:space-between; gap:10px; }
      .av-page .av-plugin-kicker { color:var(--av-rust); font:10px var(--av-mono); letter-spacing:.1em; }
      .av-page .av-plugin-card h2 { margin:5px 0 0; color:var(--av-ink); font:400 25px var(--av-serif); }
      .av-page .av-plugin-card p { margin:14px 0 0; color:var(--av-muted); font-size:12px; line-height:1.7; }
      .av-page .av-plugin-path { display:flex; align-items:center; gap:8px; margin-top:auto; padding-top:10px; }
      .av-page .av-plugin-path code { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-plugin-path .av-btn { flex:0 0 auto; }
      .av-page .av-plugin-foot { display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin-top:12px; padding-top:11px; border-top:1px solid var(--av-line); color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-plugin-children { display:flex; gap:4px; }
      .av-page .av-plugin-children em { padding:2px 5px; border:1px solid var(--av-line-2); border-radius:1px; color:var(--av-muted); font-style:normal; }
      .av-page .av-plugin-head-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
      .av-page .av-plugin-onboard { display:flex; flex-direction:column; gap:4px; margin-top:16px; padding:11px 14px; border:1px solid rgba(217,168,78,.45); background:rgba(217,168,78,.06); color:var(--av-ink-2); font-size:11px; line-height:1.6; }
      .av-page .av-plugin-onboard b { color:var(--av-amber); font:10px var(--av-mono); }
      .av-page .av-plugin-onboard-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-top:5px; }
      .av-page .av-url-row { display:flex; align-items:center; gap:7px; min-width:0; }
      .av-page .av-url-row .av-api-input { min-width:0; flex:1; }
      .av-page .av-url-status { color:var(--av-faint); font:10px var(--av-mono); white-space:nowrap; }
      .av-page .av-url-status.ok { color:var(--av-sage); }
      .av-page .av-url-status.error { color:var(--av-danger); white-space:normal; }
      .av-page .av-plugin-version { display:flex; align-items:center; gap:8px; margin-top:12px; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-plugin-version em { color:var(--av-amber); font-style:normal; }
      .av-page .av-plugin-version { margin-top:10px; }
      .av-page .av-plugin-job { margin-top:10px; }
      .av-page .av-plugin-job-row { display:flex; justify-content:space-between; gap:8px; color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-plugin-job-row em { color:var(--av-faint); font-style:normal; }
      .av-page .av-plugin-error { display:block; margin-top:8px; color:var(--av-danger); font:10px/1.5 var(--av-mono); }
      .av-page .av-plugin-actions { display:flex; gap:6px; margin-left:auto; }
      .av-page .av-icon-btn { display:inline-flex; align-items:center; justify-content:center; flex:0 0 auto; width:26px; height:26px; padding:0; border:1px solid var(--av-line-2); border-radius:1px; background:var(--av-panel); color:var(--av-faint); cursor:pointer; }
      .av-page .av-icon-btn:hover { border-color:var(--av-rust); color:var(--av-rust); }
      .av-page .av-plugin-source { color:var(--av-faint); }
      .av-page .av-copy-btn { display:inline-flex; align-items:center; justify-content:center; flex:0 0 auto; width:24px; height:24px; padding:0; border:0; background:transparent; color:var(--av-faint); cursor:pointer; }
      .av-page .av-copy-btn:hover { color:var(--av-rust); }
      .av-page .av-plugin-kind { padding:1px 5px; border:1px solid var(--av-line-2); border-radius:1px; color:var(--av-muted); font-size:10px; }
      @media (max-width:1000px) { .av-page .av-plugin-grid { grid-template-columns:1fr; } }
      .av-page .av-settings-grid { grid-template-columns:minmax(0,1fr) 320px; margin-top:24px; }
      .av-page .av-panel-title { font-size:19px; }
      .av-page .av-panel-head { padding:13px 17px; }
      .av-page .av-panel-body { padding:0 17px; }
      .av-page .av-setting-row { padding:15px 0; }
      .av-page .av-sr-main b { font-size:14px; }
      .av-page .av-sr-main span { font-size:12px; line-height:1.6; }
      .av-page .av-sr-val { font-size:11px; padding:5px 9px; }
      .av-page .av-api-input { height:34px; font-size:12px; width:min(260px,55%); }
      .av-page .av-switch { width:38px; height:22px; border-radius:12px; }
      .av-page .av-switch i { width:16px; height:16px; top:2px; left:2px; }
      .av-page .av-switch.on i { left:18px; }
      .av-page .av-save-row { padding:14px 0; }
      .av-page .av-about { padding:18px; }
      .av-page .av-about p { font-size:12px; }
      .av-page .av-stat-row { font-size:10px; padding:8px 0; }
      .av-page .av-code-block { font-size:11px; line-height:1.8; }
      .av-page .av-rail-head { font-size:17px; }
      .av-page .av-attn strong { font-size:13px; }
      .av-page .av-attn span { font-size:10px; }
      .av-page .av-act span, .av-page .av-act em { font-size:10px; }
      .av-page .av-act b { font-size:12px; }
      .av-page .av-rail-empty { font-size:11px; }
      .av-page .av-impact, .av-page .av-compare { font-size:12px; }
      .av-page .av-impact-body span, .av-page .av-compare-kpis span { font-size:10px; }
      .av-page .av-impact-body strong, .av-page .av-compare-kpis b { font-size:12px; }
      .av-page .av-compare-kpis em, .av-page .av-change { font-size:10px; }
      .av-page .av-sync-note, .av-page .av-error { font-size:11px; }
      .av-page .av-folder-head h2 { font-size:26px; }
      .av-page .av-folder-path, .av-page .av-folder-crumbs button, .av-page .av-folder-entry, .av-page .av-folder-foot { font-size:12px; }
      .av-page .av-matrix .av-row { grid-template-columns:minmax(200px,2fr) 96px 110px 120px 50px 60px 70px minmax(165px,auto); }
      .av-page .av-topbar { display:flex; align-items:center; gap:18px; min-height:56px; margin:-2px 0 18px; padding:0 0 12px; border-bottom:1px solid var(--av-line-2); }
      .av-page .av-brand { display:flex; align-items:center; gap:10px; flex:0 0 auto; }
      .av-page .av-brand-mark { width:36px; height:36px; display:grid; place-items:center; border:1px solid var(--av-line-2); border-radius:50%; background:var(--av-rust-soft); color:var(--av-rust); }
      .av-page .av-brand b { display:block; color:var(--av-ink); font:400 20px/1 var(--av-serif); letter-spacing:-.02em; }
      .av-page .av-brand small { display:block; margin-top:4px; color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.08em; }
      .av-page .av-breadcrumb { display:flex; align-items:center; gap:9px; min-width:0; color:var(--av-faint); font:12px var(--av-mono); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .av-page .av-breadcrumb i { color:var(--av-line-3); font-style:normal; }
      .av-page .av-breadcrumb strong { color:var(--av-ink-2); font-weight:400; text-transform:uppercase; letter-spacing:.04em; overflow:hidden; text-overflow:ellipsis; }
      .av-page .av-breadcrumb button { display:inline-flex; align-items:center; gap:5px; padding:0; border:0; background:transparent; color:var(--av-faint); font:inherit; cursor:pointer; }
      .av-page .av-home-ico { display:inline-flex; color:currentColor; }
      .av-page .av-breadcrumb button:hover { color:var(--av-ink); }
      .av-page .av-breadcrumb-subpage { color:var(--av-muted) !important; letter-spacing:.02em !important; text-transform:none !important; }
      .av-page .av-top-actions { display:flex; align-items:center; gap:9px; margin-left:auto; flex:0 0 auto; }
      .av-page .av-search { display:flex; align-items:center; gap:7px; width:250px; height:34px; padding:0 9px; border:1px solid var(--av-line-2); border-radius:2px; background:var(--av-panel); color:var(--av-faint); }
      .av-page .av-search > span { font:15px var(--av-serif); line-height:1; color:var(--av-muted); }
      .av-page .av-search input { min-width:0; flex:1; height:100%; border:0; outline:none; background:transparent; color:var(--av-ink-2); font:12px var(--av-mono); }
      .av-page .av-search input::placeholder { color:var(--av-faint); }
      .av-page .av-search kbd { padding:1px 4px; border:1px solid var(--av-line-2); border-radius:2px; color:var(--av-faint); font:10px var(--av-mono); white-space:nowrap; }
      .av-page .av-sync-pill { display:flex; align-items:center; gap:6px; height:30px; padding:0 10px; border:1px solid var(--av-line-2); border-radius:20px; color:var(--av-muted); font:10px var(--av-mono); white-space:nowrap; }
      .av-page .av-sync-pill i { width:6px; height:6px; border-radius:50%; background:var(--av-sage); }
      .av-page .av-model-pill { display:inline-flex; align-items:center; gap:6px; height:30px; padding:0 10px; border:1px solid var(--av-line-2); border-radius:20px; background:transparent; color:var(--av-muted); font:10px var(--av-mono); white-space:nowrap; cursor:pointer; }
      .av-page .av-model-pill i { width:6px; height:6px; border-radius:50%; background:var(--av-faint); }
      .av-page .av-model-pill:hover { color:var(--av-ink); border-color:var(--av-line-3); }
      .av-page .av-model-pill.checking i { background:var(--av-amber); }
      .av-page .av-model-pill.ok { color:var(--av-sage); border-color:color-mix(in srgb,var(--av-sage) 40%,transparent); }
      .av-page .av-model-pill.ok i { background:var(--av-sage); }
      .av-page .av-model-pill.error { color:var(--av-danger); border-color:color-mix(in srgb,var(--av-danger) 40%,transparent); }
      .av-page .av-model-pill.error i { background:var(--av-danger); }
      .av-page .av-model-pill:disabled { opacity:.7; cursor:default; }
      .av-page .av-add-btn { height:34px; }
      .av-page .av-action-group { display:flex; align-items:center; gap:2px; padding:3px; border:1px solid var(--av-line-2); border-radius:4px; background:var(--av-panel); }
      .av-page .av-tool-btn { display:inline-flex; align-items:center; justify-content:center; gap:5px; height:28px; padding:0 8px; border:0; border-radius:2px; background:transparent; color:var(--av-muted); font:10px var(--av-mono); cursor:pointer; white-space:nowrap; }
      .av-page .av-tool-btn:hover { color:var(--av-ink); background:var(--av-panel-2); }
      .av-page .av-tool-btn.icon-only { width:30px; padding:0; font-size:15px; font-family:var(--av-sans); }
      .av-page .av-tool-btn em { font-style:normal; }
      .av-page .av-top-actions { gap:8px; }
      .av-page .av-icon-btn { width:32px; height:32px; border:1px solid var(--av-line-2); border-radius:50%; background:transparent; color:var(--av-muted); font:16px var(--av-serif); cursor:pointer; }
      .av-page .av-icon-btn:hover { color:var(--av-ink); border-color:var(--av-line-3); }
      .av-page .av-avatar { display:grid; place-items:center; width:32px; height:32px; border-radius:50%; background:var(--av-ink-2); color:var(--av-bg); font:10px var(--av-mono); letter-spacing:.04em; }
      @media (max-width:1200px) { .av-page .av-search { width:190px; } }
      @media (max-width:800px) { .av-page .av-sync-pill { display:none; } .av-page .av-search { width:150px; } .av-page .av-brand small { display:none; } }
      .av-page, .av-page *, .av-page *::before, .av-page *::after { box-sizing:border-box; }
      .av-page .av-actions { flex:0 0 auto; gap:8px; }
      .av-page .av-btn.danger { color:var(--av-danger); border-color:rgba(226,102,74,.35); background:transparent; }
      .av-page .av-btn.danger:hover { color:var(--av-danger); border-color:var(--av-danger); background:rgba(226,102,74,.06); }
      .av-page .av-overview { display:flex; flex-direction:column; gap:14px; align-items:stretch; width:100%; }
      .av-page .av-list.av-matrix { width:100%; }
      .av-page .av-rail { display:grid; grid-template-columns:1fr 1fr; gap:14px; }
      .av-page .av-matrix .av-row { grid-template-columns:minmax(200px,2fr) 92px 100px 100px 48px 55px 60px minmax(190px,auto); }
      .av-page .av-actions { flex-wrap:nowrap; }
      .av-page .av-section-title { display:flex; align-items:baseline; justify-content:space-between; gap:12px; margin:18px 0 8px; }
      .av-page .av-section-title h2 { margin:0; color:var(--av-ink); font:400 22px var(--av-serif); }
      .av-page .av-section-title span { color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.12em; }
      .av-page .av-info-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:14px; margin-top:18px; }
      .av-page .av-info-card { padding:16px; border:1px solid var(--av-line); border-radius:2px; background:var(--av-panel); }
      .av-page .av-info-card h3 { margin:10px 0 5px; color:var(--av-ink-2); font:400 17px var(--av-serif); }
      .av-page .av-info-card p { margin:0; color:var(--av-muted); font-size:12px; line-height:1.7; }
      .av-page .av-heading h1 { font-size:clamp(32px,3.4vw,40px); }
      .av-page .av-heading { margin:8px 0 4px; }
      .av-page .av-heading p { font-size:13px; max-width:820px; }
      .av-page .av-stats { margin:14px 0 12px; }
      .av-page .av-stat { padding:14px 18px; }
      .av-page .av-stat b { font-size:31px; }
      @media (max-width:980px) { .av-page .av-rail { grid-template-columns:1fr; } .av-page .av-info-grid { grid-template-columns:1fr; } .av-page .av-matrix .av-row { grid-template-columns:minmax(170px,2fr) 86px minmax(150px,auto); } .av-page .av-matrix .av-row > :nth-child(3), .av-page .av-matrix .av-row > :nth-child(4), .av-page .av-matrix .av-row > :nth-child(5), .av-page .av-matrix .av-row > :nth-child(6), .av-page .av-matrix .av-row > :nth-child(7) { display:none; } }



      /* Business process */
      .av-page .av-pc { display:flex; flex-direction:column; gap:12px; padding:12px 0 24px; }
      .av-page .av-pc-head { display:flex; justify-content:space-between; align-items:flex-start; gap:16px; }
      .av-page .av-pc-title h2 { margin:4px 0 0; color:var(--av-ink); font:400 26px/1.15 var(--av-serif); }
      .av-page .av-pc-title p { margin:6px 0 0; max-width:74ch; color:var(--av-faint); font:11px/1.7 var(--av-sans); }
      .av-page .av-pc-actions { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
      .av-page .av-pc-banner { border:1px solid var(--av-line-2); background:var(--av-panel-2); padding:10px 12px; display:grid; gap:8px; }
      .av-page .av-pc-banner-row { display:flex; align-items:center; gap:8px; color:var(--av-ink-2); font:11px var(--av-sans); }
      .av-page .av-pc-banner small { color:var(--av-faint); font:10px/1.6 var(--av-mono); }
      .av-page .av-pc-kpis { display:grid; grid-template-columns:repeat(auto-fit,minmax(140px,1fr)); gap:10px; }
      .av-page .av-pc-kpi { border:1px solid var(--av-line); background:var(--av-panel); padding:10px 12px; display:grid; gap:2px; }
      .av-page .av-pc-kpi b { color:var(--av-ink); font:400 22px/1.1 var(--av-serif); }
      .av-page .av-pc-kpi span { color:var(--av-muted); font:10px var(--av-mono); letter-spacing:.06em; }
      .av-page .av-pc-section { border:1px solid var(--av-line); background:var(--av-panel); }
      .av-page .av-pc-section-head { display:flex; justify-content:space-between; align-items:center; gap:12px; padding:11px 14px; border-bottom:1px solid var(--av-line); }
      .av-page .av-pc-section-head b { color:var(--av-ink-2); font:400 16px var(--av-serif); }
      .av-page .av-pc-section-head span { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-pc-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(300px,1fr)); gap:14px; padding:14px; align-items:stretch; }
      .av-page .av-pc-card { display:flex; flex-direction:column; gap:9px; border:1px solid var(--av-line); background:var(--av-panel); padding:14px 15px 15px; text-align:left; transition:border-color .15s ease, box-shadow .15s ease; }
      .av-page button.av-pc-card { cursor:pointer; font:inherit; color:inherit; }
      .av-page .av-pc-card:hover { border-color:var(--av-line-3); box-shadow:0 6px 18px rgba(20,16,10,.07); }
      .av-page button.av-pc-card:hover { border-color:var(--av-rust); }
      .av-page button.av-pc-card:hover .av-pc-open { color:var(--av-rust); }
      .av-page .av-pc-card.candidate { border-left:3px solid var(--av-rust); }
      .av-page .av-pc-card.candidate:hover { border-color:var(--av-rust); box-shadow:0 6px 18px rgba(181,86,63,.12); }
      .av-page .av-pc-card-head { display:flex; justify-content:space-between; align-items:flex-start; gap:10px; }
      .av-page .av-pc-card-title { display:grid; gap:3px; min-width:0; }
      .av-page .av-pc-card-kicker { color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.14em; text-transform:uppercase; }
      .av-page .av-pc-card-head h3 { margin:0; color:var(--av-ink); font:400 18px/1.2 var(--av-serif); }
      .av-page .av-pc-card-desc { margin:0; color:var(--av-muted); font:11.5px/1.65 var(--av-sans); display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
      .av-page .av-pc-card-field { display:grid; gap:4px; }
      .av-page .av-pc-card-field > span { color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.1em; text-transform:uppercase; }
      .av-page .av-pc-card-foot { display:flex; gap:6px; flex-wrap:wrap; margin-top:auto; padding-top:2px; }
      .av-page .av-pc-card-foot .av-btn.subtle { border-color:transparent; color:var(--av-faint); }
      .av-page .av-pc-card-foot .av-btn.subtle:hover { border-color:var(--av-line-2); color:var(--av-muted); }
      .av-page .av-pc-card-footline { display:flex; justify-content:space-between; align-items:center; gap:10px; margin-top:auto; padding-top:9px; border-top:1px dashed var(--av-line); }
      .av-page .av-pc-card-footline em { color:var(--av-faint); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-pc-open { color:var(--av-muted); font:10px var(--av-mono); letter-spacing:.06em; transition:color .15s ease; }
      .av-page .av-pc-card-del { margin-left:auto; border:0; background:none; padding:0; color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.06em; cursor:pointer; }
      .av-page .av-pc-card-del:hover { color:var(--av-danger); text-decoration:underline; }
      .av-page .av-pc-metrics { display:flex; flex-wrap:wrap; gap:16px; align-items:baseline; }
      .av-page .av-pc-metrics span { display:inline-flex; align-items:baseline; gap:4px; color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-pc-metrics b { color:var(--av-ink); font:400 16px/1 var(--av-serif); }
      .av-page .av-pc-metrics .warn, .av-page .av-pc-metrics .warn b { color:var(--av-amber); }
      .av-page .av-pc-card-hint { color:var(--av-amber); font:10px/1.65 var(--av-mono); }
      .av-page .av-pc-confidence { display:inline-flex; align-items:center; gap:6px; flex:0 0 auto; padding-top:3px; }
      .av-page .av-pc-confidence .meter { display:block; width:36px; height:4px; background:var(--av-line); }
      .av-page .av-pc-confidence .meter i { display:block; height:100%; background:var(--av-rust); }
      .av-page .av-pc-confidence em { color:var(--av-muted); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-pc-status { padding:1px 6px; border:1px solid var(--av-line-2); color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-pc-status.ready { border-color:var(--av-rust); color:var(--av-rust); }
      .av-page .av-pc-status.running, .av-page .av-pc-status.queued { border-color:var(--av-amber); color:var(--av-amber); }
      .av-page .av-pc-status.running::before, .av-page .av-pc-status.queued::before { content:''; display:inline-block; width:5px; height:5px; margin-right:5px; border-radius:50%; background:currentColor; animation:av-pc-pulse 1.2s ease-in-out infinite; }
      @keyframes av-pc-pulse { 0%,100% { opacity:.25 } 50% { opacity:1 } }
      .av-page .av-pc-status.failed, .av-page .av-pc-status.interrupted { border-color:var(--av-danger); color:var(--av-danger); }
      .av-page .av-pc-paths { display:flex; flex-wrap:wrap; gap:4px; }
      .av-page .av-pc-paths code { border:1px solid var(--av-line); padding:2px 6px; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-pc-evidence { display:grid; gap:5px; }
      .av-page .av-pc-evidence div { display:grid; gap:2px; min-width:0; }
      .av-page .av-pc-evidence code { color:var(--av-ink-2); font:10px/1.5 var(--av-mono); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .av-page .av-pc-evidence em { display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; color:var(--av-faint); font:10px/1.55 var(--av-mono); font-style:normal; }
      .av-page .av-pc-empty { border:1px dashed var(--av-line-2); padding:36px 20px; display:grid; gap:12px; justify-items:center; text-align:center; color:var(--av-muted); font:12px/1.7 var(--av-sans); }
      .av-page .av-pc-empty-actions { display:flex; gap:8px; }
      .av-page .av-pc-crumbs { display:flex; align-items:center; gap:8px; padding-top:12px; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-pc-crumb { border:0; background:transparent; color:var(--av-muted); cursor:pointer; font:inherit; padding:0; }
      .av-page .av-pc-crumb:hover { color:var(--av-rust); }
      .av-page .av-pc-crumbs b { color:var(--av-ink-2); font-weight:400; }
      .av-page .av-pc-toolbar { display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; border:1px solid var(--av-line); background:var(--av-panel-2); padding:8px 12px; }
      .av-page .av-pc-toolbar-meta { display:flex; flex-wrap:wrap; gap:12px; align-items:center; color:var(--av-muted); font:10.5px var(--av-mono); }
      .av-page .av-pc-toolbar-actions { display:flex; gap:6px; flex-wrap:wrap; align-items:center; }
      .av-page .av-pc-gen { display:inline-flex; align-items:center; gap:7px; }
      .av-page .av-pc-gen > span { color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.06em; }
      .av-page .av-pc-gen .av-segment button { height:26px; padding:0 8px; font-size:10.5px; }
      .av-page .av-pc-body { display:block; min-height:560px; }
      .av-page .av-pc-dot { fill:var(--av-line-2); }
      .av-page .av-pc-arrow { fill:var(--av-line-3); }
      .av-page .av-pc-arrow.failure { fill:var(--av-danger); }
      .av-page .av-pc-arrow.async { fill:var(--av-amber); }
      .av-page .av-pc-card { cursor:pointer; }
      .av-page .av-pc-card-box { fill:color-mix(in srgb, var(--stage-color,#8a8a8a) 9%, var(--av-panel)); stroke:color-mix(in srgb, var(--stage-color,#8a8a8a) 42%, var(--av-line-2)); stroke-width:1.1; }
      .av-page .av-pc-card:hover .av-pc-card-box { stroke:var(--av-rust); }
      .av-page .av-pc-card.on .av-pc-card-box { stroke:var(--av-rust); stroke-width:2; }
      .av-page .av-pc-card.kind-frontend { --stage-color:#3f8fb5; }
      .av-page .av-pc-card.kind-backend { --stage-color:#558a5f; }
      .av-page .av-pc-card.kind-database { --stage-color:#7a69b0; }
      .av-page .av-pc-card.kind-security { --stage-color:#bf5b4a; }
      .av-page .av-pc-card.kind-messagebus { --stage-color:#c07a35; }
      .av-page .av-pc-card.kind-cloud { --stage-color:#5b7f9e; }
      .av-page .av-pc-card.kind-external { --stage-color:#8b8676; }
      .av-page .av-pc-card.type-subflow .av-pc-card-box { stroke-dasharray:5 4; }
      .av-page .av-pc-card.type-decision .av-pc-card-box { stroke-width:1.6; }
      .av-page .av-pc-card-glyph-box { fill:color-mix(in srgb, var(--stage-color,#8a8a8a) 16%, transparent); }
      .av-page .av-pc-card-glyph-path { fill:var(--stage-color,#8a8a8a); }
      .av-page .av-pc-card-title { fill:var(--av-ink); font:600 13.5px var(--av-sans); }
      .av-page .av-pc-card-sub { fill:var(--av-muted); font:10.5px var(--av-sans); }
            .av-page .av-pd { position:relative; border:1px solid var(--av-line); background:var(--av-panel); }
      .av-page .av-pd-viewport { overflow:auto; }
      .av-page .av-pd-canvas { position:relative; }
      .av-page .av-pd-svg-host {
        position:absolute; top:0; left:0; transform-origin:0 0;
        /* Archify light palette, copied from the delivered artifact */
        --bg:#f4f5f7; --grid:#e9edf2; --canvas-dot:#e2e7ec;
        --text:#111827; --text-muted:#5b6474; --text-dim:#9aa3b2; --text-faint:#6b7280;
        --panel:#ffffff; --panel-border:#e5e7eb;
        --lane-fill:rgba(248,250,252,.65); --lane-stroke:#cbd5e1; --arrow:#64748b; --arrow-emphasis:#059669; --mask:#ffffff;
        --frontend-fill:rgba(34,211,238,.15); --frontend-stroke:#0891b2;
        --backend-fill:rgba(52,211,153,.18); --backend-stroke:#059669;
        --database-fill:rgba(167,139,250,.2); --database-stroke:#7c3aed;
        --cloud-fill:rgba(251,191,36,.18); --cloud-stroke:#d97706;
        --security-fill:rgba(251,113,133,.15); --security-stroke:#e11d48;
        --messagebus-fill:rgba(251,146,60,.15); --messagebus-stroke:#ea580c;
        --external-fill:rgba(148,163,184,.18); --external-stroke:#64748b;
        --toolbar-bg:rgba(255,255,255,.92); --toolbar-border:#cbd5e1; --toolbar-text:#334155; --toolbar-hover:#ffffff; --toolbar-menu-bg:#ffffff;
      }
      .av-page .av-pd-svg-host svg { display:block; width:100%; height:100%; }
      .av-page .av-pd-svg-host [data-node-id] { cursor:pointer; transition:opacity .15s ease; }
      .av-page .av-pd-svg-host [data-edge-from] { transition:opacity .15s ease; }
      .av-page .av-pd-svg-host .av-pd-dim { opacity:.2; }
      .av-page .av-pd-svg-host .av-pd-edge-dim { opacity:.14; }
      .av-page .av-pd-svg-host .av-pd-hot > rect:not(.c-mask) { stroke-width:2px; }
      .av-page .av-pd-svg-host .av-pd-edge-hot { stroke-width:2px; }
      .av-page .av-pd-foot { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:6px 10px; border-top:1px solid var(--av-line); background:var(--av-panel); }
      .av-page .av-pd-legend { display:flex; flex-wrap:wrap; gap:10px; font:10px var(--av-mono); color:var(--av-muted); }
      .av-page .av-pd-legend-item { display:inline-flex; align-items:center; gap:5px; border:0; background:none; cursor:pointer; color:inherit; font:inherit; }
      .av-page .av-pd-legend-item.off { opacity:.4; }
      .av-page .av-pd-zoombar { display:flex; align-items:center; gap:2px; padding:3px; border:1px solid var(--av-line); background:var(--av-panel); }
      .av-page .av-pc-zoom { display:inline-flex; align-items:center; gap:2px; padding:2px 4px; border:1px solid var(--av-line); background:var(--av-panel); }
      .av-page .av-pc-zoom button { min-width:22px; height:22px; border:0; background:none; cursor:pointer; color:var(--av-ink-2); font:11px var(--av-mono); }
      .av-page .av-pc-zoom button:hover { background:var(--av-panel-2); }
      .av-page .av-pc-zoom span { min-width:40px; text-align:center; font:10px var(--av-mono); color:var(--av-muted); }
      .av-page .av-pd-zoombar button { width:24px; height:22px; border:0; background:none; cursor:pointer; color:var(--av-ink-2); font:11px var(--av-mono); }
      .av-page .av-pd-zoombar button:hover { background:var(--av-panel-2); }
      .av-page .av-pd-zoombar span { min-width:42px; text-align:center; font:10px var(--av-mono); color:var(--av-muted); }
      .av-page .av-pd-zoombar .av-pd-zoom-fit { width:auto; padding:0 8px; font-size:10px; }
      .av-page .av-pd-detail { position:absolute; right:16px; top:16px; width:252px; padding:12px 14px; border:1px solid var(--av-line); background:var(--av-panel); box-shadow:0 8px 24px rgba(37,40,31,.12); }
      .av-page .av-pd-detail-head { display:flex; align-items:flex-start; justify-content:space-between; gap:8px; }
      .av-page .av-pd-detail-head b { font:600 13px/1.35 var(--av-sans); color:var(--av-ink); }
      .av-page .av-pd-detail-head button { border:0; background:none; color:var(--av-faint); cursor:pointer; font-size:14px; line-height:1; }
      .av-page .av-pd-detail p { margin:6px 0 0; font:11px/1.5 var(--av-mono); color:var(--av-muted); }
      .av-page .av-pd-detail-meta { margin:8px 0 10px; font:10px var(--av-mono); color:var(--av-faint); letter-spacing:.06em; }
      .av-page .av-pc-legend-dot { display:inline-block; width:8px; height:8px; border-radius:2px; border:1px solid currentColor; }
      .av-page .av-pc-legend-dot.kind-frontend { color:#3f8fb5; background:color-mix(in srgb, #3f8fb5 25%, transparent); }
      .av-page .av-pc-legend-dot.kind-backend { color:#558a5f; background:color-mix(in srgb, #558a5f 25%, transparent); }
      .av-page .av-pc-legend-dot.kind-database { color:#7a69b0; background:color-mix(in srgb, #7a69b0 25%, transparent); }
      .av-page .av-pc-legend-dot.kind-security { color:#bf5b4a; background:color-mix(in srgb, #bf5b4a 25%, transparent); }
      .av-page .av-pc-legend-dot.kind-messagebus { color:#c07a35; background:color-mix(in srgb, #c07a35 25%, transparent); }
      .av-page .av-pc-legend-dot.kind-cloud { color:#5b7f9e; background:color-mix(in srgb, #5b7f9e 25%, transparent); }
      .av-page .av-pc-legend-dot.kind-external { color:#8b8676; background:color-mix(in srgb, #8b8676 25%, transparent); }
        width:100%; border:1px solid var(--av-line-2); background:var(--av-panel); color:var(--av-ink); font:11px var(--av-mono); padding:6px 8px; outline:0;
      }
      .av-page .av-pc-artifact { display:flex; align-items:center; gap:10px; padding:8px 12px; border:1px solid var(--av-line); background:var(--av-panel-2); font:10px var(--av-mono); }
      .av-page .av-pc-artifact-inline { display:inline-flex; align-items:center; gap:6px; min-width:0; max-width:260px; padding:3px 4px 3px 8px; border:1px solid var(--av-line); background:var(--av-panel-2); font:10px var(--av-mono); }
      .av-page .av-pc-artifact-inline code { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-ink-2); }
      .av-page .av-pc-artifact-inline .av-pc-artifact-label { flex:0 0 auto; color:var(--av-faint); }
      .av-page .av-pc-artifact-label { flex:0 0 auto; color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.12em; text-transform:uppercase; }
      .av-page .av-pc-artifact code { flex:1 1 auto; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-ink-2); font:10px var(--av-mono); }
      .av-page .av-pc-artifact-open { flex:0 0 auto; display:inline-flex; align-items:center; justify-content:center; width:28px; height:24px; padding:0; border:1px solid var(--av-line-2); border-radius:3px; background:var(--av-panel); cursor:pointer; }
      .av-page .av-pc-artifact-open:hover { border-color:var(--av-rust); background:color-mix(in srgb, var(--av-rust) 8%, var(--av-panel)); }
      .av-page .av-pc-dialog { display:flex; flex-direction:column; width:min(560px,94vw); max-height:86vh; background:var(--av-panel); border:1px solid var(--av-line); box-shadow:0 24px 60px rgba(0,0,0,.3); }
      .av-page .av-pc-dialog-head { padding:18px 20px 10px; border-bottom:1px solid var(--av-line); }
      .av-page .av-pc-dialog-head h2 { margin:4px 0 0; color:var(--av-ink); font:400 24px/1.15 var(--av-serif); }
      .av-page .av-pc-dialog-head p { margin:6px 0 0; color:var(--av-faint); font:10px/1.6 var(--av-mono); }
      .av-page .av-pc-dialog-body { display:grid; gap:12px; padding:14px 20px; overflow:auto; }
      .av-page .av-pc-dialog-foot { display:flex; justify-content:space-between; align-items:center; gap:12px; padding:12px 20px 16px; border-top:1px solid var(--av-line); }
      .av-page .av-pc-dialog-foot > span { color:var(--av-faint); font:10px/1.5 var(--av-mono); }
      .av-page .av-pc-dialog-foot > div { display:flex; gap:8px; }
      .av-page .av-impact-toolbar { display:flex; flex-direction:column; gap:14px; padding:18px 20px 16px; border:1px solid var(--av-line); border-radius:3px; background:linear-gradient(135deg,var(--av-panel),var(--av-panel-2)); }
      .av-page .av-impact-toolbar-head { display:flex; justify-content:space-between; align-items:flex-start; gap:20px; }
      .av-page .av-impact-toolbar-head h2 { margin:6px 0; color:var(--av-ink); font:400 30px/1.15 var(--av-serif); letter-spacing:-.02em; }
      .av-page .av-impact-toolbar-head p { margin:0; max-width:720px; color:var(--av-muted); font-size:12px; line-height:1.6; }
      .av-page .av-impact-controls { display:flex; align-items:stretch; gap:10px; flex-wrap:wrap; }
      .av-page .av-impact-slot { flex:1 1 240px; min-width:220px; display:grid; gap:4px; padding:8px 12px 9px; border:1px solid var(--av-line-2); border-radius:2px; background:var(--av-panel); color:inherit; font:inherit; text-align:left; cursor:pointer; }
      .av-page .av-impact-slot:hover { border-color:var(--av-rust); background:var(--av-panel-2); }
      .av-page .av-impact-slot.filled { border-color:var(--av-line-3); box-shadow:inset 2px 0 0 var(--av-rust); }
      .av-page .av-impact-slot-label { color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.08em; text-transform:uppercase; }
      .av-page .av-impact-slot-value { display:flex; align-items:center; gap:8px; min-width:0; }
      .av-page .av-impact-slot-value code { flex:0 0 auto; color:var(--av-rust); font:12px var(--av-mono); }
      .av-page .av-impact-slot-value small { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--av-muted); font:11px var(--av-sans); }
      .av-page .av-impact-slot-empty { color:var(--av-faint); font:11px var(--av-sans); }
      .av-page .av-impact-swap { flex:0 0 auto; width:36px; border:1px solid var(--av-line-2); border-radius:2px; background:var(--av-panel); color:var(--av-muted); cursor:pointer; }
      .av-page .av-impact-swap:hover { color:var(--av-ink); border-color:var(--av-rust); }
      .av-page .av-impact-branchmeta { display:flex; flex-wrap:wrap; gap:14px; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-impact-graph-card { border:1px solid var(--av-line); border-radius:3px; background:var(--av-panel); overflow:hidden; margin-top:14px; }
      .av-page .av-impact-graph-head { display:flex; align-items:center; justify-content:space-between; gap:14px; flex-wrap:wrap; padding:12px 16px; border-bottom:1px solid var(--av-line); background:var(--av-panel-2); }
      .av-page .av-impact-graph-head b { display:block; color:var(--av-ink); font:500 14px var(--av-serif); }
      .av-page .av-impact-graph-head small { display:block; margin-top:3px; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-impact-graph-search { width:280px; max-width:100%; height:32px; padding:0 10px; border:1px solid var(--av-line-2); border-radius:2px; background:var(--av-panel); color:var(--av-ink); font:11px var(--av-sans); }
      .av-page .av-impact-graph-list { max-height:330px; overflow-y:auto; }
      .av-page .av-impact-commit { display:flex; align-items:center; gap:12px; width:100%; padding:4px 16px 4px 8px; border:0; border-bottom:1px solid var(--av-line); background:transparent; color:inherit; text-align:left; cursor:pointer; font:inherit; }
      .av-page .av-impact-commit:last-child { border-bottom:0; }
      .av-page .av-impact-commit:hover { background:var(--av-panel-2); }
      .av-page .av-impact-commit:disabled { cursor:default; }
      .av-page .av-impact-commit.is-base { background:color-mix(in srgb, var(--av-rust) 10%, var(--av-panel)); box-shadow:inset 2px 0 0 var(--av-rust); }
      .av-page .av-impact-commit.is-head { background:color-mix(in srgb, var(--av-sage) 13%, var(--av-panel)); box-shadow:inset 2px 0 0 var(--av-sage); }
      .av-page .av-impact-commit-graph { flex:0 0 auto; display:flex; align-items:center; }
      .av-page .av-impact-graph-svg { display:block; }
      .av-page .av-impact-commit-main { flex:1; min-width:0; display:grid; gap:1px; }
      .av-page .av-impact-commit-top { display:flex; align-items:center; gap:6px; min-width:0; flex-wrap:wrap; }
      .av-page .av-impact-commit-subject { color:var(--av-ink-2); font:12px/1.5 var(--av-sans); font-weight:500; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .av-page .av-impact-ref { flex:0 0 auto; padding:1px 6px; border:1px solid var(--av-line-2); border-radius:2px; color:var(--av-muted); font:10px var(--av-mono); white-space:nowrap; }
      .av-page .av-impact-ref.ref-head { border-color:var(--av-rust); color:var(--av-rust); background:var(--av-rust-soft); }
      .av-page .av-impact-ref.ref-branch { border-color:var(--av-line-3); color:var(--av-ink-2); }
      .av-page .av-impact-ref.ref-remote { border-style:dashed; }
      .av-page .av-impact-ref.ref-tag { color:var(--av-amber); border-color:color-mix(in srgb, var(--av-amber) 55%, var(--av-line)); }
      .av-page .av-impact-commit-meta { color:var(--av-faint); font:10px var(--av-mono); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .av-page .av-impact-commit-mark { flex:0 0 auto; min-width:46px; text-align:right; color:var(--av-rust); font:10px var(--av-mono); }
      .av-page .av-impact-commit.is-head .av-impact-commit-mark { color:var(--av-sage); }
      .av-page .av-impact-graph-empty { padding:20px; color:var(--av-faint); font:11px var(--av-mono); text-align:center; }
      .av-page .av-pc-dialog.av-impact-picker { width:min(920px,94vw); }
      .av-page .av-impact-picker-body { display:flex; flex-direction:column; gap:0; padding:0; overflow:auto; }
      .av-page .av-impact-picker-bar { position:sticky; top:0; z-index:2; display:flex; align-items:center; justify-content:space-between; gap:14px; flex-wrap:wrap; padding:12px 20px; border-bottom:1px solid var(--av-line); background:var(--av-panel-2); }
      .av-page .av-impact-picker-selected { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
      .av-page .av-impact-picker-chip { display:inline-flex; align-items:center; gap:6px; padding:4px 9px; border:1px solid var(--av-line-2); border-radius:2px; background:var(--av-panel); }
      .av-page .av-impact-picker-chip em { color:var(--av-rust); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-impact-picker-chip code { color:var(--av-ink); font:11px var(--av-mono); }
      .av-page .av-impact-picker-chip small { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-impact-picker .av-impact-graph-list { max-height:min(46vh,460px); }
      .av-page .av-impact-picker .av-impact-swap { height:30px; }
      .av-page .av-impact-progress { padding:12px 14px; border:1px solid var(--av-line); border-radius:3px; background:var(--av-panel); }
      .av-page .av-impact-progress-head { display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; color:var(--av-ink-2); font:12px var(--av-sans); }
      .av-page .av-impact-progress-head em { color:var(--av-rust); font:11px var(--av-mono); font-style:normal; }
      .av-page .av-impact-layout { display:grid; grid-template-columns:212px minmax(0,1fr); gap:18px; align-items:stretch; margin-top:16px; }
      .av-page .av-impact-nav-wrap { min-width:0; }
      .av-page .av-impact-nav { position:sticky; top:64px; display:flex; flex-direction:column; gap:2px; padding:12px 10px 10px; border:1px solid var(--av-line); border-radius:3px; background:var(--av-panel); }
      .av-page .av-impact-nav-title { padding:2px 8px 10px; color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.14em; text-transform:uppercase; }
      .av-page .av-impact-nav-item { --sec:var(--av-rust); display:flex; align-items:center; gap:8px; width:100%; padding:8px 9px; border:0; border-left:2px solid transparent; border-radius:2px; background:transparent; color:var(--av-muted); font:inherit; text-align:left; cursor:pointer; transition:background .15s ease, color .15s ease, border-color .15s ease; }
      .av-page .av-impact-nav-item:hover { color:var(--av-ink); background:var(--av-panel-2); }
      .av-page .av-impact-nav-item.on { color:var(--av-ink); border-left-color:var(--sec); background:var(--av-panel-2); }
      .av-page .av-impact-nav-item::before { content:""; flex:0 0 auto; width:5px; height:5px; border-radius:50%; background:var(--sec); opacity:.45; }
      .av-page .av-impact-nav-item.on::before { opacity:1; }
      .av-page .av-impact-nav-num { flex:0 0 auto; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-impact-nav-item.on .av-impact-nav-num { color:var(--sec); }
      .av-page .av-impact-nav-item b { flex:1; min-width:0; font:12px var(--av-sans); font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .av-page .av-impact-nav-item em { flex:0 0 auto; min-width:18px; text-align:right; color:var(--av-faint); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-impact-nav-foot { display:grid; gap:4px; margin-top:10px; padding:10px 8px 2px; border-top:1px solid var(--av-line); color:var(--av-faint); font:10px/1.55 var(--av-mono); }
      .av-page .av-impact-nav-foot .warn { color:var(--av-amber); }
      .av-page .av-impact-main { min-width:0; display:flex; flex-direction:column; gap:14px; }
      .av-page .av-impact-hero { position:relative; overflow:hidden; padding:24px 26px 22px; border-radius:4px; background:radial-gradient(circle at 88% 12%, rgba(226,108,61,.36), transparent 46%), repeating-linear-gradient(0deg, rgba(255,255,255,.03) 0 1px, transparent 1px 28px), linear-gradient(120deg,#24130d,#3a2114 55%,#1c120e); color:#f4ead9; box-shadow:0 18px 40px -30px rgba(40,20,10,.8); }
      .av-page .av-impact-hero-kicker { display:block; color:#e9b48f; font:10px var(--av-mono); letter-spacing:.16em; text-transform:uppercase; }
      .av-page .av-impact-hero h2 { margin:8px 0 12px; color:#fff7ea; font:400 clamp(26px,3vw,34px)/1.1 var(--av-serif); letter-spacing:-.02em; }
      .av-page .av-impact-hero-branch { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
      .av-page .av-impact-hero-branch code { padding:4px 9px; border:1px solid rgba(244,234,217,.28); border-radius:2px; background:rgba(255,255,255,.06); color:#f6e7d2; font:11px var(--av-mono); }
      .av-page .av-impact-hero-branch > span { color:#e9b48f; }
      .av-page .av-impact-hero-branch small { color:rgba(244,234,217,.6); font:10px var(--av-mono); }
      .av-page .av-impact-hero-label { color:#e9b48f; font:10px var(--av-mono); letter-spacing:.08em; text-transform:uppercase; }
      .av-page .av-impact-hero-subject { max-width:240px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:rgba(244,234,217,.78)!important; font:11px var(--av-sans)!important; }
      .av-page .av-impact-hero p { margin:14px 0 0; max-width:900px; color:rgba(250,240,224,.88); font:13px/1.8 var(--av-sans); }
      .av-page .av-impact-kpis { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:10px; }
      .av-page .av-impact-kpi { padding:13px 15px 12px; border:1px solid var(--av-line); border-radius:3px; background:var(--av-panel); }
      .av-page .av-impact-kpi span { display:block; color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.07em; text-transform:uppercase; }
      .av-page .av-impact-kpi b { display:block; margin:5px 0 3px; color:var(--av-ink); font:400 26px/1.05 var(--av-serif); }
      .av-page .av-impact-kpi small { color:var(--av-muted); font:10px var(--av-mono); }
      .av-page .av-impact-kpi.add b { color:var(--av-sage); }
      .av-page .av-impact-kpi.del b { color:var(--av-danger); }
      .av-page .av-impact-kpi.risk b { color:var(--av-rust); }
      .av-page .av-impact-note { padding:11px 14px; border:1px solid var(--av-line); border-left:3px solid var(--av-amber); border-radius:0 3px 3px 0; background:color-mix(in srgb, var(--av-amber) 8%, var(--av-panel)); color:var(--av-muted); font:11px/1.7 var(--av-mono); }
      .av-page .av-impact-section { --sec:var(--av-rust); border:1px solid var(--av-line); border-radius:3px; background:var(--av-panel); overflow:hidden; scroll-margin-top:76px; }
      .av-page .av-impact-sec-head { display:flex; align-items:center; gap:12px; padding:14px 18px; border-bottom:1px solid var(--av-line); background:linear-gradient(90deg, color-mix(in srgb, var(--sec) 11%, transparent), transparent 72%); }
      .av-page .av-impact-sec-num { flex:0 0 auto; display:grid; place-items:center; width:30px; height:30px; border-radius:3px; background:var(--sec); color:#fff9ef; font:11px var(--av-mono); }
      .av-page .av-impact-sec-title { flex:1; min-width:0; }
      .av-page .av-impact-sec-title h3 { margin:0; color:var(--av-ink); font:500 16px/1.25 var(--av-serif); letter-spacing:-.01em; }
      .av-page .av-impact-sec-title p { margin:3px 0 0; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-impact-sec-count { flex:0 0 auto; padding:2px 9px; border:1px solid color-mix(in srgb, var(--sec) 55%, var(--av-line)); border-radius:99px; color:var(--sec); font:10px var(--av-mono); }
      .av-page .av-impact-table-wrap { overflow-x:auto; }
      .av-page .av-impact-table { width:100%; border-collapse:collapse; font:12px/1.65 var(--av-sans); }
      .av-page .av-impact-table th { padding:9px 14px; border-bottom:1px solid var(--av-line); background:var(--av-panel-2); color:var(--av-faint); font:10px var(--av-mono); letter-spacing:.06em; text-align:left; text-transform:uppercase; white-space:nowrap; }
      .av-page .av-impact-table td { padding:11px 14px; border-bottom:1px solid var(--av-line); color:var(--av-muted); vertical-align:top; }
      .av-page .av-impact-table tr:last-child td { border-bottom:0; }
      .av-page .av-impact-table tbody tr:hover td { background:color-mix(in srgb, var(--sec) 4%, var(--av-panel)); }
      .av-page .av-impact-td-num { width:44px; color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-impact-cell-title { width:25%; min-width:150px; color:var(--av-ink-2)!important; font-weight:600; }
      .av-page .av-impact-cell-files { width:34%; min-width:180px; }
      .av-page .av-impact-files { display:flex; flex-wrap:wrap; gap:6px; }
      .av-page .av-impact-files code { padding:2px 6px; border:1px solid var(--av-line-2); border-radius:2px; background:var(--av-panel-2); color:var(--av-faint); font:10px var(--av-mono); max-width:100%; overflow-wrap:anywhere; }
      .av-page .av-impact-no-file { color:var(--av-faint); }
      .av-page .av-impact-risk-list, .av-page .av-impact-actions { display:grid; gap:10px; padding:14px 16px; }
      .av-page .av-impact-risk { --riskc:var(--av-amber); position:relative; padding:12px 14px 11px 17px; border:1px solid var(--av-line); border-radius:3px; background:var(--av-panel-2); }
      .av-page .av-impact-risk::before { content:""; position:absolute; left:0; top:0; bottom:0; width:3px; background:var(--riskc); border-radius:3px 0 0 3px; }
      .av-page .av-impact-risk.risk-high { --riskc:var(--av-danger); }
      .av-page .av-impact-risk.risk-medium { --riskc:var(--av-amber); }
      .av-page .av-impact-risk.risk-low { --riskc:var(--av-sage); }
      .av-page .av-impact-risk-head, .av-page .av-impact-action-head { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
      .av-page .av-impact-risk-head b, .av-page .av-impact-action-head b { color:var(--av-ink); font:500 13px/1.4 var(--av-sans); }
      .av-page .av-impact-risk p, .av-page .av-impact-action p { margin:6px 0 8px; color:var(--av-muted); font:12px/1.7 var(--av-sans); white-space:pre-wrap; }
      .av-page .av-impact-action { position:relative; padding:12px 14px 11px 17px; border:1px solid var(--av-line); border-radius:3px; background:var(--av-panel-2); }
      .av-page .av-impact-action::before { content:""; position:absolute; left:0; top:0; bottom:0; width:3px; background:var(--av-rust); border-radius:3px 0 0 3px; }
      .av-page .av-impact-action.priority-high::before { background:var(--av-danger); }
      .av-page .av-impact-action.priority-low::before { background:var(--av-sage); }
      .av-page .av-impact-action-seq { color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-impact-empty { margin:0; padding:14px 18px; color:var(--av-faint); font:11px var(--av-mono); }
      .av-page .av-impact-empty-state { display:flex; flex-direction:column; align-items:center; gap:8px; margin-top:16px; padding:38px 20px; border:1px dashed var(--av-line-2); border-radius:3px; background:var(--av-panel); color:var(--av-muted); text-align:center; }
      .av-page .av-impact-empty-state b { color:var(--av-ink-2); font:400 18px var(--av-serif); }
      .av-page .av-impact-empty-state p { margin:0; max-width:560px; font:12px/1.7 var(--av-sans); }
      .av-page .av-impact-empty-hints { display:flex; flex-wrap:wrap; justify-content:center; gap:6px; margin-top:8px; }
      .av-page .av-impact-empty-hints span { padding:3px 9px; border:1px solid var(--av-line-2); border-radius:99px; background:var(--av-panel-2); color:var(--av-faint); font:10px var(--av-mono); }
      .av-page .av-impact-kpi.sql b { color:#a9553d; }
      .av-page .av-impact-sql-wrap { display:grid; gap:14px; padding:14px 16px 16px; }
      .av-page .av-impact-sql-group { display:grid; gap:8px; }
      .av-page .av-impact-sql-group-head { display:flex; align-items:center; gap:8px; }
      .av-page .av-impact-sql-kind { display:inline-grid; place-items:center; min-width:40px; padding:2px 7px; border-radius:2px; background:var(--sec, var(--av-rust)); color:#fff9ef; font:10px var(--av-mono); letter-spacing:.08em; }
      .av-page .av-impact-sql-group-head b { color:var(--av-ink-2); font:500 12px var(--av-sans); }
      .av-page .av-impact-sql-group-head em { margin-left:auto; color:var(--av-faint); font:10px var(--av-mono); font-style:normal; }
      .av-page .av-impact-sql-list { display:grid; gap:10px; }
      .av-page .av-impact-sql-card { border:1px solid var(--av-line); border-radius:3px; background:var(--av-panel-2); overflow:hidden; }
      .av-page .av-impact-sql-head { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:10px 12px; background:var(--av-panel); border-bottom:1px solid var(--av-line); flex-wrap:wrap; }
      .av-page .av-impact-sql-title { display:flex; align-items:center; gap:8px; flex-wrap:wrap; min-width:0; }
      .av-page .av-impact-sql-title b { color:var(--av-ink); font:500 13px var(--av-sans); }
      .av-page .av-impact-sql-title code { padding:2px 7px; border:1px solid var(--av-line-2); border-radius:2px; color:var(--av-ink-2); font:10px var(--av-mono); background:var(--av-panel-2); }
      .av-page .av-impact-sql-desc { margin:10px 12px 0; color:var(--av-muted); font:12px/1.7 var(--av-sans); white-space:pre-wrap; }
      .av-page .av-impact-sql-code { margin:10px 12px 12px; padding:12px 14px; max-height:320px; overflow:auto; border-radius:3px; background:#1d1612; color:#f3e7d3; font:11px/1.65 var(--av-mono); white-space:pre; tab-size:2; }
      .av-page .av-impact-sql-code code { font:inherit; }
      .av-page .av-impact-sql-card .av-impact-files { margin:0 12px 12px; }
      .av-page .av-impact-scope-area { white-space:nowrap; color:var(--av-ink-2)!important; font-weight:500; }
      .av-page .av-impact-scope-target { display:block; color:var(--av-ink-2); font:600 12px/1.6 var(--av-sans); }
      .av-page .av-impact-scope-detail { margin:4px 0 0; color:var(--av-muted); font:12px/1.65 var(--av-sans); white-space:pre-wrap; }
      @media (max-width:1080px) { .av-page .av-impact-layout { grid-template-columns:1fr; } .av-page .av-impact-nav { position:static; flex-direction:row; flex-wrap:wrap; } .av-page .av-impact-nav-title, .av-page .av-impact-nav-foot { display:none; } .av-page .av-impact-nav-item { width:auto; } }
      @media (max-width:760px) { .av-page .av-impact-kpis { grid-template-columns:repeat(2,minmax(0,1fr)); } }
      /* ============================================================
         ArcVista iOS design language (feat/ios-ui-redesign)
         Whole-app override layer: light grouped surfaces, frosted chrome,
         continuous radii, pill controls, Microsoft YaHei everywhere.
         ============================================================ */
      .av-page.av-ios {
        --ios-blue:#007AFF; --ios-indigo:#5856D6; --ios-green:#34C759; --ios-orange:#FF9500; --ios-red:#FF3B30; --ios-pink:#FF375F; --ios-purple:#AF52DE; --ios-teal:#30B0C7;
        --ios-label:#1C1C1E; --ios-label2:#48484A; --ios-secondary:#636366; --ios-tertiary:#8E8E93;
        --ios-hair:rgba(60,60,67,.14); --ios-card:rgba(255,255,255,.84); --ios-card-solid:#FFFFFF;
        --ios-shadow:0 1px 2px rgba(0,0,0,.03),0 12px 32px -22px rgba(20,30,60,.28);
        --ios-shadow-float:0 20px 50px -18px rgba(20,30,60,.35),0 2px 6px rgba(0,0,0,.05);
        --av-font:"Microsoft YaHei","微软雅黑","Microsoft YaHei UI",sans-serif;
        --av-serif:"Microsoft YaHei","微软雅黑",sans-serif;
        --av-sans:"Microsoft YaHei","微软雅黑",sans-serif;
        --av-mono:"Microsoft YaHei","微软雅黑",sans-serif;
        --av-bg:#F2F2F7; --av-bg-soft:#F2F2F7; --av-panel:#FFFFFF; --av-panel-2:#F7F7FA; --av-panel-3:#EFEFF4;
        --av-ink:#1C1C1E; --av-ink-2:#3A3A3C; --av-muted:#636366; --av-faint:#8E8E93;
        --av-line:rgba(60,60,67,.14); --av-line-2:rgba(60,60,67,.18); --av-line-3:rgba(60,60,67,.24);
        --av-rust:#FF375F; --av-rust-soft:rgba(255,55,95,.10); --av-on-rust:#FFFFFF; --av-sage:#34C759; --av-amber:#FF9500; --av-danger:#FF3B30;
        --av-af-paper:#F7FAFF; --av-af-dot:rgba(60,60,67,.12);
        --av-af-mask:#FFFFFF; --av-af-lane-fill:#F2F5FB; --av-af-lane-stroke:#DDE5F2; --av-af-arrow:#8E8E93;
        --av-af-text:#1C1C1E; --av-af-text-muted:#636366; --av-af-text-dim:#8E8E93;
        --av-af-frontend-fill:#E9F8FB; --av-af-frontend-stroke:#30B0C7;
        --av-af-backend-fill:#EAF9EF; --av-af-backend-stroke:#34C759;
        --av-af-cloud-fill:#FFF7E8; --av-af-cloud-stroke:#FF9500;
        --av-af-database-fill:#F6EFEA; --av-af-database-stroke:#A57A54;
        --av-af-security-fill:#FFF1F0; --av-af-security-stroke:#FF3B30;
        --av-af-messagebus-fill:#FFF4E5; --av-af-messagebus-stroke:#FF9500;
        --av-af-external-fill:#F2F2F7; --av-af-external-stroke:#8E8E93;
        --av-af-edge-default:#AEB7C6; --av-af-edge-emphasis:#007AFF; --av-af-edge-security:#FF3B30; --av-af-edge-dashed:#B0B7C3;
        --dsw-alias-bg-base:#F2F2F7; --dsw-alias-bg-layer-1:#FFFFFF; --dsw-alias-bg-layer-2:#F7F7FA; --dsw-alias-bg-layer-3:#EFEFF4;
        --dsw-alias-border-l1:rgba(60,60,67,.14); --dsw-alias-border-l2:rgba(60,60,67,.22);
        --dsw-alias-label-primary:#1C1C1E; --dsw-alias-label-secondary:#636366; --dsw-alias-label-tertiary:#8E8E93;
        --dsw-alias-brand-primary:#007AFF; --dsw-alias-state-success-primary:#248A3D; --dsw-alias-state-warn-primary:#B86E00; --dsw-alias-state-error-primary:#D70015;
        color-scheme: light !important;
        color: var(--ios-label) !important;
        font-family: "Microsoft YaHei","微软雅黑",sans-serif !important;
        background-color: #F2F2F7 !important;
        background-image:
          radial-gradient(900px 620px at 8% -8%, #D9E8FF 0%, rgba(217,232,255,0) 62%),
          radial-gradient(760px 560px at 98% 2%, #F0E1FF 0%, rgba(240,225,255,0) 58%),
          radial-gradient(980px 680px at 78% 104%, #DDF6EF 0%, rgba(221,246,239,0) 58%) !important;
        background-attachment: fixed !important;
        background-size: cover !important;
        padding: 0 !important;
      }
      .av-page.av-ios *, .av-page.av-ios *::before, .av-page.av-ios *::after { font-family: "Microsoft YaHei","微软雅黑","Microsoft YaHei UI",sans-serif !important; }
      .av-page.av-ios .av-wrap { max-width: 1400px !important; width: 100%; margin: 0 auto !important; padding: 0 28px 56px !important; display: flex; flex-direction: column; }
      .av-page.av-ios .av-wrap > :first-child { margin-top: 0 !important; }
      .av-page.av-ios .av-kicker { color: var(--ios-tertiary) !important; font-size: 10px !important; font-weight: 700; letter-spacing: .1em !important; text-transform: uppercase; }
      .av-page.av-ios .av-heading h1 { font-family: inherit !important; font-size: 34px !important; font-weight: 700 !important; letter-spacing: -.025em !important; line-height: 1.15 !important; color: var(--ios-label) !important; }
      .av-page.av-ios .av-heading p { color: var(--ios-secondary) !important; font-size: 12px !important; line-height: 1.7 !important; }
      .av-page.av-ios ::selection { background: rgba(0,122,255,.22); }

      /* ---- Top bar ---- */
      .av-page.av-ios .av-topbar { position: sticky; top: 0; z-index: 60; margin: 0 -28px !important; padding: 0 28px !important; height: 58px; min-height: 58px; display: flex; align-items: center; gap: 10px; flex-wrap: nowrap; background: rgba(255,255,255,.68) !important; -webkit-backdrop-filter: blur(26px) saturate(180%); backdrop-filter: blur(26px) saturate(180%); border: none !important; border-bottom: .5px solid rgba(60,60,67,.12) !important; }
      .av-page.av-ios .av-brand { display: inline-flex; align-items: center; gap: 10px; flex: 0 0 auto; }
      .av-page.av-ios .av-brand-mark { width: 34px !important; height: 34px !important; border-radius: 11px !important; display: grid; place-items: center; color: #fff !important; background: linear-gradient(145deg,#0A84FF,#5E5CE6 55%,#BF5AF2) !important; border: none !important; box-shadow: 0 7px 16px -7px rgba(80,80,230,.7); }
      .av-page.av-ios .av-brand b { font-size: 15px !important; font-weight: 700 !important; color: var(--ios-label) !important; letter-spacing: -.01em !important; }
      .av-page.av-ios .av-brand small { display: none; }
      .av-page.av-ios .av-breadcrumb { min-width: 0; overflow: hidden; white-space: nowrap; font-size: 11px; color: var(--ios-tertiary) !important; gap: 6px; }
      .av-page.av-ios .av-breadcrumb button { color: #0A6FE0 !important; font-size: 11px !important; font-weight: 600; display: inline-flex; align-items: center; gap: 4px; }
      .av-page.av-ios .av-breadcrumb i { color: #C7C7CC !important; margin: 0 2px; }
      .av-page.av-ios .av-breadcrumb strong { color: var(--ios-label2) !important; font-weight: 600; }
      .av-page.av-ios .av-top-actions { margin-left: auto; display: flex; align-items: center; gap: 7px; flex-wrap: nowrap; }
      .av-page.av-ios .av-search { display: flex; align-items: center; gap: 6px; height: 34px; min-width: 200px; max-width: 300px; padding: 0 11px; border-radius: 12px; background: rgba(118,118,128,.11) !important; border: none !important; color: var(--ios-tertiary); }
      .av-page.av-ios .av-search input { flex: 1; min-width: 0; background: transparent !important; border: none !important; height: 100%; color: var(--ios-label); font-size: 12px; outline: none; padding: 0; }
      .av-page.av-ios .av-search input::placeholder { color: var(--ios-tertiary); }
      .av-page.av-ios .av-search kbd { display: none; }
      .av-page.av-ios .av-sync-pill, .av-page.av-ios .av-model-pill { display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 10px; border-radius: 99px; border: none !important; background: rgba(118,118,128,.10) !important; color: var(--ios-secondary) !important; font-size: 10.5px !important; font-weight: 600; white-space: nowrap; }
      .av-page.av-ios .av-sync-pill i, .av-page.av-ios .av-model-pill i { width: 6px; height: 6px; border-radius: 50%; background: var(--ios-green); }
      .av-page.av-ios .av-sync-pill.down i, .av-page.av-ios .av-sync-pill.off i { background: var(--ios-tertiary); }
      .av-page.av-ios .av-tool-btn { height: 34px; min-width: 34px; padding: 0 11px; border-radius: 99px; border: none !important; background: rgba(118,118,128,.10) !important; color: var(--ios-label2) !important; display: inline-flex; align-items: center; justify-content: center; gap: 5px; font-size: 11px; font-weight: 600; }
      .av-page.av-ios .av-tool-btn.icon-only { width: 34px; padding: 0; }
      .av-page.av-ios .av-tool-btn:hover { background: rgba(118,118,128,.16) !important; }
      .av-page.av-ios .av-action-group { display: inline-flex; align-items: center; gap: 6px; background: transparent !important; border: none !important; padding: 0 !important; }
      .av-page.av-ios .av-avatar { display: none !important; }

      /* ---- Buttons / inputs / tags ---- */
      .av-page.av-ios .av-btn { height: 34px; padding: 0 15px; border-radius: 99px !important; border: none !important; background: rgba(118,118,128,.12) !important; color: var(--ios-label) !important; font-family: inherit !important; font-size: 12px !important; font-weight: 600 !important; display: inline-flex; align-items: center; justify-content: center; gap: 5px; box-shadow: none; transition: transform .2s cubic-bezier(.32,.72,0,1), background .2s ease, opacity .2s ease; }
      .av-page.av-ios .av-btn:hover { background: rgba(118,118,128,.18) !important; }
      .av-page.av-ios .av-btn:active { transform: scale(.96); }
      .av-page.av-ios .av-btn.primary { background: var(--ios-blue) !important; color: #fff !important; box-shadow: 0 6px 16px -6px rgba(0,122,255,.55); }
      .av-page.av-ios .av-btn.primary:hover { background: #0A84FF !important; }
      .av-page.av-ios .av-btn.danger { background: rgba(255,59,48,.09) !important; color: #C4160C !important; }
      .av-page.av-ios .av-btn.sm { height: 28px; padding: 0 11px; font-size: 11px !important; }
      .av-page.av-ios .av-btn:disabled { opacity: .45; box-shadow: none; }
      .av-page.av-ios input, .av-page.av-ios textarea, .av-page.av-ios select { font-family: inherit !important; }
      .av-page.av-ios .av-select { height: 34px; border: none !important; border-radius: 12px !important; background: rgba(118,118,128,.11) !important; color: var(--ios-label) !important; padding: 0 10px !important; font-size: 11px !important; font-weight: 600; }
      .av-page.av-ios .av-tag { display: inline-flex; align-items: center; height: 20px; padding: 0 8px; border-radius: 99px !important; border: none !important; background: rgba(118,118,128,.11) !important; color: var(--ios-secondary) !important; font-size: 10px !important; font-weight: 600; white-space: nowrap; }
      .av-page.av-ios .av-tag.ok { background: rgba(52,199,89,.13) !important; color: #1E7F38 !important; }
      .av-page.av-ios .av-tag.warn { background: rgba(255,149,0,.14) !important; color: #A35A00 !important; }
      .av-page.av-ios .av-tag.risk { background: rgba(255,59,48,.12) !important; color: #C4160C !important; }
      .av-page.av-ios .av-progress { height: 6px; border-radius: 99px; background: rgba(118,118,128,.14) !important; overflow: hidden; }
      .av-page.av-ios .av-progress i { display: block; height: 100%; border-radius: 99px; background: linear-gradient(90deg,#0A84FF,#5E5CE6) !important; }
      .av-page.av-ios .av-error { padding: 11px 13px; border-radius: 14px; border: .5px solid rgba(255,59,48,.22) !important; background: rgba(255,59,48,.08) !important; color: #C4160C !important; font-size: 11.5px !important; line-height: 1.6; }
      .av-page.av-ios .av-sync-note { margin: 10px 0 0; padding: 10px 13px; border-radius: 14px; border: .5px solid rgba(52,199,89,.22) !important; background: rgba(52,199,89,.09) !important; color: #1E7F38 !important; font-size: 11.5px !important; line-height: 1.6; }
      .av-page.av-ios .av-empty, .av-page.av-ios .av-loading { color: var(--ios-tertiary) !important; font-size: 12px !important; }
      .av-page.av-ios .av-foot { color: var(--ios-tertiary) !important; font-size: 10.5px !important; text-align: center; padding: 18px 0 4px; }

      /* ---- Home: hero, page head, widgets ---- */
      .av-page.av-ios .av-ios-hero { position: relative; overflow: hidden; margin-top: 16px; padding: 24px 28px 22px; border-radius: 28px; color: #fff; background: radial-gradient(520px 320px at 88% 8%, rgba(255,255,255,.28) 0%, rgba(255,255,255,0) 62%), radial-gradient(420px 300px at 6% 108%, rgba(255,214,10,.22) 0%, rgba(255,214,10,0) 60%), linear-gradient(132deg,#0A84FF 0%,#4E6BFF 40%,#6E5AE6 68%,#BF5AF2 100%); box-shadow: 0 28px 60px -30px rgba(40,70,190,.65), inset 0 1px 0 rgba(255,255,255,.32); }
      .av-page.av-ios .av-ios-hero::after { content: ""; position: absolute; right: -90px; bottom: -150px; width: 360px; height: 360px; border-radius: 50%; border: 1px solid rgba(255,255,255,.16); box-shadow: 0 0 0 44px rgba(255,255,255,.045), 0 0 0 96px rgba(255,255,255,.03); pointer-events: none; }
      .av-ios-hero-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
      .av-ios-eyebrow { display: inline-flex; align-items: center; gap: 6px; color: rgba(255,255,255,.82); font-size: 10px; font-weight: 600; letter-spacing: .12em; text-transform: uppercase; }
      .av-ios-glass-pill { display: inline-flex; align-items: center; height: 26px; padding: 0 11px; border-radius: 99px; background: rgba(255,255,255,.18); border: .5px solid rgba(255,255,255,.28); color: #fff; font-size: 11px; font-weight: 600; }
      .av-page.av-ios .av-ios-hero h2 { margin: 12px 0 10px; color: #fff !important; font-family: inherit !important; font-size: 26px !important; line-height: 1.25; font-weight: 700 !important; letter-spacing: -.015em !important; }
      .av-page.av-ios .av-ios-hero-summary { margin: 0; max-width: 880px; color: rgba(255,255,255,.94) !important; font-size: 13px !important; line-height: 1.85 !important; }
      .av-ios-hero-bottom { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-top: 16px; position: relative; z-index: 1; }
      .av-ios-hero-stats { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; color: rgba(255,255,255,.86); font-size: 11px; }
      .av-page.av-ios .av-ios-hero-cta { display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 14px; border: none; border-radius: 99px; background: rgba(255,255,255,.94); color: #2457E6; font-size: 12px; font-weight: 700; box-shadow: 0 8px 20px -10px rgba(0,20,80,.45); cursor: pointer; }
      .av-page.av-ios .av-ios-home-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; margin: 20px 4px 12px; flex-wrap: wrap; }
      .av-page.av-ios .av-ios-home-head h1 { margin: 0; font-size: 34px; line-height: 1.15; font-weight: 700; letter-spacing: -.025em; color: var(--ios-label); }
      .av-page.av-ios .av-ios-home-head p { margin: 6px 0 0; color: var(--ios-secondary); font-size: 12px; line-height: 1.6; }
      .av-ios-status { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px; border-radius: 99px; background: rgba(52,199,89,.13); color: #1E8E3E; font-size: 11px; font-weight: 600; white-space: nowrap; }
      .av-ios-status::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: var(--ios-green); box-shadow: 0 0 0 3px rgba(52,199,89,.18); }
      .av-page.av-ios .av-stats { display: grid !important; grid-template-columns: repeat(4, minmax(0,1fr)) !important; gap: 12px !important; margin: 0 0 4px !important; background: transparent !important; border: none !important; border-radius: 0 !important; overflow: visible !important; }
      .av-page.av-ios .av-stat { position: relative; padding: 13px 15px 12px 54px !important; min-height: 82px; border-radius: 20px !important; border: .5px solid rgba(255,255,255,.86) !important; background: var(--ios-card) !important; -webkit-backdrop-filter: blur(22px) saturate(160%); backdrop-filter: blur(22px) saturate(160%); box-shadow: var(--ios-shadow) !important; color: var(--ios-label) !important; }
      .av-page.av-ios .av-stat::before { content: ''; position: absolute; left: 15px; top: 13px; width: 28px; height: 28px; border-radius: 9px; background: var(--ios-blue); color: #fff; font-size: 14px; font-weight: 700; display: grid; place-items: center; box-shadow: 0 4px 10px -5px var(--ios-blue); }
      .av-page.av-ios .av-stat:nth-child(1)::before { content: '▦'; background: #007AFF; }
      .av-page.av-ios .av-stat:nth-child(2)::before { content: '◫'; background: #5856D6; box-shadow: 0 4px 10px -5px #5856D6; }
      .av-page.av-ios .av-stat:nth-child(3)::before { content: '⇄'; background: #FF375F; box-shadow: 0 4px 10px -5px #FF375F; }
      .av-page.av-ios .av-stat:nth-child(4)::before { content: '⚠'; background: #FF9500; box-shadow: 0 4px 10px -5px #FF9500; }
      .av-page.av-ios .av-stat span { display: block; color: var(--ios-secondary) !important; font-size: 11px !important; font-weight: 600; }
      .av-page.av-ios .av-stat b { display: block; margin-top: 5px !important; font-size: 26px !important; font-weight: 700 !important; letter-spacing: -.03em; line-height: 1.05; color: var(--ios-label); }
      .av-page.av-ios .av-section-title { display: flex; align-items: baseline; justify-content: space-between; margin: 18px 4px 10px; }
      .av-page.av-ios .av-section-title h2 { margin: 0; font-size: 17px; font-weight: 700; letter-spacing: -.015em; color: var(--ios-label); }
      .av-page.av-ios .av-section-title span { color: var(--ios-tertiary); font-size: 10px; font-weight: 600; letter-spacing: .08em; }

      /* ---- Home: project matrix as rounded cards ---- */
      .av-page.av-ios .av-matrix { display: grid !important; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 12px; border: none !important; border-radius: 0 !important; background: transparent !important; overflow: visible !important; }
      .av-page.av-ios .av-matrix .av-row.head { display: none !important; }
      .av-page.av-ios .av-matrix .av-row:not(.head) { display: grid; grid-template-columns: auto auto auto auto auto 1fr; grid-template-areas: "ident ident ident status status status" "kind cov risk ep ver ver" "actions actions actions actions actions actions"; align-items: center; gap: 9px 10px; width: 100%; padding: 15px 16px 13px !important; border: .5px solid rgba(255,255,255,.86) !important; border-radius: 22px !important; background: var(--ios-card) !important; -webkit-backdrop-filter: blur(24px) saturate(160%); backdrop-filter: blur(24px) saturate(160%); box-shadow: var(--ios-shadow) !important; color: var(--ios-label) !important; transition: transform .25s cubic-bezier(.32,.72,0,1), box-shadow .25s ease; }
      .av-page.av-ios .av-matrix .av-row:not(.head):hover { background: #fff !important; transform: translateY(-2px); box-shadow: 0 22px 40px -24px rgba(20,30,60,.42) !important; }
      .av-matrix .av-row:not(.head) > :nth-child(1) { grid-area: ident; min-width: 0; }
      .av-matrix .av-row:not(.head) > :nth-child(2) { grid-area: status; justify-self: end; align-self: start; }
      .av-matrix .av-row:not(.head) > :nth-child(3) { grid-area: kind; }
      .av-matrix .av-row:not(.head) > :nth-child(4) { grid-area: cov; }
      .av-matrix .av-row:not(.head) > :nth-child(5) { grid-area: risk; }
      .av-matrix .av-row:not(.head) > :nth-child(6) { grid-area: ep; }
      .av-matrix .av-row:not(.head) > :nth-child(7) { grid-area: ver; }
      .av-matrix .av-row:not(.head) > :nth-child(8) { grid-area: actions; justify-content: flex-start; padding-top: 9px; border-top: .5px solid rgba(60,60,67,.12); }
      .av-page.av-ios .av-sys-ident { display: flex; align-items: center; gap: 11px; min-width: 0; }
      .av-page.av-ios .av-status-dot { flex: 0 0 auto; width: 40px; height: 40px; border-radius: 12px; border: none !important; background: linear-gradient(145deg,#5E7BFF,#BF5AF2) !important; box-shadow: 0 8px 16px -8px rgba(94,92,230,.65); }
      .av-page.av-ios .av-status-dot.ok { background: linear-gradient(145deg,#34C759,#30B0C7) !important; box-shadow: 0 8px 16px -8px rgba(48,176,199,.65); }
      .av-page.av-ios .av-status-dot.warn { background: linear-gradient(145deg,#FF9500,#FF375F) !important; box-shadow: 0 8px 16px -8px rgba(255,55,95,.65); }
      .av-page.av-ios .av-status-dot.risk, .av-page.av-ios .av-status-dot.error { background: linear-gradient(145deg,#FF375F,#FF3B30) !important; }
      .av-page.av-ios .av-sys-ident b { display: block; font-size: 16px; font-weight: 700; letter-spacing: -.015em; color: var(--ios-label); line-height: 1.3; }
      .av-page.av-ios .av-sys-ident small { display: block; margin-top: 2px; color: var(--ios-tertiary); font-size: 10px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 330px; }
      .av-page.av-ios .av-matrix .av-meta { color: var(--ios-tertiary) !important; font-size: 10px !important; font-weight: 600; white-space: nowrap; }
      .av-page.av-ios .av-matrix .av-row > :nth-child(3)::before { content: '类型 '; color: var(--ios-tertiary); font-weight: 500; }
      .av-page.av-ios .av-matrix .av-row > :nth-child(6)::before { content: '接口 '; color: var(--ios-tertiary); font-weight: 500; }
      .av-page.av-ios .av-matrix .av-row > :nth-child(7)::before { content: '快照 '; color: var(--ios-tertiary); font-weight: 500; }
      .av-page.av-ios .av-cov { display: inline-flex; align-items: center; gap: 5px; }
      .av-page.av-ios .av-cov-bars { display: inline-flex; gap: 2px; align-items: center; }
      .av-page.av-ios .av-cov-bars i { width: 3px; height: 12px; border-radius: 2px; background: rgba(118,118,128,.18); }
      .av-page.av-ios .av-cov-bars i.on { background: #34C759; }
      .av-page.av-ios .av-cov-bars i.hot { background: #FF9500; }
      .av-page.av-ios .av-cov em { font-style: normal; font-size: 11px; font-weight: 600; color: var(--ios-label2); }
      .av-page.av-ios .av-risk-n { display: inline-grid; place-items: center; min-width: 24px; height: 20px; padding: 0 8px; border-radius: 99px; background: rgba(255,149,0,.14); color: #A35A00; font-size: 11px; font-weight: 700; justify-self: start; }
      .av-page.av-ios .av-status-cell { display: inline-flex; align-items: center; gap: 4px; font-size: 10px; }
      .av-page.av-ios .av-status-hint { font-style: normal; font-size: 10px; color: #C4160C; }
      .av-page.av-ios .av-matrix .av-actions { flex-wrap: wrap; gap: 6px; }
      .av-page.av-ios .av-matrix .av-actions .av-btn.sm { height: 28px; padding: 0 11px; font-size: 11px; }
      .av-page.av-ios .av-rail { display: grid !important; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 12px; margin-top: 14px !important; }
      .av-page.av-ios .av-rail-panel { padding: 0 !important; border-radius: 22px !important; background: var(--ios-card) !important; border: .5px solid rgba(255,255,255,.86) !important; box-shadow: var(--ios-shadow); overflow: hidden; }
      .av-page.av-ios .av-rail-head { display: flex; align-items: center; justify-content: space-between; padding: 14px 16px 12px; margin: 0 !important; border-bottom: .5px solid var(--ios-hair); font-size: 15px !important; font-weight: 700; color: var(--ios-label) !important; }
      .av-page.av-ios .av-rail-head span { display: inline-grid; place-items: center; min-width: 24px; height: 22px; padding: 0 8px; border-radius: 99px; background: rgba(0,122,255,.11); color: #0A6FE0; font-size: 10px; font-weight: 700; }
      .av-page.av-ios .av-attn, .av-page.av-ios .av-act { display: flex; align-items: center; gap: 8px; padding: 10px 16px !important; border-bottom: .5px solid var(--ios-hair); font-size: 12px; color: var(--ios-label2); margin: 0 !important; }
      .av-page.av-ios .av-attn:last-child, .av-page.av-ios .av-act:last-child { border-bottom: none; }
      .av-page.av-ios .av-attn strong, .av-page.av-ios .av-act b { font-size: 12.5px; font-weight: 600; color: var(--ios-label); }
      .av-page.av-ios .av-attn span, .av-page.av-ios .av-act span, .av-page.av-ios .av-act em { color: var(--ios-tertiary); font-style: normal; font-size: 10.5px; margin-left: auto; }
      .av-page.av-ios .av-rail-empty { padding: 14px 16px; color: var(--ios-tertiary); font-size: 11.5px; }
      .av-page.av-ios .av-info-grid { display: grid !important; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 12px; margin-top: 14px !important; }
      .av-page.av-ios .av-info-card { padding: 16px !important; border-radius: 22px !important; background: var(--ios-card) !important; border: .5px solid rgba(255,255,255,.86) !important; box-shadow: var(--ios-shadow); }
      .av-page.av-ios .av-info-card h3 { margin: 8px 0 5px; font-size: 14px; font-weight: 700; color: var(--ios-label); }
      .av-page.av-ios .av-info-card p { margin: 0; color: var(--ios-secondary); font-size: 12px; line-height: 1.72; }

      /* ---- Project detail ---- */
      .av-page.av-ios .av-project-head { margin-top: 16px; padding: 18px !important; border-radius: 24px !important; border: .5px solid rgba(255,255,255,.86) !important; background: var(--ios-card) !important; -webkit-backdrop-filter: blur(24px) saturate(160%); backdrop-filter: blur(24px) saturate(160%); box-shadow: var(--ios-shadow); gap: 14px; flex-wrap: wrap; }
      .av-page.av-ios .av-project-head h1 { margin: 4px 0 4px; font-size: 24px !important; font-weight: 700 !important; letter-spacing: -.02em; color: var(--ios-label); }
      .av-page.av-ios .av-project-head p { color: var(--ios-secondary) !important; font-size: 11px !important; line-height: 1.65; margin: 0; }
      .av-page.av-ios .av-project-description { margin-top: 7px !important; color: var(--ios-label2) !important; font-size: 12.5px !important; line-height: 1.72 !important; }
      .av-page.av-ios .av-chips { display: flex; flex-wrap: wrap; gap: 5px; margin-top: 9px; }
      .av-page.av-ios .av-chip { display: inline-flex; align-items: center; height: 22px; padding: 0 9px; border-radius: 99px !important; border: none !important; background: rgba(118,118,128,.10) !important; color: var(--ios-secondary) !important; font-size: 10px !important; font-weight: 600; }
      .av-page.av-ios .av-chip.av-type-chip { background: rgba(0,122,255,.11) !important; color: #0A6FE0 !important; }
      .av-page.av-ios .av-chip.av-chip-edit { background: transparent !important; color: #0A6FE0 !important; padding: 0 4px; }
      .av-page.av-ios .av-project-git { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 9px; font-size: 10px; color: var(--ios-tertiary); }
      .av-page.av-ios .av-project-git code, .av-page.av-ios .av-project-git a { color: var(--ios-secondary); background: rgba(118,118,128,.09); padding: 2px 7px; border-radius: 6px; font-size: 10px; text-decoration: none; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .av-page.av-ios .av-project-git em { font-style: normal; color: var(--ios-tertiary); }
      .av-page.av-ios .av-head-actions { flex-wrap: wrap; gap: 7px; align-items: center; justify-content: flex-start; }
      .av-page.av-ios .av-head-actions .av-btn { height: 34px; }
      .av-page.av-ios .av-analysis-banner, .av-page.av-ios .av-arch-banner { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; margin-top: 12px; padding: 11px 14px; border-radius: 16px; border: .5px solid rgba(0,122,255,.2) !important; background: rgba(0,122,255,.07) !important; color: var(--ios-label2); font-size: 11.5px; }
      .av-page.av-ios .av-analysis-banner .av-progress { width: 100%; margin-top: 2px; }
      .av-page.av-ios .av-analysis-row { display: flex; align-items: center; gap: 8px; width: 100%; }
      .av-page.av-ios .av-analysis-row em, .av-page.av-ios .av-arch-banner em { margin-left: auto; font-style: normal; color: var(--ios-secondary); font-size: 11px; }
      .av-page.av-ios .av-analysis-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--ios-blue); box-shadow: 0 0 0 3px rgba(0,122,255,.16); display: inline-block; flex: 0 0 auto; }
      .av-page.av-ios .av-tabs { position: sticky; top: 66px; z-index: 42; display: flex; align-items: center; gap: 4px; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; margin: 14px 0 12px !important; padding: 6px !important; border-radius: 16px !important; border: .5px solid rgba(255,255,255,.86) !important; background: rgba(255,255,255,.74) !important; -webkit-backdrop-filter: blur(24px) saturate(170%); backdrop-filter: blur(24px) saturate(170%); box-shadow: var(--ios-shadow); }
      .av-page.av-ios .av-tabs::-webkit-scrollbar { display: none; }
      .av-page.av-ios .av-tab { flex: 0 0 auto; height: 30px; padding: 0 12px !important; border: none !important; border-radius: 10px !important; background: transparent !important; color: var(--ios-secondary) !important; font-size: 11.5px !important; font-weight: 600 !important; white-space: nowrap; display: inline-flex; align-items: center; }
      .av-page.av-ios .av-tab:hover { color: var(--ios-label) !important; }
      .av-page.av-ios .av-tab.on { background: #fff !important; color: var(--ios-label) !important; box-shadow: 0 1px 3px rgba(0,0,0,.1), 0 3px 8px -5px rgba(0,0,0,.15); }
      .av-page.av-ios .av-tabs-actions { margin-left: auto; flex: 0 0 auto; position: relative; display: flex; align-items: center; gap: 6px; }
      .av-page.av-ios .av-modules-btn { background: rgba(0,122,255,.10) !important; color: #0A6FE0 !important; height: 28px; }
      .av-page.av-ios .av-module-pop { position: absolute; right: 0; top: 38px; z-index: 95; width: min(340px, 86vw); max-height: 68vh; overflow-y: auto; padding: 14px !important; border-radius: 22px !important; border: .5px solid rgba(60,60,67,.12) !important; background: rgba(248,248,252,.98) !important; box-shadow: var(--ios-shadow-float) !important; color: var(--ios-label); }
      .av-page.av-ios .av-module-pop-head b { display: block; font-size: 15px; font-weight: 700; }
      .av-page.av-ios .av-module-pop-head span { display: block; margin-top: 3px; font-size: 10.5px; color: var(--ios-tertiary); line-height: 1.5; }
      .av-page.av-ios .av-module-list { margin-top: 8px; }
      .av-page.av-ios .av-module-row { display: flex; align-items: flex-start; gap: 10px; padding: 9px 2px; border-top: .5px solid var(--ios-hair); cursor: pointer; }
      .av-page.av-ios .av-module-row input { width: 18px; height: 18px; accent-color: var(--ios-green); margin-top: 1px; }
      .av-page.av-ios .av-module-row b { display: block; font-size: 12.5px; font-weight: 600; }
      .av-page.av-ios .av-module-row small { display: block; margin-top: 1px; font-size: 10px; color: var(--ios-tertiary); line-height: 1.45; }
      .av-page.av-ios .av-module-foot { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-top: 10px; padding-top: 10px; border-top: .5px solid var(--ios-hair); }
      .av-page.av-ios .av-module-foot > span { flex: 1; }
      .av-page.av-ios .av-module-error { margin-top: 6px; font-size: 11px; color: #C4160C; }

      /* ---- Shared grouped surfaces ---------- */
      .av-page.av-ios .av-section, .av-page.av-ios .av-panel, .av-page.av-ios .av-settings-page, .av-page.av-ios .av-plugin-card, .av-page.av-ios .av-info-card, .av-page.av-ios .av-rail-panel { background: var(--ios-card) !important; -webkit-backdrop-filter: blur(24px) saturate(160%); backdrop-filter: blur(24px) saturate(160%); border: .5px solid rgba(255,255,255,.86) !important; border-radius: 22px !important; box-shadow: var(--ios-shadow) !important; color: var(--ios-label) !important; }
      .av-page.av-ios .av-section { overflow: hidden; }
      .av-page.av-ios .av-section-head, .av-page.av-ios .av-panel-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 14px 16px !important; border-bottom: .5px solid var(--ios-hair) !important; background: transparent !important; color: var(--ios-label) !important; font-size: 15px !important; font-weight: 700 !important; }
      .av-page.av-ios .av-section-head span, .av-page.av-ios .av-panel-title span { color: var(--ios-tertiary) !important; font-size: 10.5px !important; font-weight: 600 !important; }
      .av-page.av-ios .av-panel-title { font-size: 15px; font-weight: 700; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .av-page.av-ios .av-panel-body { padding: 14px 16px; }
      .av-page.av-ios .av-kv { display: grid !important; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)) !important; gap: 10px !important; padding: 12px 12px 2px; background: transparent !important; border: none !important; }
      .av-page.av-ios .av-kv > div { background: rgba(255,255,255,.92) !important; border: .5px solid var(--ios-hair) !important; border-radius: 18px !important; padding: 12px 14px !important; box-shadow: 0 1px 2px rgba(0,0,0,.025); }
      .av-page.av-ios .av-kv span { display: block; color: var(--ios-secondary) !important; font-size: 11px !important; font-weight: 600; }
      .av-page.av-ios .av-kv b { display: block; margin-top: 5px !important; font-size: 24px !important; font-weight: 700 !important; letter-spacing: -.025em; color: var(--ios-label) !important; }
      .av-page.av-ios .av-table { display: flex; flex-direction: column; }
      .av-page.av-ios .av-tr { display: grid; gap: 10px; align-items: center; padding: 11px 16px !important; border-bottom: .5px solid var(--ios-hair) !important; font-size: 12px !important; color: var(--ios-secondary) !important; }
      .av-page.av-ios .av-tr:last-child { border-bottom: none !important; }
      .av-page.av-ios .av-tr.head { background: rgba(118,118,128,.055) !important; color: var(--ios-tertiary) !important; font-size: 10px !important; font-weight: 600; text-transform: none !important; letter-spacing: 0 !important; padding: 8px 16px !important; }
      .av-page.av-ios .av-tr b { color: var(--ios-label) !important; font-weight: 600 !important; }
      .av-page.av-ios .av-risk { display: flex; gap: 10px; align-items: flex-start; margin: 8px 12px !important; padding: 12px 13px !important; border: .5px solid rgba(255,149,0,.2) !important; border-radius: 16px !important; background: rgba(255,149,0,.085) !important; font-size: 12px !important; }
      .av-page.av-ios .av-risk:last-child { border-bottom: .5px solid rgba(255,149,0,.2) !important; margin-bottom: 12px; }
      .av-page.av-ios .av-risk strong { display: block; color: var(--ios-label) !important; font-size: 12.5px; font-weight: 600; }
      .av-page.av-ios .av-risk span { display: block; margin-top: 3px; color: var(--ios-label2) !important; font-size: 11.5px; line-height: 1.7; }
      .av-page.av-ios .av-risk > span:first-child { color: var(--ios-orange) !important; }
      .av-page.av-ios .av-collapse { border-bottom: .5px solid var(--ios-hair) !important; }
      .av-page.av-ios .av-collapse summary { padding: 11px 16px !important; color: var(--ios-label) !important; font-size: 12px !important; font-weight: 600; }
      .av-page.av-ios .av-collapse-body { padding: 0 16px 12px !important; color: var(--ios-secondary) !important; font-size: 11.5px !important; line-height: 1.72 !important; }
      .av-page.av-ios .av-method { display: inline-flex; align-items: center; justify-content: center; height: 20px; padding: 0 7px; border-radius: 6px; background: rgba(52,199,89,.13); color: #1E7F38 !important; font-size: 10px !important; font-weight: 700; }
      .av-page.av-ios .av-method.POST { background: rgba(0,122,255,.11); color: #0A6FE0 !important; }
      .av-page.av-ios .av-method.PUT { background: rgba(255,149,0,.14); color: #A35A00 !important; }
      .av-page.av-ios .av-method.DELETE { background: rgba(255,59,48,.11); color: #C4160C !important; }
      .av-page.av-ios .av-back { color: #0A6FE0 !important; font-size: 11.5px !important; font-weight: 600; margin-bottom: 12px; }
      .av-page.av-ios .av-toolbar { margin: 12px 0 10px; gap: 8px; }
      .av-page.av-ios .av-toolbar input { height: 36px; padding: 0 12px; border-radius: 12px !important; border: .5px solid var(--ios-hair) !important; background: rgba(255,255,255,.86) !important; color: var(--ios-label) !important; font-size: 12px !important; }
      .av-page.av-ios .av-toolbar input:focus { border-color: rgba(0,122,255,.5) !important; box-shadow: 0 0 0 3px rgba(0,122,255,.10); }
      .av-page.av-ios .av-settings, .av-page.av-ios .av-settings-page { color: var(--ios-secondary); }
      .av-page.av-ios .av-settings-page { padding: 18px !important; }
      .av-page.av-ios .av-setting-line { border-bottom: .5px solid var(--ios-hair) !important; color: var(--ios-label) !important; font-size: 12px !important; padding: 12px 0 !important; gap: 12px; flex-wrap: wrap; }
      .av-page.av-ios .av-setting-line input[type=text] { height: 34px !important; border: .5px solid var(--ios-hair) !important; border-radius: 12px !important; background: rgba(255,255,255,.9) !important; color: var(--ios-label) !important; font-size: 12px !important; padding: 0 10px !important; }
      .av-page.av-ios .av-setting-line input[type=checkbox] { accent-color: var(--ios-green); }
      .av-page.av-ios .av-setting-note { color: var(--ios-tertiary) !important; font-size: 11px !important; line-height: 1.65; }
      .av-page.av-ios .av-settings input[type=text] { height: 32px !important; border: .5px solid var(--ios-hair) !important; border-radius: 12px !important; background: rgba(255,255,255,.9) !important; color: var(--ios-label) !important; font-size: 11px !important; padding: 0 10px !important; }

      /* ---- Plugins ---- */
      .av-page.av-ios .av-plugin-grid { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); gap: 12px; margin-top: 12px; }
      .av-page.av-ios .av-plugin-card { padding: 15px 16px !important; border-radius: 22px !important; display: flex; flex-direction: column; gap: 8px; margin: 0 !important; }
      .av-page.av-ios .av-plugin-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
      .av-page.av-ios .av-plugin-head h2 { margin: 2px 0 0; font-size: 15px; font-weight: 700; color: var(--ios-label); }
      .av-page.av-ios .av-plugin-kicker { color: var(--ios-tertiary); font-size: 10px; font-weight: 700; letter-spacing: .08em; }
      .av-page.av-ios .av-plugin-version { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; color: var(--ios-secondary); font-size: 11px; }
      .av-page.av-ios .av-plugin-kind, .av-page.av-ios .av-plugin-children em { display: inline-flex; align-items: center; height: 20px; padding: 0 8px; border-radius: 99px; background: rgba(118,118,128,.10); color: var(--ios-secondary); font-size: 10px; font-style: normal; font-weight: 600; }
      .av-page.av-ios .av-plugin-card p { margin: 0; color: var(--ios-secondary); font-size: 12px; line-height: 1.72; }
      .av-page.av-ios .av-plugin-path { display: flex; align-items: center; gap: 6px; min-width: 0; }
      .av-page.av-ios .av-plugin-path code { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 6px 9px; border-radius: 10px; background: rgba(118,118,128,.08); color: var(--ios-secondary); font-size: 10px; }
      .av-page.av-ios .av-copy-btn { width: 28px; height: 28px; border-radius: 9px; border: none; background: rgba(118,118,128,.10); color: var(--ios-secondary); display: inline-grid; place-items: center; }
      .av-page.av-ios .av-plugin-foot { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; margin-top: 2px; }
      .av-page.av-ios .av-plugin-source { color: var(--ios-tertiary); font-size: 10px; font-weight: 600; }
      .av-page.av-ios .av-plugin-actions { margin-left: auto; display: inline-flex; gap: 6px; flex-wrap: wrap; }
      .av-page.av-ios .av-plugin-job-row { display: flex; justify-content: space-between; font-size: 11px; color: var(--ios-secondary); margin-bottom: 5px; }

      /* ---- Impact report ---- */
      .av-page.av-ios .av-impact-panel { margin-top: 0 !important; }
      .av-page.av-ios .av-impact-toolbar, .av-page.av-ios .av-impact-graph-card, .av-page.av-ios .av-impact-nav, .av-page.av-ios .av-impact-section { border: .5px solid rgba(255,255,255,.86) !important; border-radius: 22px !important; background: var(--ios-card) !important; -webkit-backdrop-filter: blur(24px) saturate(160%); backdrop-filter: blur(24px) saturate(160%); box-shadow: var(--ios-shadow) !important; overflow: hidden; }
      .av-page.av-ios .av-impact-toolbar { padding: 16px 18px !important; gap: 12px; }
      .av-page.av-ios .av-impact-toolbar-head h2 { font-family: inherit !important; font-size: 22px !important; font-weight: 700 !important; letter-spacing: -.02em !important; color: var(--ios-label) !important; margin: 4px 0 !important; }
      .av-page.av-ios .av-impact-toolbar-head p { color: var(--ios-secondary) !important; font-size: 12px !important; }
      .av-page.av-ios .av-impact-hero { padding: 24px 28px 22px !important; border-radius: 28px !important; background: radial-gradient(520px 320px at 88% 8%, rgba(255,255,255,.28) 0%, rgba(255,255,255,0) 62%), radial-gradient(420px 300px at 6% 108%, rgba(255,214,10,.22) 0%, rgba(255,214,10,0) 60%), linear-gradient(132deg,#0A84FF 0%,#4E6BFF 40%,#6E5AE6 68%,#BF5AF2 100%) !important; box-shadow: 0 28px 60px -30px rgba(40,70,190,.65), inset 0 1px 0 rgba(255,255,255,.32) !important; }
      .av-page.av-ios .av-impact-hero-kicker { color: rgba(255,255,255,.82) !important; font-size: 10px !important; letter-spacing: .12em !important; }
      .av-page.av-ios .av-impact-hero h2 { color: #fff !important; font-family: inherit !important; font-size: 26px !important; line-height: 1.25 !important; font-weight: 700 !important; letter-spacing: -.015em !important; margin: 10px 0 10px !important; }
      .av-page.av-ios .av-impact-hero p { color: rgba(255,255,255,.94) !important; font-size: 13px !important; line-height: 1.85 !important; margin: 12px 0 0 !important; }
      .av-page.av-ios .av-impact-hero-label { color: rgba(255,255,255,.72) !important; font-size: 10px !important; }
      .av-page.av-ios .av-impact-hero-branch code { border: .5px solid rgba(255,255,255,.30) !important; border-radius: 99px !important; background: rgba(255,255,255,.17) !important; color: #fff !important; padding: 4px 11px !important; font-size: 11px !important; }
      .av-page.av-ios .av-impact-hero-branch > span, .av-page.av-ios .av-impact-hero-branch small, .av-page.av-ios .av-impact-hero-subject { color: rgba(255,255,255,.78) !important; font-size: 10px !important; }
      .av-page.av-ios .av-impact-kpis { gap: 12px !important; }
      .av-page.av-ios .av-impact-kpi { border: .5px solid rgba(255,255,255,.86) !important; border-radius: 20px !important; background: var(--ios-card) !important; -webkit-backdrop-filter: blur(22px) saturate(160%); backdrop-filter: blur(22px) saturate(160%); box-shadow: var(--ios-shadow) !important; padding: 13px 15px 12px !important; }
      .av-page.av-ios .av-impact-kpi span { color: var(--ios-secondary) !important; font-size: 11px !important; font-weight: 600; letter-spacing: 0 !important; text-transform: none !important; }
      .av-page.av-ios .av-impact-kpi b { font-family: inherit !important; font-size: 26px !important; font-weight: 700 !important; letter-spacing: -.03em !important; margin: 6px 0 3px !important; color: var(--ios-label) !important; }
      .av-page.av-ios .av-impact-kpi small { color: var(--ios-tertiary) !important; font-size: 10.5px !important; }
      .av-page.av-ios .av-impact-kpi.add b { color: #248A3D !important; }
      .av-page.av-ios .av-impact-kpi.del b { color: #D70015 !important; }
      .av-page.av-ios .av-impact-kpi.risk b { color: #C25E00 !important; }
      .av-page.av-ios .av-impact-layout { gap: 14px !important; margin-top: 14px !important; }
      .av-page.av-ios .av-impact-nav { position: sticky; top: 74px; padding: 12px 10px 10px !important; border-radius: 22px !important; }
      .av-page.av-ios .av-impact-nav-title { color: var(--ios-tertiary) !important; font-size: 10px !important; font-weight: 700; letter-spacing: .1em !important; }
      .av-page.av-ios .av-impact-nav-item { border-radius: 12px !important; border-left: none !important; padding: 7px 8px !important; color: var(--ios-secondary) !important; gap: 8px; }
      .av-page.av-ios .av-impact-nav-item:hover { background: rgba(118,118,128,.08) !important; color: var(--ios-label) !important; }
      .av-page.av-ios .av-impact-nav-item.on { background: rgba(0,122,255,.11) !important; color: #0A6FE0 !important; font-weight: 700; }
      .av-page.av-ios .av-impact-nav-item::before { display: none !important; }
      .av-page.av-ios .av-impact-nav-num { display: inline-grid; place-items: center; width: 24px; height: 24px; border-radius: 7px; background: var(--sec); color: #fff !important; font-size: 10px !important; font-weight: 700; }
      .av-page.av-ios .av-impact-nav-item b { font-size: 12px !important; font-weight: 600; }
      .av-page.av-ios .av-impact-nav-item.on b { font-weight: 700; }
      .av-page.av-ios .av-impact-nav-item em { color: var(--ios-tertiary) !important; font-size: 10px !important; }
      .av-page.av-ios .av-impact-nav-foot { border-top: .5px solid var(--ios-hair) !important; color: var(--ios-tertiary) !important; font-size: 10px !important; line-height: 1.6 !important; }
      .av-page.av-ios .av-impact-main { gap: 14px !important; }
      .av-page.av-ios .av-impact-section { scroll-margin-top: 132px !important; }
      .av-page.av-ios .av-impact-sec-head { padding: 14px 16px !important; border-bottom: .5px solid var(--ios-hair) !important; background: transparent !important; gap: 11px; }
      .av-page.av-ios .av-impact-sec-num { width: 32px !important; height: 32px !important; border-radius: 10px !important; background: var(--sec) !important; color: #fff !important; font-size: 11px !important; font-weight: 700; }
      .av-page.av-ios .av-impact-sec-title h3 { font-family: inherit !important; font-size: 16px !important; font-weight: 700 !important; color: var(--ios-label) !important; letter-spacing: -.01em !important; }
      .av-page.av-ios .av-impact-sec-title p { color: var(--ios-tertiary) !important; font-size: 10.5px !important; }
      .av-page.av-ios .av-impact-sec-count { border: none !important; background: rgba(118,118,128,.10); color: var(--ios-secondary) !important; font-size: 10.5px !important; font-weight: 700; padding: 2px 9px !important; border-radius: 99px !important; }
      .av-page.av-ios .av-impact-table { font-size: 12px !important; }
      .av-page.av-ios .av-impact-table th { background: rgba(118,118,128,.055) !important; color: var(--ios-tertiary) !important; font-size: 10px !important; letter-spacing: 0 !important; text-transform: none !important; padding: 8px 14px !important; border-bottom: .5px solid var(--ios-hair) !important; }
      .av-page.av-ios .av-impact-table td { border-bottom: .5px solid var(--ios-hair) !important; color: var(--ios-secondary) !important; padding: 11px 14px !important; vertical-align: top; }
      .av-page.av-ios .av-impact-table tbody tr:hover td { background: rgba(118,118,128,.04) !important; }
      .av-page.av-ios .av-impact-td-num { color: var(--ios-tertiary) !important; font-size: 10px !important; }
      .av-page.av-ios .av-impact-cell-title { color: var(--ios-label) !important; font-weight: 600 !important; }
      .av-page.av-ios .av-impact-files code, .av-page.av-ios .av-impact-cell-files code { padding: 2px 7px !important; border: none !important; border-radius: 6px !important; background: rgba(118,118,128,.10) !important; color: #5A5A5E !important; font-size: 10px !important; }
      .av-page.av-ios .av-impact-risk-list, .av-page.av-ios .av-impact-actions { padding: 12px 14px !important; gap: 8px !important; }
      .av-page.av-ios .av-impact-risk { padding: 12px 13px 12px 15px !important; border: .5px solid rgba(255,149,0,.18) !important; border-radius: 16px !important; background: rgba(255,149,0,.08) !important; }
      .av-page.av-ios .av-impact-risk.risk-high { border-color: rgba(255,59,48,.18) !important; background: rgba(255,59,48,.075) !important; }
      .av-page.av-ios .av-impact-risk::before, .av-page.av-ios .av-impact-action::before { display: none !important; }
      .av-page.av-ios .av-impact-risk-head b, .av-page.av-ios .av-impact-action-head b { font-family: inherit !important; font-size: 13px !important; font-weight: 600 !important; color: var(--ios-label) !important; }
      .av-page.av-ios .av-impact-risk p, .av-page.av-ios .av-impact-action p { color: var(--ios-label2) !important; font-size: 12px !important; line-height: 1.72 !important; }
      .av-page.av-ios .av-impact-action { border: .5px solid rgba(0,122,255,.15) !important; border-radius: 16px !important; background: rgba(0,122,255,.055) !important; padding: 12px 13px !important; }
      .av-page.av-ios .av-impact-action-seq { color: #0A6FE0 !important; font-size: 10px !important; font-weight: 700; }
      .av-page.av-ios .av-impact-sql-wrap { padding: 12px 14px 14px !important; }
      .av-page.av-ios .av-impact-sql-group-head { border: none !important; padding: 4px 2px 8px !important; color: var(--ios-label) !important; font-size: 12px !important; font-weight: 700; }
      .av-page.av-ios .av-impact-sql-card { border: .5px solid var(--ios-hair) !important; border-radius: 18px !important; background: rgba(255,255,255,.74) !important; box-shadow: 0 1px 2px rgba(0,0,0,.025); overflow: hidden; margin-bottom: 10px; }
      .av-page.av-ios .av-impact-sql-head { padding: 12px 13px 9px !important; }
      .av-page.av-ios .av-impact-sql-kind { border-radius: 8px !important; padding: 3px 8px !important; font-size: 10px !important; font-weight: 700; }
      .av-page.av-ios .av-impact-sql-title { font-size: 13px !important; font-weight: 600 !important; color: var(--ios-label) !important; }
      .av-page.av-ios .av-impact-sql-desc { color: var(--ios-secondary) !important; font-size: 11.5px !important; line-height: 1.7 !important; margin: 0 13px 9px !important; }
      .av-page.av-ios .av-impact-sql-code { margin: 0 10px 10px !important; padding: 12px 14px !important; max-height: 360px !important; border-radius: 14px !important; background: #1C1C1E !important; color: #F2F2F7 !important; font-size: 11.5px !important; line-height: 1.75 !important; overflow: auto !important; }
      .av-page.av-ios .av-impact-sql-code code { font: inherit !important; }
      .av-page.av-ios .av-impact-scope-target { color: var(--ios-label) !important; font-family: inherit !important; font-size: 12.5px !important; font-weight: 600 !important; }
      .av-page.av-ios .av-impact-scope-detail { color: var(--ios-secondary) !important; font-family: inherit !important; font-size: 12px !important; }
      .av-page.av-ios .av-impact-empty { color: var(--ios-tertiary) !important; font-size: 11.5px !important; padding: 14px 16px !important; }
      .av-page.av-ios .av-impact-empty-state { border: 1px dashed var(--ios-hair) !important; border-radius: 22px !important; background: var(--ios-card) !important; color: var(--ios-secondary) !important; }
      .av-page.av-ios .av-impact-commit-subject { font-family: inherit !important; font-size: 12.5px !important; font-weight: 600 !important; color: var(--ios-label) !important; }
      .av-page.av-ios .av-impact-commit-meta { color: var(--ios-tertiary) !important; font-family: inherit !important; font-size: 10px !important; }
      .av-page.av-ios .av-impact-commit:hover { background: rgba(118,118,128,.07) !important; }
      .av-page.av-ios .av-impact-commit.is-base { background: rgba(255,149,0,.10) !important; box-shadow: inset 3px 0 0 var(--ios-orange) !important; }
      .av-page.av-ios .av-impact-commit.is-head { background: rgba(52,199,89,.11) !important; box-shadow: inset 3px 0 0 var(--ios-green) !important; }
      .av-page.av-ios .av-impact-picker-bar { background: rgba(248,248,252,.98) !important; border-bottom: .5px solid var(--ios-hair) !important; padding: 12px 18px !important; }
      .av-page.av-ios .av-impact-picker-chip { border: .5px solid var(--ios-hair) !important; border-radius: 99px !important; background: #fff !important; padding: 5px 11px !important; }
      .av-page.av-ios .av-impact-picker-chip em { color: #fff !important; background: var(--ios-orange); border-radius: 50%; width: 17px; height: 17px; display: inline-grid; place-items: center; font-family: inherit !important; font-size: 10px !important; }
      .av-page.av-ios .av-impact-picker-chip code { color: var(--ios-label2) !important; font-family: inherit !important; font-size: 11px !important; font-weight: 600; }

      /* ---- Process / workflow surfaces ---- */
      .av-page.av-ios .av-pc-card, .av-page.av-ios .av-pc-section, .av-page.av-ios .av-pc-banner, .av-page.av-ios .av-pc-empty, .av-page.av-ios .av-wf-card, .av-page.av-ios .av-wf-detail, .av-page.av-ios .av-wf-explorer, .av-page.av-ios .av-wf-rail, .av-page.av-ios .av-wf-stat, .av-page.av-ios .av-wf-head { border: .5px solid rgba(255,255,255,.86) !important; border-radius: 22px !important; background: var(--ios-card) !important; box-shadow: var(--ios-shadow) !important; color: var(--ios-label) !important; }
      .av-page.av-ios .av-pc-card { padding: 15px 16px !important; background: var(--ios-card) !important; }
      .av-page.av-ios .av-pc-title, .av-page.av-ios .av-pc-card-title { color: var(--ios-label) !important; font-family: inherit !important; font-size: 15px !important; font-weight: 700 !important; letter-spacing: -.01em !important; }
      .av-page.av-ios .av-pc-card-desc { color: var(--ios-secondary) !important; font-size: 12px !important; line-height: 1.72 !important; }
      .av-page.av-ios .av-pc-toolbar { padding: 12px 14px !important; border-radius: 18px !important; background: var(--ios-card) !important; border: .5px solid rgba(255,255,255,.86) !important; box-shadow: var(--ios-shadow); }
      .av-page.av-ios .av-pc-kpi, .av-page.av-ios .av-wf-stats > * { border-radius: 18px !important; background: rgba(255,255,255,.88) !important; border: .5px solid var(--ios-hair) !important; color: var(--ios-label) !important; }
      .av-page.av-ios .av-wf-stat { padding: 13px 15px !important; }
      .av-page.av-ios .av-wf-top h2, .av-page.av-ios .av-wf-change-top b { color: var(--ios-label) !important; font-family: inherit !important; font-weight: 700 !important; }
      .av-page.av-ios .av-wf-top p, .av-page.av-ios .av-wf-change-summary { color: var(--ios-secondary) !important; font-size: 12px !important; line-height: 1.7 !important; }
      .av-page.av-ios .av-af-card, .av-page.av-ios .av-af-toolbar, .av-page.av-ios .av-af-body, .av-page.av-ios .av-af-rail { color: var(--ios-label) !important; }
      .av-page.av-ios .av-af-card { background: rgba(255,255,255,.9) !important; border: .5px solid var(--ios-hair) !important; border-radius: 16px !important; }
      .av-page.av-ios .av-af-head, .av-page.av-ios .av-af-toolbar { background: rgba(255,255,255,.84) !important; border-color: var(--ios-hair) !important; color: var(--ios-label) !important; }
      .av-page.av-ios .av-af-title, .av-page.av-ios .av-af-card b { color: var(--ios-label) !important; }

      /* ---- Dialogs & sheets ---- */
      .av-page.av-ios .av-import-scrim, .av-page.av-ios .av-folder-scrim, .av-page.av-ios .av-wf-drawer-scrim { background: rgba(20,20,30,.30) !important; -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); display: flex !important; align-items: flex-end !important; justify-content: center !important; padding: 0 !important; }
      .av-page.av-ios .av-import-modal { width: min(720px, calc(100vw - 24px)) !important; height: auto !important; max-height: 88vh !important; margin: 0 auto; display: flex !important; flex-direction: column !important; border-radius: 28px 28px 0 0 !important; border: .5px solid rgba(255,255,255,.9) !important; border-bottom: none !important; background: rgba(248,248,252,.98) !important; color: var(--ios-label) !important; box-shadow: 0 -20px 60px -20px rgba(0,20,60,.35) !important; overflow: hidden; }
      .av-page.av-ios .av-import-rail { display: none !important; }
      .av-page.av-ios .av-import-main { padding: 20px 20px 16px !important; overflow-y: auto !important; max-height: 88vh; }
      .av-page.av-ios .av-import-main h1 { font-family: inherit !important; font-size: 20px !important; font-weight: 700 !important; color: var(--ios-label) !important; margin: 4px 0 4px !important; }
      .av-page.av-ios .av-import-lead { color: var(--ios-secondary) !important; font-size: 11.5px !important; line-height: 1.65 !important; margin: 0 0 10px !important; }
      .av-page.av-ios .av-import-tabs { display: inline-flex !important; gap: 2px !important; padding: 2px !important; border-radius: 10px !important; background: rgba(118,118,128,.12) !important; border: none !important; margin: 4px 0 11px !important; }
      .av-page.av-ios .av-import-tabs button { height: 30px; padding: 0 13px !important; border: none !important; border-radius: 8px !important; background: transparent !important; color: var(--ios-secondary) !important; font-size: 12px !important; font-weight: 600 !important; }
      .av-page.av-ios .av-import-tabs button.on { background: #fff !important; color: var(--ios-label) !important; box-shadow: 0 1px 3px rgba(0,0,0,.12); }
      .av-page.av-ios .av-import-drop { width: 100%; display: flex; flex-direction: column; align-items: center; gap: 5px; padding: 18px 12px !important; border-radius: 18px !important; border: 1px dashed rgba(0,122,255,.38) !important; background: rgba(0,122,255,.055) !important; color: var(--ios-label2) !important; font-size: 12px; font-weight: 600; text-align: center; cursor: pointer; }
      .av-page.av-ios .av-import-drop small { font-size: 10px !important; color: var(--ios-tertiary) !important; font-weight: 500; line-height: 1.5; }
      .av-page.av-ios .av-import-drop em { font-style: normal; font-size: 10px; color: #0A6FE0; }
      .av-page.av-ios .av-import-folder-icon { width: 38px; height: 38px; border-radius: 12px; display: inline-grid; place-items: center; background: rgba(0,122,255,.12); color: var(--ios-blue); }
      .av-page.av-ios .av-import-meta { display: grid !important; grid-template-columns: 1fr !important; gap: 10px !important; margin-top: 12px !important; }
      .av-page.av-ios .av-import-meta label, .av-page.av-ios .av-import-field { display: flex; flex-direction: column; gap: 5px; color: var(--ios-secondary); font-size: 11px; font-weight: 600; }
      .av-page.av-ios .av-import-meta input, .av-page.av-ios .av-import-meta textarea, .av-page.av-ios .av-import-main input[type=text], .av-page.av-ios .av-import-main textarea { width: 100%; min-height: 38px; padding: 9px 12px !important; border: .5px solid var(--ios-hair) !important; border-radius: 12px !important; background: rgba(255,255,255,.9) !important; color: var(--ios-label) !important; font-size: 12px !important; outline: none; resize: none; line-height: 1.6; }
      .av-page.av-ios .av-import-config { display: flex; flex-direction: column; gap: 11px; margin-top: 12px !important; }
      .av-page.av-ios .av-type-grid { display: grid !important; grid-template-columns: repeat(3, minmax(0,1fr)) !important; gap: 8px !important; }
      .av-page.av-ios .av-type-card { padding: 9px 10px !important; border-radius: 14px !important; border: 1px solid var(--ios-hair) !important; background: rgba(255,255,255,.82) !important; color: var(--ios-label2) !important; text-align: left; }
      .av-page.av-ios .av-type-card.on { border-color: var(--ios-blue) !important; background: rgba(0,122,255,.07) !important; color: #0A6FE0 !important; box-shadow: 0 0 0 2px rgba(0,122,255,.09); }
      .av-page.av-ios .av-type-card b { display: block; font-size: 12px; font-weight: 600; }
      .av-page.av-ios .av-type-card small { display: block; margin-top: 2px; color: var(--ios-tertiary); font-size: 10px; }
      .av-page.av-ios .av-tag-picker { display: flex; flex-wrap: wrap; gap: 6px; }
      .av-page.av-ios .av-tag-chip { height: 28px; padding: 0 11px !important; border-radius: 99px !important; border: .5px solid var(--ios-hair) !important; background: rgba(255,255,255,.82) !important; color: var(--ios-secondary) !important; font-size: 11px !important; font-weight: 600; }
      .av-page.av-ios .av-tag-chip.on { background: rgba(0,122,255,.12) !important; border-color: rgba(0,122,255,.26) !important; color: #0A6FE0 !important; }
      .av-page.av-ios .av-tag-add input { height: 30px; border-radius: 999px; border: .5px solid var(--ios-hair); padding: 0 11px; font-size: 11px; background: #fff; color: var(--ios-label); }
      .av-page.av-ios .av-import-actions, .av-page.av-ios .av-import-foot { display: flex; align-items: center; gap: 8px; justify-content: flex-end; flex-wrap: wrap; margin-top: 14px !important; padding-top: 12px; border-top: .5px solid var(--ios-hair); }
      .av-page.av-ios .av-import-close { width: 30px; height: 30px; border: none; border-radius: 99px; background: rgba(118,118,128,.12); color: var(--ios-label2); font-size: 18px; line-height: 1; display: grid; place-items: center; }
      .av-page.av-ios .av-folder, .av-page.av-ios .av-remove-dialog, .av-page.av-ios .av-compare-dialog, .av-page.av-ios .av-config-dialog, .av-page.av-ios .av-arch-dialog, .av-page.av-ios .av-pc-dialog, .av-page.av-ios .av-drill-prompt-dialog { border: .5px solid rgba(255,255,255,.9) !important; border-radius: 28px 28px 0 0 !important; background: rgba(248,248,252,.98) !important; color: var(--ios-label) !important; box-shadow: 0 -20px 60px -20px rgba(0,20,60,.35) !important; width: min(700px, calc(100vw - 24px)) !important; max-height: 88vh; margin: 0 auto; }
      .av-page.av-ios .av-import-scrim > .av-folder, .av-page.av-ios .av-folder-scrim .av-folder, .av-page.av-ios .av-folder-scrim > div > .av-folder { align-self: flex-end; }
      .av-page.av-ios .av-folder-scrim .av-folder, .av-page.av-ios .av-folder { align-self: flex-end; border-radius: 28px 28px 0 0 !important; width: min(620px, calc(100vw - 24px)) !important; }
      .av-page.av-ios .av-folder-head, .av-page.av-ios .av-arch-dialog-head, .av-page.av-ios .av-config-head, .av-page.av-ios .av-pc-dialog-head, .av-page.av-ios .av-compare-dialog-head { padding: 18px 20px 12px !important; border-bottom: .5px solid var(--ios-hair) !important; }
      .av-page.av-ios .av-folder-head h2, .av-page.av-ios .av-arch-dialog-head h2, .av-page.av-ios .av-config-head h2, .av-page.av-ios .av-pc-dialog-head h2, .av-page.av-ios .av-compare-dialog-head h2 { font-family: inherit !important; font-size: 19px !important; font-weight: 700 !important; color: var(--ios-label) !important; letter-spacing: -.015em !important; margin: 3px 0 0 !important; }
      .av-page.av-ios .av-arch-dialog-head p, .av-page.av-ios .av-compare-dialog-head p { color: var(--ios-tertiary) !important; font-size: 11px !important; line-height: 1.6 !important; }
      .av-page.av-ios .av-folder-path, .av-page.av-ios .av-folder-crumbs button, .av-page.av-ios .av-folder-entry { font-family: inherit !important; color: var(--ios-label2); font-size: 11px !important; }
      .av-page.av-ios .av-folder-path { padding: 10px 20px !important; border-bottom: .5px solid var(--ios-hair) !important; color: var(--ios-tertiary) !important; }
      .av-page.av-ios .av-folder-crumbs { padding: 8px 20px !important; border-bottom: .5px solid var(--ios-hair) !important; }
      .av-page.av-ios .av-folder-entry { padding: 10px 20px !important; border-bottom: .5px solid var(--ios-hair) !important; background: transparent !important; color: var(--ios-label) !important; }
      .av-page.av-ios .av-folder-entry:hover { background: rgba(118,118,128,.07) !important; }
      .av-page.av-ios .av-folder-foot, .av-page.av-ios .av-arch-dialog-foot, .av-page.av-ios .av-config-foot, .av-page.av-ios .av-pc-dialog-foot { padding: 12px 20px 16px !important; border-top: .5px solid var(--ios-hair) !important; color: var(--ios-tertiary) !important; font-size: 10.5px !important; }
      .av-page.av-ios .av-arch-dialog-body, .av-page.av-ios .av-config-body, .av-page.av-ios .av-pc-dialog-body { padding: 12px 20px !important; }
      .av-page.av-ios .av-arch-dialog-foot > div, .av-page.av-ios .av-import-actions { gap: 8px; }
      .av-page.av-ios .av-wf-drawer { width: min(680px, 100vw) !important; height: 100%; border-left: .5px solid rgba(255,255,255,.9); background: rgba(248,248,252,.985) !important; color: var(--ios-label) !important; border-radius: 28px 0 0 28px; box-shadow: var(--ios-shadow-float); }
      .av-page.av-ios .av-wf-drawer-head { border-bottom: .5px solid var(--ios-hair) !important; padding: 18px 20px 12px !important; }
      .av-page.av-ios .av-wf-drawer-head h2 { color: var(--ios-label) !important; font-family: inherit !important; font-size: 19px !important; font-weight: 700 !important; }
      .av-page.av-ios .av-wf-drawer-body { padding: 14px 20px !important; color: var(--ios-label2) !important; }
      .av-page.av-ios label, .av-page.av-ios small { color: inherit; }

      /* ---- Responsive ---- */
      @media (max-width: 1100px) {
        .av-page.av-ios .av-matrix { grid-template-columns: 1fr !important; }
        .av-page.av-ios .av-impact-layout { grid-template-columns: 1fr !important; }
        .av-page.av-ios .av-impact-nav { position: static !important; flex-direction: row !important; flex-wrap: nowrap !important; overflow-x: auto !important; padding: 6px !important; }
        .av-page.av-ios .av-impact-nav-title, .av-page.av-ios .av-impact-nav-foot { display: none !important; }
        .av-page.av-ios .av-impact-nav-item { width: auto !important; flex: 0 0 auto; }
        .av-page.av-ios .av-impact-nav-item b { white-space: nowrap; }
        .av-page.av-ios .av-info-grid { grid-template-columns: 1fr !important; }
      }
      @media (max-width: 760px) {
        .av-page.av-ios .av-wrap { padding: 0 14px 44px !important; }
        .av-page.av-ios .av-topbar { margin: 0 -14px !important; padding: 0 14px !important; gap: 8px; }
        .av-page.av-ios .av-breadcrumb, .av-page.av-ios .av-search, .av-page.av-ios .av-sync-pill, .av-page.av-ios .av-model-pill { display: none !important; }
        .av-page.av-ios .av-brand small { display: none !important; }
        .av-page.av-ios .av-top-actions { gap: 5px; }
        .av-page.av-ios .av-add-btn { padding: 0 11px !important; font-size: 11px !important; }
        .av-page.av-ios .av-tool-btn:not(.icon-only) { display: none; }
        .av-page.av-ios .av-ios-hero { padding: 20px 18px 18px; border-radius: 24px; }
        .av-page.av-ios .av-ios-hero h2 { font-size: 21px !important; }
        .av-page.av-ios .av-ios-home-head h1 { font-size: 29px; }
        .av-page.av-ios .av-stats { grid-template-columns: repeat(2, minmax(0,1fr)) !important; gap: 10px !important; }
        .av-page.av-ios .av-rail, .av-page.av-ios .av-plugin-grid { grid-template-columns: 1fr !important; }
        .av-page.av-ios .av-matrix .av-row:not(.head) { grid-template-columns: auto auto auto auto 1fr; grid-template-areas: "ident ident ident status status" "kind cov risk ep ver" "actions actions actions actions actions"; }
        .av-page.av-ios .av-project-head { flex-direction: column; padding: 16px !important; }
        .av-page.av-ios .av-tabs { top: 60px; margin: 12px 0 10px !important; }
        .av-page.av-ios .av-impact-hero { padding: 20px 18px 18px !important; }
        .av-page.av-ios .av-impact-hero h2 { font-size: 21px !important; }
        .av-page.av-ios .av-impact-kpis { grid-template-columns: repeat(2, minmax(0,1fr)) !important; gap: 10px !important; }
        .av-page.av-ios .av-kv { grid-template-columns: repeat(2, minmax(0,1fr)) !important; }
        .av-page.av-ios .av-head-actions { width: 100%; }
        .av-page.av-ios .av-type-grid { grid-template-columns: 1fr !important; }
        .av-page.av-ios .av-import-main { padding: 16px 14px 12px !important; }
        .av-page.av-ios .av-wf-grid, .av-page.av-ios .av-wf-stats { grid-template-columns: 1fr !important; }
      }

      /* ---- refinements from live verification ---- */
      .av-page.av-ios .av-tab { text-transform: none !important; letter-spacing: 0 !important; }
      .av-page.av-ios .av-version-select { position: relative; }
      .av-page.av-ios .av-version-trigger { height: 34px; padding: 0 12px !important; border: none !important; border-radius: 12px !important; background: rgba(118,118,128,.11) !important; color: var(--ios-label) !important; font-size: 11px !important; font-weight: 600; display: inline-flex; align-items: center; gap: 8px; }
      .av-page.av-ios .av-version-trigger i { font-style: normal; color: var(--ios-tertiary); }
      .av-page.av-ios .av-version-menu { position: absolute; right: 0; top: 42px; z-index: 95; min-width: 240px; padding: 6px; border-radius: 16px; background: rgba(248,248,252,.985); border: .5px solid rgba(60,60,67,.12); box-shadow: var(--ios-shadow-float); }
      .av-page.av-ios .av-version-option { display: flex; align-items: center; gap: 6px; width: 100%; padding: 8px 9px; border: none; border-radius: 10px; background: transparent; text-align: left; font-size: 11px; color: var(--ios-label2); }
      .av-page.av-ios .av-version-option:hover { background: rgba(118,118,128,.08); }
      .av-page.av-ios .av-version-option.on { background: rgba(0,122,255,.10); color: #0A6FE0; }
      .av-page.av-ios .av-version-option b { font-weight: 700; }
      .av-page.av-ios .av-version-option em { font-style: normal; color: var(--ios-tertiary); font-size: 10px; }
      .av-page.av-ios .av-version-option small { margin-left: auto; color: var(--ios-tertiary); font-size: 10px; }
      .av-page.av-ios .av-version-check { width: 14px; color: var(--ios-blue); font-size: 11px; }
      .av-page.av-ios svg text[font-size="5"], .av-page.av-ios svg text[font-size="6"], .av-page.av-ios svg text[font-size="6.5"], .av-page.av-ios svg text[font-size="7"], .av-page.av-ios svg text[font-size="7.5"], .av-page.av-ios svg text[font-size="8"], .av-page.av-ios svg text[font-size="8.5"], .av-page.av-ios svg text[font-size="9"], .av-page.av-ios svg text[font-size="9.5"] { font-size: 10px !important; }
      .av-page.av-ios svg text[font-size="5px"], .av-page.av-ios svg text[font-size="6px"], .av-page.av-ios svg text[font-size="7px"], .av-page.av-ios svg text[font-size="8px"], .av-page.av-ios svg text[font-size="9px"], .av-page.av-ios svg text[font-size="9.5px"] { font-size: 10px !important; }

      /* ---- iOS controls & workflow/endpoints/plugin refinements ---- */
      .av-page.av-ios .av-switch { position: relative; width: 42px; height: 25px; padding: 0; border: none !important; border-radius: 99px !important; background: rgba(118,118,128,.24) !important; flex: 0 0 auto; cursor: pointer; transition: background .25s ease; }
      .av-page.av-ios .av-switch i { position: absolute; left: 2px; top: 2px; width: 21px; height: 21px; margin: 0 !important; border-radius: 50%; background: #fff !important; box-shadow: 0 2px 5px rgba(0,0,0,.22); transition: transform .28s cubic-bezier(.32,.72,0,1); }
      .av-page.av-ios .av-switch.on { background: #34C759 !important; }
      .av-page.av-ios .av-switch.on i { transform: translateX(17px); }
      .av-page.av-ios .av-setting-row input[type=text], .av-page.av-ios .av-setting-row input[type=url], .av-page.av-ios .av-setting-row select, .av-page.av-ios .av-api-input { height: 34px !important; padding: 0 11px !important; border: .5px solid var(--ios-hair) !important; border-radius: 12px !important; background: rgba(255,255,255,.9) !important; color: var(--ios-label) !important; font-size: 11.5px !important; font-family: inherit !important; outline: none; }
      .av-page.av-ios .av-setting-row input:focus, .av-page.av-ios .av-setting-row select:focus { border-color: rgba(0,122,255,.5) !important; box-shadow: 0 0 0 3px rgba(0,122,255,.10); }
      .av-page.av-ios .av-setting-row { border-bottom: .5px solid var(--ios-hair) !important; }
      .av-page.av-ios .av-plugin-onboard { margin-top: 16px; padding: 15px 17px !important; border-radius: 22px !important; border: .5px solid rgba(255,149,0,.22) !important; background: rgba(255,149,0,.09) !important; color: #7A5200 !important; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; font-size: 12px !important; line-height: 1.65; }
      .av-page.av-ios .av-plugin-onboard b { font-weight: 700; }
      .av-page.av-ios .av-plugin-onboard-actions { display: flex; gap: 7px; flex-wrap: wrap; }
      .av-page.av-ios .av-settings-warning { margin: 8px 0 0; padding: 10px 13px; border-radius: 14px !important; border: .5px solid rgba(255,59,48,.22) !important; background: rgba(255,59,48,.08) !important; color: #C4160C !important; font-size: 11.5px !important; line-height: 1.6; }
      .av-page.av-ios .av-import-meta label { align-items: stretch; text-align: left; }
      .av-page.av-ios .av-import-meta label > span { text-align: left; }
      .av-page.av-ios .av-import-folder-icon { border: none !important; border-radius: 12px !important; background: rgba(0,122,255,.12) !important; color: var(--ios-blue) !important; }
      /* endpoints */
      .av-page.av-ios .av-ep-summary { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 12px 16px 0; color: var(--ios-secondary); font-size: 11px; }
      .av-page.av-ios .av-ep-summary b { font-size: 20px; font-weight: 700; color: var(--ios-label); letter-spacing: -.02em; margin-right: 3px; }
      .av-page.av-ios .av-ep-summary .pub b { color: #248A3D; }
      .av-page.av-ios .av-ep-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 12px 16px !important; margin: 0 !important; border-bottom: .5px solid var(--ios-hair); background: transparent !important; }
      .av-page.av-ios .av-ep-search { display: flex; align-items: center; gap: 6px; flex: 1 1 220px; height: 36px; padding: 0 12px; border: none !important; border-radius: 12px !important; background: rgba(118,118,128,.10) !important; color: var(--ios-tertiary) !important; font-size: 12px; }
      .av-page.av-ios .av-ep-search input { flex: 1; min-width: 0; height: 100%; border: none !important; outline: none; background: transparent !important; color: var(--ios-label) !important; font-size: 12px !important; padding: 0 !important; }
      .av-page.av-ios .av-ep-methods { display: inline-flex; gap: 2px; flex-wrap: wrap; padding: 2px; border-radius: 10px; background: rgba(118,118,128,.12); }
      .av-page.av-ios .av-ep-methods button { height: 28px; padding: 0 10px !important; border: none !important; border-radius: 8px !important; background: transparent !important; color: var(--ios-secondary) !important; font-size: 11px !important; font-weight: 600; }
      .av-page.av-ios .av-ep-methods button.on { background: #fff !important; color: var(--ios-label) !important; box-shadow: 0 1px 3px rgba(0,0,0,.12), 0 3px 8px -5px rgba(0,0,0,.18); }
      .av-page.av-ios .av-ep-toolbar > button, .av-page.av-ios .av-ep-actions button { height: 30px; padding: 0 11px !important; border: .5px solid var(--ios-hair) !important; border-radius: 99px !important; background: rgba(255,255,255,.82) !important; color: var(--ios-label2) !important; font-size: 11px !important; font-weight: 600; }
      .av-page.av-ios .av-ep-toolbar > button.on { background: rgba(0,122,255,.11) !important; border-color: rgba(0,122,255,.22) !important; color: #0A6FE0 !important; }
      .av-page.av-ios .av-ep-actions { display: flex; gap: 6px; flex-wrap: wrap; }
      .av-page.av-ios .av-ep-row { display: flex; align-items: center; gap: 11px; padding: 10px 16px !important; border-top: .5px solid var(--ios-hair) !important; }
      .av-page.av-ios .av-ep-main { flex: 1; min-width: 0; }
      .av-page.av-ios .av-ep-main b { display: block; font-size: 12.5px; font-weight: 600; color: var(--ios-label); }
      .av-page.av-ios .av-ep-main code { display: block; margin-top: 2px; color: var(--ios-tertiary); font-size: 10.5px; background: transparent !important; }
      .av-page.av-ios .av-ep-auth { font-size: 10px; font-weight: 600; color: var(--ios-tertiary); background: rgba(118,118,128,.09); padding: 2px 8px; border-radius: 99px; white-space: nowrap; }
      .av-page.av-ios .av-ep-auth.pub { background: rgba(52,199,89,.13); color: #1E7F38; }
      .av-page.av-ios .av-ep-copy { width: 26px; height: 26px; border: none; border-radius: 8px; background: rgba(118,118,128,.08); color: var(--ios-tertiary); }
      .av-page.av-ios .av-ep-group, .av-page.av-ios .av-ep-module { border-top: .5px solid var(--ios-hair); }
      .av-page.av-ios .av-ep-group-head { padding: 11px 16px !important; background: rgba(118,118,128,.045) !important; color: var(--ios-label) !important; }
      /* workflow */
      .av-page.av-ios .av-wf-shell { color: var(--ios-label); }
      .av-page.av-ios .av-wf-shell .av-wf-top h2 { font-family: inherit !important; font-size: 21px !important; font-weight: 700 !important; letter-spacing: -.02em; color: var(--ios-label) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-top p { color: var(--ios-secondary) !important; font-size: 12px !important; line-height: 1.7; }
      .av-page.av-ios .av-wf-shell .av-wf-stats { gap: 12px !important; }
      .av-page.av-ios .av-wf-shell .av-wf-stats > * { border-radius: 20px !important; background: var(--ios-card) !important; border: .5px solid rgba(255,255,255,.86) !important; box-shadow: var(--ios-shadow) !important; padding: 13px 15px !important; color: var(--ios-label) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-explorer, .av-page.av-ios .av-wf-shell .av-wf-detail, .av-page.av-ios .av-wf-shell .av-wf-rail { border-radius: 22px !important; background: var(--ios-card) !important; border: .5px solid rgba(255,255,255,.86) !important; box-shadow: var(--ios-shadow) !important; overflow: hidden; }
      .av-page.av-ios .av-wf-shell .av-wf-explorer-head, .av-page.av-ios .av-wf-shell .av-wf-rail-head { color: var(--ios-label) !important; font-size: 14px !important; font-weight: 700 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-filter-tab { font-size: 11px !important; color: var(--ios-secondary) !important; border-radius: 9px !important; border-bottom: none !important; }
      .av-page.av-ios .av-wf-shell .av-wf-filter-tab.on { background: rgba(0,122,255,.10) !important; color: #0A6FE0 !important; font-weight: 700 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-change, .av-page.av-ios .av-wf-shell .av-wf-card { border-color: var(--ios-hair) !important; }

      .av-page.av-ios .av-head-actions { border: none !important; background: transparent !important; padding: 0 !important; box-shadow: none !important; gap: 7px !important; }
      .av-page.av-ios .av-head-actions > * { border-color: transparent; }
      .av-page.av-ios .av-import-main { background: transparent !important; }
      .av-page.av-ios .av-import-meta label > span { display: block; margin-bottom: 1px; font-size: 11px; font-weight: 600; color: var(--ios-secondary); }
      .av-page.av-ios .av-wf-grid { gap: 12px !important; }

      /* ===== dialogs: centered iOS modals ===== */
      .av-page.av-ios .av-import-scrim, .av-page.av-ios .av-folder-scrim { display: flex !important; align-items: center !important; justify-content: center !important; padding: 24px !important; background: rgba(20,20,30,.32) !important; -webkit-backdrop-filter: blur(10px) saturate(120%) !important; backdrop-filter: blur(10px) saturate(120%) !important; overflow-y: auto !important; }
      .av-page.av-ios .av-wf-drawer-scrim { display: flex !important; align-items: stretch !important; justify-content: flex-end !important; padding: 0 !important; background: rgba(20,20,30,.32) !important; -webkit-backdrop-filter: blur(10px) saturate(120%) !important; backdrop-filter: blur(10px) saturate(120%) !important; }
      .av-page.av-ios .av-folder-scrim > *, .av-page.av-ios .av-import-scrim > * { align-self: center !important; margin-top: 0 !important; margin-bottom: 0 !important; flex-shrink: 0; }
      .av-page.av-ios .av-wf-drawer { align-self: stretch !important; height: 100% !important; max-height: 100% !important; border-radius: 24px 0 0 24px !important; margin: 0 !important; }
      .av-page.av-ios .av-import-modal { width: min(720px, calc(100vw - 32px)) !important; height: auto !important; max-height: calc(100vh - 64px) !important; margin: 0 !important; border-radius: 28px !important; border: .5px solid rgba(255,255,255,.92) !important; background: rgba(248,248,252,.985) !important; box-shadow: 0 30px 70px -24px rgba(10,20,60,.45), 0 2px 8px rgba(0,0,0,.06) !important; overflow: hidden !important; }
      .av-page.av-ios .av-import-main { padding: 20px 22px 16px !important; max-height: calc(100vh - 64px) !important; overflow-y: auto !important; background: transparent !important; }
      .av-page.av-ios .av-import-foot { display: flex !important; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; margin-top: 16px !important; padding: 12px 0 0 !important; border-top: .5px solid var(--ios-hair) !important; background: transparent !important; color: var(--ios-tertiary) !important; font-size: 10.5px !important; }
      .av-page.av-ios .av-import-foot > div { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-left: auto; }
      .av-page.av-ios .av-import-main .av-error { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-top: 10px !important; padding: 10px 12px !important; border-radius: 14px !important; }
      .av-page.av-ios .av-import-main .av-error .av-btn { background: rgba(255,255,255,.85) !important; color: var(--ios-label2) !important; }
      .av-page.av-ios .av-desc-note { margin-top: 8px; padding: 9px 11px; border-radius: 12px; background: rgba(0,122,255,.07); color: #0A6FE0; font-size: 11px; line-height: 1.6; }
      .av-page.av-ios .av-folder, .av-page.av-ios .av-confirm-dialog, .av-page.av-ios .av-remove-dialog, .av-page.av-ios .av-compare-dialog, .av-page.av-ios .av-config-dialog, .av-page.av-ios .av-arch-dialog, .av-page.av-ios .av-pc-dialog, .av-page.av-ios .av-drill-prompt-dialog { align-self: center !important; margin: 0 auto !important; max-height: calc(100vh - 64px) !important; overflow-y: auto !important; background: rgba(248,248,252,.985) !important; color: var(--ios-label) !important; border: .5px solid rgba(255,255,255,.92) !important; border-radius: 24px !important; box-shadow: 0 30px 70px -24px rgba(10,20,60,.45), 0 2px 8px rgba(0,0,0,.06) !important; }
      .av-page.av-ios .av-folder { width: min(600px, calc(100vw - 32px)) !important; }
      .av-page.av-ios .av-confirm-dialog { width: min(450px, calc(100vw - 32px)) !important; padding: 22px !important; }
      .av-page.av-ios .av-remove-dialog { width: min(560px, calc(100vw - 32px)) !important; }
      .av-page.av-ios .av-compare-dialog { width: min(720px, calc(100vw - 32px)) !important; }
      .av-page.av-ios .av-config-dialog { width: min(640px, calc(100vw - 32px)) !important; }
      .av-page.av-ios .av-arch-dialog { width: min(640px, calc(100vw - 32px)) !important; }
      .av-page.av-ios .av-pc-dialog { width: min(700px, calc(100vw - 32px)) !important; }
      .av-page.av-ios .av-pc-dialog.av-impact-picker { width: min(920px, calc(100vw - 32px)) !important; }
      .av-page.av-ios .av-drill-prompt-dialog { width: min(600px, calc(100vw - 32px)) !important; }
      .av-page.av-ios .av-confirm-head h2 { margin: 3px 0 0 !important; font-family: inherit !important; font-size: 19px !important; font-weight: 700 !important; line-height: 1.3 !important; letter-spacing: -.015em !important; color: var(--ios-label) !important; }
      .av-page.av-ios .av-confirm-message { margin: 10px 0 0 !important; color: var(--ios-secondary) !important; font-size: 12px !important; line-height: 1.72 !important; }
      .av-page.av-ios .av-confirm-foot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 18px !important; }
      .av-page.av-ios .av-confirm-foot .av-btn.danger, .av-page.av-ios .av-remove-foot .av-btn.danger { background: rgba(255,59,48,.11) !important; color: #C4160C !important; box-shadow: none !important; }
      .av-page.av-ios .av-remove-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 20px 20px 8px !important; }
      .av-page.av-ios .av-remove-head h2 { margin: 3px 0 0; font-size: 19px; font-weight: 700; letter-spacing: -.015em; color: var(--ios-label); }
      .av-page.av-ios .av-remove-copy { margin: 0 !important; padding: 0 20px 12px; color: var(--ios-secondary) !important; font-size: 12px !important; line-height: 1.72 !important; }
      .av-page.av-ios .av-remove-options { display: flex; flex-direction: column; gap: 8px; padding: 0 18px 14px !important; }
      .av-page.av-ios .av-remove-option { display: flex; align-items: flex-start; gap: 10px; padding: 11px 12px !important; border: .5px solid var(--ios-hair) !important; border-radius: 14px !important; background: rgba(118,118,128,.055) !important; cursor: pointer; transition: background .2s ease, border-color .2s ease; }
      .av-page.av-ios .av-remove-option:has(input:checked) { background: rgba(255,59,48,.065) !important; border-color: rgba(255,59,48,.28) !important; }
      .av-page.av-ios .av-remove-option input { flex: 0 0 auto; width: 18px !important; height: 18px !important; margin: 1px 0 0 !important; accent-color: var(--ios-red); }
      .av-page.av-ios .av-remove-option code { color: var(--ios-label) !important; font-family: inherit !important; font-size: 11.5px !important; font-weight: 600; background: transparent !important; }
      .av-page.av-ios .av-remove-option small { display: block; margin-top: 2px !important; color: var(--ios-tertiary) !important; font-size: 10.5px !important; line-height: 1.55 !important; }
      .av-page.av-ios .av-remove-foot { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; padding: 12px 20px 16px !important; border-top: .5px solid var(--ios-hair) !important; }
      .av-page.av-ios .av-remove-foot > span { color: var(--ios-tertiary) !important; font-size: 10.5px !important; }
      .av-page.av-ios .av-remove-actions { display: flex; align-items: center; gap: 8px; margin-left: auto; }
      .av-page.av-ios .av-remove-head .av-af-close, .av-page.av-ios .av-folder-head .av-af-close { width: 30px; height: 30px; border: none; border-radius: 50%; background: rgba(118,118,128,.12); color: var(--ios-label2); font-size: 18px; line-height: 1; display: grid; place-items: center; }
      .av-page.av-ios .av-folder-head h2, .av-page.av-ios .av-config-head h2, .av-page.av-ios .av-compare-dialog-head h2, .av-page.av-ios .av-arch-dialog-head h2, .av-page.av-ios .av-pc-dialog-head h2 { font-family: inherit !important; font-size: 19px !important; font-weight: 700 !important; letter-spacing: -.015em !important; color: var(--ios-label) !important; margin: 3px 0 0 !important; }
      .av-page.av-ios .av-config-foot .av-btn, .av-page.av-ios .av-compare-dialog-foot .av-btn, .av-page.av-ios .av-arch-dialog-foot .av-btn, .av-page.av-ios .av-pc-dialog-foot .av-btn { height: 36px; }
      @media (max-width: 760px) {
        .av-page.av-ios .av-import-scrim, .av-page.av-ios .av-folder-scrim { padding: 12px !important; }
        .av-page.av-ios .av-import-modal { width: 100% !important; max-height: calc(100dvh - 24px) !important; border-radius: 24px !important; }
        .av-page.av-ios .av-import-main { padding: 16px 14px 12px !important; max-height: calc(100dvh - 24px) !important; }
        .av-page.av-ios .av-folder, .av-page.av-ios .av-confirm-dialog, .av-page.av-ios .av-remove-dialog, .av-page.av-ios .av-compare-dialog, .av-page.av-ios .av-config-dialog, .av-page.av-ios .av-arch-dialog, .av-page.av-ios .av-pc-dialog, .av-page.av-ios .av-drill-prompt-dialog { width: calc(100vw - 24px) !important; max-height: calc(100dvh - 24px) !important; }
      }

      .av-page.av-ios .av-import-modal, .av-page.av-ios .av-folder, .av-page.av-ios .av-confirm-dialog, .av-page.av-ios .av-remove-dialog, .av-page.av-ios .av-compare-dialog, .av-page.av-ios .av-config-dialog, .av-page.av-ios .av-arch-dialog, .av-page.av-ios .av-pc-dialog, .av-page.av-ios .av-drill-prompt-dialog { position: relative !important; }
      .av-page.av-ios .av-config-head .av-import-close, .av-page.av-ios .av-compare-dialog-head .av-import-close { position: absolute !important; top: 18px !important; right: 20px !important; }
      .av-page.av-ios .av-impact-graph-search, .av-page.av-ios .av-impact-graph-search input { height: 34px; border: none !important; border-radius: 12px !important; background: rgba(118,118,128,.10) !important; color: var(--ios-label) !important; font-size: 11.5px !important; padding: 0 11px !important; outline: none; }
      .av-page.av-ios .av-impact-picker-bar { border-radius: 0 0 14px 14px; }
      .av-page.av-ios .av-impact-graph-list { padding: 4px 10px; }
      .av-page.av-ios .av-impact-graph-list .av-impact-commit { border-radius: 12px; border-bottom: none !important; margin-bottom: 2px; }

      /* ===== iOS workflow page (matches docs/workflow-assets illustrations) ===== */
      .av-page.av-ios .av-wf-shell { gap: 14px !important; color: var(--ios-label); }
      .av-page.av-ios .av-wf-shell .av-wf-top { align-items: center; padding: 2px 0 0 !important; gap: 16px; flex-wrap: wrap; }
      .av-page.av-ios .av-wf-shell .av-wf-top h2 { margin: 0 0 4px !important; font-family: inherit !important; font-size: 21px !important; font-weight: 700 !important; letter-spacing: -.02em !important; color: var(--ios-label) !important; line-height: 1.25; }
      .av-page.av-ios .av-wf-shell .av-wf-top p { max-width: 760px; margin: 0 !important; color: var(--ios-secondary) !important; font-size: 12px !important; line-height: 1.7 !important; font-weight: 400; }
      .av-page.av-ios .av-wf-shell .av-wf-actions { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
      .av-page.av-ios .av-wf-shell .av-wf-stats { display: grid !important; grid-template-columns: repeat(5, minmax(0,1fr)) !important; gap: 12px !important; }
      .av-page.av-ios .av-wf-shell .av-wf-stat { position: relative; min-width: 0; padding: 13px 15px 12px !important; border-radius: 20px !important; background: rgba(255,255,255,.86) !important; border: .5px solid rgba(255,255,255,.88) !important; box-shadow: var(--ios-shadow) !important; -webkit-backdrop-filter: blur(22px) saturate(160%); backdrop-filter: blur(22px) saturate(160%); color: var(--ios-label) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-stat-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
      .av-page.av-ios .av-wf-shell .av-wf-stat-top span { color: var(--ios-secondary) !important; font-family: inherit !important; font-size: 11px !important; font-weight: 600; letter-spacing: 0 !important; text-transform: none !important; line-height: 1.4; }
      .av-page.av-ios .av-wf-shell .av-wf-stat-top i { display: grid !important; place-items: center; width: 24px !important; height: 24px !important; border: none !important; border-radius: 8px !important; background: var(--ios-blue) !important; color: #fff !important; font-family: inherit !important; font-size: 12px !important; font-weight: 700 !important; font-style: normal; flex: 0 0 auto; box-shadow: 0 4px 10px -5px rgba(0,122,255,.45); }
      .av-page.av-ios .av-wf-shell .av-wf-stat.teal .av-wf-stat-top i { background: #007AFF !important; }
      .av-page.av-ios .av-wf-shell .av-wf-stat.slate .av-wf-stat-top i { background: #5856D6 !important; box-shadow: 0 4px 10px -5px rgba(88,86,214,.45); }
      .av-page.av-ios .av-wf-shell .av-wf-stat.amber .av-wf-stat-top i { background: #30B0C7 !important; box-shadow: 0 4px 10px -5px rgba(48,176,199,.45); }
      .av-page.av-ios .av-wf-shell .av-wf-stat.sage .av-wf-stat-top i, .av-page.av-ios .av-wf-shell .av-wf-stat.danger .av-wf-stat-top i { background: #FF9500 !important; box-shadow: 0 4px 10px -5px rgba(255,149,0,.45); }
      .av-page.av-ios .av-wf-shell .av-wf-stat.violet .av-wf-stat-top i { background: #AF52DE !important; box-shadow: 0 4px 10px -5px rgba(175,82,222,.45); }
      .av-page.av-ios .av-wf-shell .av-wf-stat b { display: block; margin: 6px 0 3px !important; color: var(--ios-label) !important; font-family: inherit !important; font-size: 26px !important; font-weight: 700 !important; line-height: 1.05 !important; letter-spacing: -.03em !important; }
      .av-page.av-ios .av-wf-shell .av-wf-stat-foot { display: flex; align-items: center; gap: 7px; margin-top: 8px !important; min-width: 0; }
      .av-page.av-ios .av-wf-shell .av-wf-stat-foot em { flex: 0 0 auto; padding: 2px 8px !important; border: none !important; border-radius: 7px !important; background: rgba(0,122,255,.11) !important; color: #0A6FE0 !important; font-family: inherit !important; font-size: 10px !important; font-weight: 700 !important; font-style: normal; line-height: 1.5; }
      .av-page.av-ios .av-wf-shell .av-wf-stat.slate .av-wf-stat-foot em { background: rgba(88,86,214,.11) !important; color: #4B48C7 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-stat.amber .av-wf-stat-foot em { background: rgba(48,176,199,.13) !important; color: #1B7E92 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-stat.sage .av-wf-stat-foot em, .av-page.av-ios .av-wf-shell .av-wf-stat.danger .av-wf-stat-foot em { background: rgba(255,149,0,.14) !important; color: #A35A00 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-stat.violet .av-wf-stat-foot em { background: rgba(175,82,222,.12) !important; color: #7B2FA8 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-stat-foot small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ios-tertiary) !important; font-family: inherit !important; font-size: 10px !important; font-weight: 500; }
      /* three-column layout */
      .av-page.av-ios .av-wf-shell .av-wf-grid { display: grid !important; grid-template-columns: 260px minmax(0,1fr) 330px !important; gap: 12px !important; align-items: start !important; }
      .av-page.av-ios .av-wf-shell .av-wf-explorer, .av-page.av-ios .av-wf-shell .av-wf-detail, .av-page.av-ios .av-wf-shell .av-wf-rail { min-width: 0; }
      /* explorer */
      .av-page.av-ios .av-wf-shell .av-wf-explorer { border-radius: 22px !important; border: .5px solid rgba(255,255,255,.88) !important; background: rgba(255,255,255,.86) !important; box-shadow: var(--ios-shadow) !important; -webkit-backdrop-filter: blur(22px) saturate(160%); backdrop-filter: blur(22px) saturate(160%); overflow: hidden; }
      .av-page.av-ios .av-wf-shell .av-wf-explorer-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 15px 16px 11px !important; border-bottom: none !important; }
      .av-page.av-ios .av-wf-shell .av-wf-explorer-head b { color: var(--ios-label) !important; font-family: inherit !important; font-size: 15px !important; font-weight: 700 !important; letter-spacing: -.01em; }
      .av-page.av-ios .av-wf-shell .av-wf-explorer-head span { display: inline-grid !important; place-items: center; min-width: 24px; height: 22px; padding: 0 8px !important; border-radius: 99px !important; background: rgba(255,59,48,.10) !important; color: #C4160C !important; font-family: inherit !important; font-size: 10.5px !important; font-weight: 700 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-filter { display: grid !important; grid-template-columns: repeat(3, 1fr) !important; gap: 2px !important; margin: 0 10px 8px !important; padding: 3px !important; border: none !important; border-radius: 10px !important; background: rgba(118,118,128,.12) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-filter-tab { display: inline-flex !important; align-items: center; justify-content: center; gap: 4px; height: 28px; padding: 0 4px !important; border: none !important; border-radius: 8px !important; background: transparent !important; color: var(--ios-secondary) !important; font-family: inherit !important; font-size: 11px !important; font-weight: 600 !important; cursor: pointer; }
      .av-page.av-ios .av-wf-shell .av-wf-filter-tab.on { background: #FFFFFF !important; color: var(--ios-label) !important; font-weight: 700 !important; box-shadow: 0 1px 3px rgba(0,0,0,.10), 0 3px 8px -5px rgba(0,0,0,.15) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-filter-tab span { color: var(--ios-tertiary) !important; font-family: inherit !important; font-size: 10px !important; font-weight: 600 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-filter-tab.on span { color: var(--ios-secondary) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-list { display: flex; flex-direction: column; gap: 6px; max-height: calc(100vh - 370px); overflow-y: auto; padding: 0 10px 12px !important; scrollbar-width: thin; }
      .av-page.av-ios .av-wf-shell .av-wf-item { display: block; width: 100%; margin: 0; padding: 10px 11px !important; border-radius: 13px !important; border: 1px solid transparent !important; background: transparent !important; box-shadow: none !important; text-align: left; cursor: pointer; transition: background .2s ease, border-color .2s ease; }
      .av-page.av-ios .av-wf-shell .av-wf-item:hover { background: rgba(118,118,128,.07) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-item.on { background: rgba(0,122,255,.09) !important; border-color: rgba(0,122,255,.18) !important; box-shadow: none !important; }
      .av-page.av-ios .av-wf-shell .av-wf-item.invalid { box-shadow: none !important; }
      .av-page.av-ios .av-wf-shell .av-wf-item-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 7px; }
      .av-page.av-ios .av-wf-shell .av-wf-item-top b { display: -webkit-box !important; -webkit-line-clamp: 2 !important; -webkit-box-orient: vertical !important; overflow: hidden; white-space: normal !important; min-width: 0; color: var(--ios-label) !important; font-family: inherit !important; font-size: 11.5px !important; font-weight: 600 !important; line-height: 1.45 !important; letter-spacing: 0 !important; }
      .av-page.av-ios .av-wf-shell .av-tag { display: inline-flex !important; align-items: center; height: 20px; padding: 2px 8px !important; border: none !important; border-radius: 99px !important; background: rgba(118,118,128,.11) !important; color: #5A5A5E !important; font-family: inherit !important; font-size: 10px !important; font-weight: 600 !important; line-height: 1.4; white-space: nowrap; }
      .av-page.av-ios .av-wf-shell .av-tag.ok { background: rgba(52,199,89,.14) !important; color: #1E8E3E !important; }
      .av-page.av-ios .av-wf-shell .av-tag.warn { background: rgba(255,149,0,.14) !important; color: #A35A00 !important; }
      .av-page.av-ios .av-wf-shell .av-tag.risk { background: rgba(255,59,48,.12) !important; color: #C4160C !important; }
      .av-page.av-ios .av-wf-shell .av-wf-item-meta { display: flex; justify-content: space-between; gap: 6px; margin-top: 4px !important; color: var(--ios-tertiary) !important; font-family: inherit !important; font-size: 10px !important; font-weight: 500; line-height: 1.5; }
      .av-page.av-ios .av-wf-shell .av-wf-item-meta em { font-style: normal; }
      .av-page.av-ios .av-wf-shell .av-wf-item-bar { height: 4px !important; margin-top: 8px !important; border-radius: 99px !important; background: rgba(118,118,128,.15) !important; overflow: hidden; }
      .av-page.av-ios .av-wf-shell .av-wf-item-bar i { display: block; height: 100%; border-radius: 99px; background: linear-gradient(90deg, #34C759, #30B0C7) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-item.invalid .av-wf-item-bar i { background: linear-gradient(90deg, #FF9500, #FF375F) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-item-foot { display: flex; justify-content: space-between; margin-top: 5px !important; color: var(--ios-tertiary) !important; font-family: inherit !important; font-size: 10px !important; font-weight: 500; line-height: 1.5; }
      .av-page.av-ios .av-wf-shell .av-wf-item-foot strong { color: var(--ios-secondary) !important; font-weight: 600 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-list-empty { padding: 22px 12px; color: var(--ios-tertiary); font-size: 11px; text-align: center; }
      /* detail column */
      .av-page.av-ios .av-wf-shell .av-wf-detail { display: flex !important; flex-direction: column; gap: 12px !important; }
      .av-page.av-ios .av-wf-shell .av-wf-detail-head { display: flex !important; align-items: flex-start; justify-content: space-between; gap: 12px !important; padding: 16px 18px 15px !important; background: rgba(255,255,255,.86) !important; border: .5px solid rgba(255,255,255,.88) !important; border-radius: 22px !important; box-shadow: var(--ios-shadow) !important; -webkit-backdrop-filter: blur(22px) saturate(160%); backdrop-filter: blur(22px) saturate(160%); }
      .av-page.av-ios .av-wf-shell .av-wf-title-block { flex: 1 1 auto; min-width: 0; }
      .av-page.av-ios .av-wf-shell .av-wf-detail-head h3 { display: -webkit-box !important; -webkit-line-clamp: 2 !important; -webkit-box-orient: vertical !important; overflow: hidden; white-space: normal !important; margin: 0 !important; color: var(--ios-label) !important; font-family: inherit !important; font-size: 19px !important; font-weight: 700 !important; line-height: 1.32 !important; letter-spacing: -.02em !important; }
      .av-page.av-ios .av-wf-shell .av-wf-head-meta { margin-top: 5px !important; color: var(--ios-tertiary) !important; font-family: inherit !important; font-size: 10.5px !important; font-weight: 500; line-height: 1.55 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-header-status { flex: 0 0 auto; display: inline-flex; align-items: center; height: 24px; padding: 4px 11px !important; border-radius: 99px !important; font-family: inherit !important; font-size: 10.5px !important; font-weight: 700 !important; letter-spacing: 0 !important; white-space: nowrap; }
      .av-page.av-ios .av-wf-shell .av-wf-header-status.archive { background: rgba(52,199,89,.14) !important; color: #1E8E3E !important; }
      .av-page.av-ios .av-wf-shell .av-wf-header-status.active { background: rgba(0,122,255,.11) !important; color: #0A6FE0 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-header-status.check { background: rgba(255,149,0,.15) !important; color: #A35A00 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-card { background: rgba(255,255,255,.88) !important; border: .5px solid rgba(255,255,255,.88) !important; border-radius: 22px !important; box-shadow: var(--ios-shadow) !important; -webkit-backdrop-filter: blur(22px) saturate(160%); backdrop-filter: blur(22px) saturate(160%); overflow: hidden; padding-bottom: 0 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-card-head { display: flex !important; align-items: center; justify-content: space-between; gap: 10px !important; padding: 14px 16px 11px !important; border-bottom: none !important; background: transparent !important; }
      .av-page.av-ios .av-wf-shell .av-wf-card-head b { color: var(--ios-label) !important; font-family: inherit !important; font-size: 14px !important; font-weight: 700 !important; letter-spacing: -.01em; line-height: 1.4; }
      .av-page.av-ios .av-wf-shell .av-wf-card-head > span { flex: 0 0 auto; padding: 3px 9px !important; border: none !important; border-radius: 99px !important; font-family: inherit !important; font-size: 10.5px !important; font-weight: 600 !important; line-height: 1.4; }
      .av-page.av-ios .av-wf-shell .av-wf-stage-pill { background: rgba(0,122,255,.10) !important; color: #0A6FE0 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-archive-pill { background: rgba(52,199,89,.14) !important; color: #1E8E3E !important; }
      /* lifecycle stepper */
      .av-page.av-ios .av-wf-shell .av-wf-lifecycle { padding-bottom: 0 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-lifecycle .av-wf-stepper { position: relative; display: flex; margin: 4px 22px 4px !important; }
      .av-page.av-ios .av-wf-shell .av-wf-lifecycle .av-wf-stepper::before { content: ""; position: absolute; left: 10%; right: 10%; top: 17px !important; height: 2px !important; border-radius: 99px; background: rgba(118,118,128,.22) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-lifecycle .av-wf-stepper-fill { position: absolute; left: 10%; top: 17px !important; height: 2px !important; border-radius: 99px; background: #007AFF !important; }
      .av-page.av-ios .av-wf-shell .av-wf-lifecycle .av-wf-step { position: relative; z-index: 1; display: flex; flex: 1; flex-direction: column; align-items: center; gap: 8px !important; min-width: 0; }
      .av-page.av-ios .av-wf-shell .av-wf-lifecycle .av-wf-step i { display: grid !important; place-items: center; width: 34px !important; height: 34px !important; border: 2px solid rgba(118,118,128,.30) !important; border-radius: 50% !important; background: #FFFFFF !important; color: var(--ios-tertiary) !important; font-family: inherit !important; font-size: 12px !important; font-weight: 700 !important; font-style: normal; box-shadow: none !important; }
      .av-page.av-ios .av-wf-shell .av-wf-lifecycle .av-wf-step b { color: var(--ios-tertiary) !important; font-family: inherit !important; font-size: 11px !important; font-weight: 600 !important; line-height: 1.4; white-space: nowrap; }
      .av-page.av-ios .av-wf-shell .av-wf-lifecycle .av-wf-step.done i { border-color: #007AFF !important; background: #007AFF !important; color: #FFFFFF !important; }
      .av-page.av-ios .av-wf-shell .av-wf-lifecycle .av-wf-step.done b { color: var(--ios-label2) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-lifecycle .av-wf-step.active i { border-color: #007AFF !important; background: rgba(0,122,255,.10) !important; color: #007AFF !important; box-shadow: 0 0 0 4px rgba(0,122,255,.12) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-lifecycle .av-wf-step.active b { color: #0A6FE0 !important; font-weight: 700 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-loop-note { margin: 8px 24px 15px !important; padding: 0 !important; color: var(--ios-tertiary) !important; font-family: inherit !important; font-size: 10.5px !important; font-weight: 500; line-height: 1.5 !important; text-align: center; }
      /* acceptance */
      .av-page.av-ios .av-wf-shell .av-wf-accept-pill { padding: 3px 9px !important; border: none !important; border-radius: 99px !important; background: rgba(255,149,0,.14) !important; color: #A35A00 !important; font-family: inherit !important; font-size: 10.5px !important; font-weight: 700 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-accept-pill.done { background: rgba(52,199,89,.14) !important; color: #1E8E3E !important; }
      .av-page.av-ios .av-wf-shell .av-wf-accept-bar { height: 6px !important; margin: 0 16px !important; border-radius: 99px !important; background: rgba(118,118,128,.14) !important; overflow: hidden; }
      .av-page.av-ios .av-wf-shell .av-wf-accept-bar i { display: block; height: 100%; border-radius: 99px; background: linear-gradient(90deg, #34C759, #30B0C7) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-accept-stats { display: grid !important; grid-template-columns: repeat(4, 1fr) !important; margin: 10px 16px 4px !important; padding: 0 !important; border: none !important; border-radius: 14px !important; background: rgba(118,118,128,.07) !important; overflow: hidden; }
      .av-page.av-ios .av-wf-shell .av-wf-accept-stats > div { padding: 10px 6px 9px !important; border-right: .5px solid rgba(60,60,67,.10) !important; background: transparent !important; text-align: center; }
      .av-page.av-ios .av-wf-shell .av-wf-accept-stats > div:last-child { border-right: none !important; }
      .av-page.av-ios .av-wf-shell .av-wf-accept-stats b { display: block; color: var(--ios-label) !important; font-family: inherit !important; font-size: 18px !important; font-weight: 700 !important; line-height: 1.2 !important; letter-spacing: -.02em; }
      .av-page.av-ios .av-wf-shell .av-wf-accept-stats span { display: block; margin-top: 2px; color: var(--ios-secondary) !important; font-family: inherit !important; font-size: 10px !important; font-weight: 600 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-accept-card:has(.av-wf-accept-pill:not(.done)) .av-wf-accept-stats > div:nth-child(4) b { color: #A35A00 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-accept-list { display: flex; flex-direction: column; gap: 8px; max-height: 430px; overflow-y: auto; padding: 10px 16px 14px !important; scrollbar-width: thin; }
      .av-page.av-ios .av-wf-shell .av-wf-accept-item { margin: 0 !important; padding: 11px 12px !important; border: .5px solid rgba(60,60,67,.12) !important; border-radius: 14px !important; background: rgba(118,118,128,.055) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-accept-item.passed { background: rgba(52,199,89,.055) !important; border-color: rgba(52,199,89,.18) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-accept-item.failed { background: rgba(255,59,48,.06) !important; border-color: rgba(255,59,48,.18) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-accept-item.blocked { background: rgba(255,149,0,.07) !important; border-color: rgba(255,149,0,.20) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-accept-head { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
      .av-page.av-ios .av-wf-shell .av-wf-accept-head b { color: var(--ios-tertiary) !important; font-family: inherit !important; font-size: 10.5px !important; font-weight: 700 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-accept-head span { color: var(--ios-tertiary) !important; font-family: inherit !important; font-size: 10px !important; font-weight: 500 !important; padding: 1px 7px; border-radius: 99px; background: rgba(118,118,128,.09); }
      .av-page.av-ios .av-wf-shell .av-wf-accept-head em { margin-left: auto; padding: 2px 8px !important; border-radius: 99px !important; background: rgba(52,199,89,.14) !important; color: #1E8E3E !important; font-family: inherit !important; font-size: 10px !important; font-weight: 700 !important; font-style: normal; line-height: 1.45; }
      .av-page.av-ios .av-wf-shell .av-wf-accept-item.failed .av-wf-accept-head em { background: rgba(255,59,48,.12) !important; color: #C4160C !important; }
      .av-page.av-ios .av-wf-shell .av-wf-accept-item.blocked .av-wf-accept-head em, .av-page.av-ios .av-wf-shell .av-wf-accept-item.pending .av-wf-accept-head em { background: rgba(255,149,0,.14) !important; color: #A35A00 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-accept-item p { display: block !important; -webkit-line-clamp: unset !important; overflow: visible !important; margin: 5px 0 0 !important; color: var(--ios-label2) !important; font-family: inherit !important; font-size: 11.5px !important; font-weight: 400 !important; line-height: 1.65 !important; white-space: normal; }
      .av-page.av-ios .av-wf-shell .av-wf-accept-item small { display: block; margin-top: 4px !important; color: var(--ios-tertiary) !important; font-family: inherit !important; font-size: 10px !important; line-height: 1.55 !important; }
      /* checks */
      .av-page.av-ios .av-wf-shell .av-wf-check-list { display: flex; flex-direction: column; gap: 8px; padding: 2px 16px 14px !important; }
      .av-page.av-ios .av-wf-shell .av-wf-check-row { display: grid; grid-template-columns: 20px minmax(0,1fr) auto auto; gap: 8px; align-items: start; margin: 0 !important; padding: 10px 12px !important; border: .5px solid rgba(60,60,67,.12) !important; border-radius: 14px !important; background: rgba(118,118,128,.055) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-check-row > i { display: grid !important; place-items: center; width: 18px !important; height: 18px !important; margin-top: 1px; border-radius: 50% !important; background: rgba(52,199,89,.14) !important; color: #1E8E3E !important; font-family: inherit !important; font-size: 10px !important; font-weight: 700 !important; font-style: normal; }
      .av-page.av-ios .av-wf-shell .av-wf-check-row.failed > i { background: rgba(255,59,48,.12) !important; color: #C4160C !important; }
      .av-page.av-ios .av-wf-shell .av-wf-check-row.pending > i { background: rgba(255,149,0,.14) !important; color: #A35A00 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-check-main { min-width: 0; }
      .av-page.av-ios .av-wf-shell .av-wf-check-main b { display: block; color: var(--ios-label) !important; font-family: inherit !important; font-size: 11.5px !important; font-weight: 600 !important; line-height: 1.45 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-check-main small { display: block; margin-top: 2px !important; color: var(--ios-tertiary) !important; font-family: inherit !important; font-size: 10px !important; line-height: 1.55 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-check-row > em { padding: 2px 8px !important; border-radius: 99px !important; background: rgba(52,199,89,.14) !important; color: #1E8E3E !important; font-family: inherit !important; font-size: 10px !important; font-weight: 700 !important; font-style: normal !important; text-align: center !important; white-space: nowrap; line-height: 1.45; }
      .av-page.av-ios .av-wf-shell .av-wf-check-row.failed > em { background: rgba(255,59,48,.12) !important; color: #C4160C !important; }
      .av-page.av-ios .av-wf-shell .av-wf-check-row.pending > em { background: rgba(255,149,0,.14) !important; color: #A35A00 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-check-row > code { color: var(--ios-tertiary) !important; font-family: inherit !important; font-size: 10px !important; font-weight: 500; text-align: right !important; white-space: nowrap; background: transparent !important; padding-top: 2px; }
      .av-page.av-ios .av-wf-shell .av-wf-checks-card > .av-wf-kv { display: grid; grid-template-columns: 1fr auto; gap: 7px 10px; padding: 0 16px 14px !important; }
      .av-page.av-ios .av-wf-shell .av-wf-checks-card > .av-wf-kv span { color: var(--ios-tertiary) !important; font-family: inherit !important; font-size: 10.5px !important; font-weight: 500; }
      .av-page.av-ios .av-wf-shell .av-wf-checks-card > .av-wf-kv b { color: var(--ios-label2) !important; font-family: inherit !important; font-size: 10.5px !important; font-weight: 600 !important; text-align: right; }
      .av-page.av-ios .av-wf-shell .av-wf-verification-report { padding: 12px 16px 16px !important; border-top: .5px solid rgba(60,60,67,.10) !important; background: rgba(118,118,128,.035) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-report-label { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px !important; color: var(--ios-secondary) !important; font-family: inherit !important; font-size: 10.5px !important; font-weight: 600 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-report-label em { color: var(--ios-tertiary) !important; font-style: normal; font-weight: 500; }
      .av-page.av-ios .av-wf-shell .av-wf-verification-report .av-md { color: var(--ios-label2) !important; font-family: inherit !important; font-size: 11.5px !important; line-height: 1.75 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-verification-report .av-md h1, .av-page.av-ios .av-wf-shell .av-wf-verification-report .av-md h2, .av-page.av-ios .av-wf-shell .av-wf-verification-report .av-md h3, .av-page.av-ios .av-wf-shell .av-wf-verification-report .av-md h4 { color: var(--ios-label) !important; font-family: inherit !important; font-weight: 700 !important; letter-spacing: -.01em; }
      .av-page.av-ios .av-wf-shell .av-wf-verification-report .av-md code { font-family: inherit !important; background: rgba(118,118,128,.10); border-radius: 5px; padding: 1px 5px; font-size: 10.5px; }
      .av-page.av-ios .av-wf-shell .av-wf-card-empty { padding: 4px 16px 14px !important; color: var(--ios-tertiary) !important; font-family: inherit !important; font-size: 11px !important; }
      .av-page.av-ios .av-wf-shell .av-wf-state { padding: 28px 18px !important; border-radius: 22px !important; border: .5px solid rgba(255,255,255,.88) !important; background: rgba(255,255,255,.86) !important; box-shadow: var(--ios-shadow) !important; color: var(--ios-secondary) !important; text-align: center; }
      .av-page.av-ios .av-wf-shell .av-wf-state b { color: var(--ios-label) !important; font-size: 14px; font-weight: 700; }
      .av-page.av-ios .av-wf-shell .av-wf-state p { margin: 5px 0 10px; color: var(--ios-secondary) !important; font-size: 11.5px; line-height: 1.65; }
      /* right rail */
      .av-page.av-ios .av-wf-shell .av-wf-rail { display: flex !important; flex-direction: column; gap: 10px !important; }
      .av-page.av-ios .av-wf-shell .av-wf-rail-card { padding: 0 !important; border-radius: 20px !important; border: .5px solid rgba(255,255,255,.88) !important; background: rgba(255,255,255,.86) !important; box-shadow: var(--ios-shadow) !important; -webkit-backdrop-filter: blur(22px) saturate(160%); backdrop-filter: blur(22px) saturate(160%); overflow: hidden; }
      .av-page.av-ios .av-wf-shell .av-wf-rail-head { display: flex !important; align-items: center; justify-content: space-between; gap: 8px; padding: 11px 14px 7px !important; border-bottom: none !important; background: transparent !important; }
      .av-page.av-ios .av-wf-shell .av-wf-rail-head b { color: var(--ios-label) !important; font-family: inherit !important; font-size: 13px !important; font-weight: 700 !important; letter-spacing: -.01em; line-height: 1.4; }
      .av-page.av-ios .av-wf-shell .av-wf-rail-head span { display: inline-flex; align-items: center; gap: 4px; padding: 0 !important; border: none !important; background: transparent !important; color: var(--ios-tertiary) !important; font-family: inherit !important; font-size: 10px !important; font-weight: 600 !important; line-height: 1.4; white-space: nowrap; }
      .av-page.av-ios .av-wf-shell .av-wf-rail-head span.warn { color: #A35A00 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-rail-head span.ok { color: #1E8E3E !important; }
      .av-page.av-ios .av-wf-shell .av-wf-artifact-list { padding: 0 8px 8px !important; }
      .av-page.av-ios .av-wf-shell .av-wf-artifact-row { display: grid !important; grid-template-columns: 8px minmax(0,1fr) auto 12px !important; gap: 8px !important; align-items: center; width: 100%; margin: 1px 0; padding: 7px 8px !important; border: none !important; border-radius: 10px !important; background: transparent !important; text-align: left; cursor: pointer; font-family: inherit !important; }
      .av-page.av-ios .av-wf-shell .av-wf-artifact-row:hover { background: rgba(118,118,128,.07) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-artifact-row.disabled { opacity: .55; cursor: default; }
      .av-page.av-ios .av-wf-shell .av-wf-artifact-dot { width: 6px !important; height: 6px !important; border-radius: 50% !important; background: var(--ios-blue) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-artifact-row:nth-child(2) .av-wf-artifact-dot { background: var(--ios-indigo) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-artifact-row:nth-child(3) .av-wf-artifact-dot { background: var(--ios-pink) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-artifact-row:nth-child(4) .av-wf-artifact-dot { background: var(--ios-green) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-artifact-row b { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ios-label) !important; font-family: inherit !important; font-size: 11.5px !important; font-weight: 600 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-artifact-row em { max-width: 128px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 2px 7px; border-radius: 99px; background: rgba(118,118,128,.09); color: var(--ios-secondary) !important; font-family: inherit !important; font-size: 10px !important; font-weight: 600 !important; font-style: normal !important; text-align: right; }
      .av-page.av-ios .av-wf-shell .av-wf-artifact-row i { color: #AEB0B8 !important; font-family: inherit !important; font-size: 14px !important; font-style: normal !important; line-height: 1; text-align: right; }
      .av-page.av-ios .av-wf-shell .av-wf-kv { display: grid !important; grid-template-columns: 1fr auto !important; gap: 7px 10px !important; padding: 2px 14px 10px !important; }
      .av-page.av-ios .av-wf-shell .av-wf-kv span { color: var(--ios-tertiary) !important; font-family: inherit !important; font-size: 10.5px !important; font-weight: 500 !important; line-height: 1.5; }
      .av-page.av-ios .av-wf-shell .av-wf-kv b { max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ios-label2) !important; font-family: inherit !important; font-size: 10.5px !important; font-weight: 600 !important; text-align: right; line-height: 1.5; }
      .av-page.av-ios .av-wf-shell .av-wf-card-note { margin: 0 !important; padding: 0 14px 12px !important; color: var(--ios-tertiary) !important; font-family: inherit !important; font-size: 10px !important; font-weight: 500 !important; line-height: 1.55 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-scope-stats { display: grid !important; grid-template-columns: repeat(3, 1fr) !important; gap: 0 !important; margin: 0 12px 10px !important; padding: 8px 4px !important; border-radius: 14px !important; background: rgba(118,118,128,.07) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-scope-stats > div { padding: 4px 2px !important; border-right: .5px solid rgba(60,60,67,.10); background: transparent !important; text-align: center; }
      .av-page.av-ios .av-wf-shell .av-wf-scope-stats > div:last-child { border-right: none; }
      .av-page.av-ios .av-wf-shell .av-wf-scope-stats b { display: block; margin-bottom: 2px; color: var(--ios-label) !important; font-family: inherit !important; font-size: 17px !important; font-weight: 700 !important; line-height: 1.2 !important; letter-spacing: -.02em; }
      .av-page.av-ios .av-wf-shell .av-wf-scope-stats span { color: var(--ios-secondary) !important; font-family: inherit !important; font-size: 10px !important; font-weight: 500 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-capabilities { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 12px 12px !important; }
      .av-page.av-ios .av-wf-shell .av-wf-capabilities > span { display: inline-flex !important; align-items: center; justify-content: space-between; gap: 6px; margin: 0 !important; padding: 4px 8px !important; border: .5px solid rgba(60,60,67,.12) !important; border-radius: 8px !important; background: rgba(118,118,128,.06) !important; color: var(--ios-label2) !important; font-family: inherit !important; font-size: 10.5px !important; font-weight: 600 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-capabilities em { color: var(--ios-tertiary) !important; font-family: inherit !important; font-size: 10px !important; font-weight: 500 !important; font-style: normal !important; }
      .av-page.av-ios .av-wf-shell .av-wf-rail-note, .av-page.av-ios .av-wf-shell .av-wf-rail-empty { margin: 0 !important; padding: 2px 14px 12px !important; color: var(--ios-secondary) !important; font-family: inherit !important; font-size: 10.5px !important; font-weight: 500 !important; line-height: 1.6 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-rail-empty { color: var(--ios-tertiary) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-history { max-height: 300px; overflow-y: auto; padding: 2px 12px 12px !important; scrollbar-width: thin; }
      .av-page.av-ios .av-wf-shell .av-wf-history-item { margin-top: 6px !important; padding: 9px 10px !important; border: .5px solid rgba(60,60,67,.12) !important; border-radius: 12px !important; background: rgba(118,118,128,.055) !important; }
      .av-page.av-ios .av-wf-shell .av-wf-history-top { display: flex !important; align-items: baseline; gap: 6px !important; }
      .av-page.av-ios .av-wf-shell .av-wf-history-top b { color: #0A6FE0 !important; font-family: inherit !important; font-size: 10.5px !important; font-weight: 700 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-history-top span { color: var(--ios-tertiary) !important; font-family: inherit !important; font-size: 10px !important; font-weight: 500 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-history-top em { margin-left: auto !important; padding: 1px 7px; border-radius: 99px; background: rgba(52,199,89,.14) !important; color: #1E8E3E !important; font-family: inherit !important; font-size: 10px !important; font-weight: 700 !important; font-style: normal !important; }
      .av-page.av-ios .av-wf-shell .av-wf-history-item p { margin: 5px 0 0 !important; color: var(--ios-label2) !important; font-family: inherit !important; font-size: 10.5px !important; line-height: 1.6 !important; }
      .av-page.av-ios .av-wf-shell .av-wf-history-item small { display: block; margin-top: 4px !important; color: var(--ios-tertiary) !important; font-family: inherit !important; font-size: 10px !important; font-weight: 500; }
      .av-page.av-ios .av-wf-shell .av-wf-warning { margin: 0 16px 10px !important; padding: 8px 10px !important; border: .5px solid rgba(255,149,0,.20) !important; border-radius: 12px !important; background: rgba(255,149,0,.08) !important; color: #7A5200 !important; font-size: 10.5px !important; line-height: 1.6 !important; }
      @media (max-width: 1280px) {
        .av-page.av-ios .av-wf-shell .av-wf-grid { grid-template-columns: 230px minmax(0,1fr) 300px !important; }
      }
      @media (max-width: 1080px) {
        .av-page.av-ios .av-wf-shell .av-wf-grid { grid-template-columns: 220px minmax(0,1fr) !important; }
        .av-page.av-ios .av-wf-shell .av-wf-rail { grid-column: 1 / -1; display: grid !important; grid-template-columns: repeat(2, minmax(0,1fr)); align-items: start; }
      }
      @media (max-width: 900px) {
        .av-page.av-ios .av-wf-shell .av-wf-grid { grid-template-columns: 1fr !important; }
        .av-page.av-ios .av-wf-shell .av-wf-rail { grid-template-columns: 1fr !important; }
        .av-page.av-ios .av-wf-shell .av-wf-list { max-height: 320px; }
        .av-page.av-ios .av-wf-shell .av-wf-stats { grid-template-columns: repeat(2, minmax(0,1fr)) !important; }
        .av-page.av-ios .av-wf-shell .av-wf-top { align-items: flex-start; flex-direction: column; }
      }
      @media (max-width: 760px) {
        .av-page.av-ios .av-wf-shell .av-wf-stats { grid-template-columns: repeat(2, minmax(0,1fr)) !important; gap: 10px !important; }
        .av-page.av-ios .av-wf-shell .av-wf-stat b { font-size: 23px !important; }
        .av-page.av-ios .av-wf-shell .av-wf-lifecycle .av-wf-stepper { margin: 4px 6px !important; }
        .av-page.av-ios .av-wf-shell .av-wf-lifecycle .av-wf-step i { width: 30px !important; height: 30px !important; font-size: 11px !important; }
        .av-page.av-ios .av-wf-shell .av-wf-lifecycle .av-wf-stepper::before, .av-page.av-ios .av-wf-shell .av-wf-lifecycle .av-wf-stepper-fill { top: 15px !important; }
        .av-page.av-ios .av-wf-shell .av-wf-lifecycle .av-wf-step b { font-size: 10px !important; }
        .av-page.av-ios .av-wf-shell .av-wf-check-row { grid-template-columns: 20px minmax(0,1fr) auto !important; }
        .av-page.av-ios .av-wf-shell .av-wf-check-row > code { display: none; }
      }
    `;

    function ArcVistaIcon({ size = 18, active = false }) {
      return h('span', { onClick: requestHome, title: 'ArcVista', style: { display: 'grid', placeItems: 'center', width: size, height: size, cursor: 'pointer', color: active ? 'var(--dsw-alias-brand-primary,#1d4ed8)' : 'inherit' } },
        h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
          h('circle', { cx: 12, cy: 12, r: 8.5 }), h('circle', { cx: 12, cy: 12, r: 3 }), h('path', { d: 'M12 3.5v5M12 15.5v5M3.5 12h5M15.5 12h5' })));
    }

    function SlidersMark({ size = 12 }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', 'aria-hidden': true },
        h('path', { d: 'M1.5 5.5h4M8.6 5.5h5.9M1.5 10.5h7M12.4 10.5h2.1' }),
        h('circle', { cx: 6.9, cy: 5.5, r: 1.7, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 10.7, cy: 10.5, r: 1.7, fill: 'currentColor', stroke: 'none' }));
    }

    function ChromeMark({ size = 13 }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': true },
        h('circle', { cx: 12, cy: 12, r: 10, fill: '#ffffff' }),
        h('path', { d: 'M12 2a10 10 0 0 1 8.66 5H12a5 5 0 0 0-4.33 2.5L4.1 5.6A10 10 0 0 1 12 2Z', fill: '#ea4335' }),
        h('path', { d: 'M20.66 7a10 10 0 0 1-7.53 14.7l4.33-7.5A5 5 0 0 0 17.32 7h3.34Z', fill: '#fbbc05' }),
        h('path', { d: 'M13.13 21.7A10 10 0 0 1 4.1 18.4l4.33-7.5A5 5 0 0 0 12 17a5 5 0 0 0 4.33-2.5l-4.33 7.5Z', fill: '#34a853' }),
        h('circle', { cx: 12, cy: 12, r: 4, fill: '#4285f4', stroke: '#ffffff', strokeWidth: 1 }));
    }

    function statusTag(project) {
      if (project.analysisStatus === 'running') return h('span', { className: 'av-tag warn' }, tr('分析中','Analyzing'));
      if (project.analysisStatus === 'error') return h('span', { className: 'av-tag risk' }, tr('分析失败','Analysis failed'));
      if (project.status === 'risk') return h('span', { className: 'av-tag risk' }, tr('有风险','At risk'));
      if (project.status === 'warn') return h('span', { className: 'av-tag warn' }, tr('需关注','Watch'));
      if (project.latestVersion) return h('span', { className: 'av-tag ok' }, tr('已接入','Connected'));
      return h('span', { className: 'av-tag' }, tr('待同步','Not synced'));
    }

    function ConfirmDialog({ open, title, message, confirmLabel, cancelLabel, danger = false, busy = false, onConfirm, onCancel }) {
      if (!open) return null;
      return h('div', {
        className: 'av-folder-scrim',
        onMouseDown: (event) => { if (event.target === event.currentTarget && !busy) onCancel?.(); },
      }, h('section', {
        className: `av-confirm-dialog ${danger ? 'danger' : ''}`,
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': title,
      },
        h('div', { className: 'av-confirm-head' },
          h('div', { className: 'av-kicker' }, 'ARCVISTA'),
          h('h2', null, title)),
        h('p', { className: 'av-confirm-message' }, message),
        h('div', { className: 'av-confirm-foot' },
          h('button', { className: 'av-btn', type: 'button', disabled: busy, onClick: () => onCancel?.() }, cancelLabel || tr('取消', 'Cancel')),
          h('button', { className: `av-btn ${danger ? 'danger' : 'primary'}`, type: 'button', disabled: busy, onClick: () => onConfirm?.() }, busy ? tr('处理中…', 'Working…') : (confirmLabel || tr('确认', 'Confirm'))))));
    }

    function typeFromDetection(detection) {
      const type = String(detection?.type || '');
      if (type === 'frontend') return 'frontend';
      if (type === 'backend' || type === 'data') return 'backend';
      return 'mixed';
    }

    function CodeGraphCanvas({ units, edges, names }) {
      const [hovered, setHovered] = useState(null);
      const byId = useMemo(() => Object.fromEntries((units || []).map((unit) => [unit.id, unit])), [units]);
      const ids = useMemo(() => [...new Set((edges || []).flatMap((edge) => [edge.from, edge.to]).filter(Boolean))], [edges]);
      if (!ids.length) {
        return h('div', { className: 'av-codegraph-graph-empty' }, tr('当前快照没有跨单元调用或导入关系，暂时画不出关系图。', 'No cross-unit calls or imports in this snapshot, so there is no graph to draw.'));
      }
      const W = 1100;
      const H = 540;
      const sorted = [...ids].sort((a, b) => {
        const ua = byId[a] || {};
        const ub = byId[b] || {};
        return `${ua.type || ''}:${ua.name || a}`.localeCompare(`${ub.type || ''}:${ub.name || b}`);
      });
      const degree = new Map();
      for (const edge of edges) {
        degree.set(edge.from, (degree.get(edge.from) || 0) + Number(edge.weight || edge.calls || 1));
        degree.set(edge.to, (degree.get(edge.to) || 0) + Number(edge.weight || edge.calls || 1));
      }
      const rx = Math.min(390, 210 + sorted.length * 12);
      const ry = Math.min(205, 110 + sorted.length * 7);
      const nodes = sorted.map((id, index) => {
        const angle = -Math.PI / 2 + (index * Math.PI * 2) / sorted.length;
        return {
          id,
          unit: byId[id] || { id, name: names.get(id) || id, type: 'external' },
          x: W / 2 + Math.cos(angle) * rx,
          y: H / 2 + Math.sin(angle) * ry,
          degree: degree.get(id) || 0,
        };
      });
      const positions = new Map(nodes.map((node) => [node.id, node]));
      const nodeW = 128;
      const nodeH = 44;
      const trimmed = (value, limit = 18) => {
        const text = String(value || '');
        return text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
      };
      const edgeColor = (edge) => edge.kind === 'imports' ? 'var(--av-sage)' : 'var(--av-rust)';
      const edgesSvg = (edges || []).map((edge, index) => {
        const from = positions.get(edge.from);
        const to = positions.get(edge.to);
        if (!from || !to) return null;
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const length = Math.hypot(dx, dy) || 1;
        const ux = dx / length;
        const uy = dy / length;
        const trim = 64;
        const sx = from.x + ux * trim;
        const sy = from.y + uy * trim;
        const ex = to.x - ux * trim;
        const ey = to.y - uy * trim;
        const bend = (index % 2 ? -1 : 1) * Math.min(34, length / 9);
        const mx = (sx + ex) / 2 - uy * bend;
        const my = (sy + ey) / 2 + ux * bend;
        const hot = hovered && (hovered === edge.from || hovered === edge.to);
        const weight = Number(edge.weight || 0);
        return h('g', { key: `${edge.from}->${edge.to}-${edge.kind}-${index}`, className: `av-cg-edge ${hot ? 'hot' : ''}` },
          h('path', {
            d: `M ${sx} ${sy} Q ${mx} ${my} ${ex} ${ey}`,
            fill: 'none',
            stroke: edgeColor(edge),
            strokeWidth: Math.min(4, 1 + Math.log2(weight + 1)),
            strokeDasharray: edge.kind === 'imports' ? '5 4' : null,
            markerEnd: `url(#av-cg-arrow-${edge.kind === 'imports' ? 'import' : 'call'})`,
          }),
          weight >= 10 ? h('text', { x: mx, y: my - 4, className: 'av-cg-weight', textAnchor: 'middle' }, String(weight)) : null);
      });
      const nodesSvg = nodes.map((node) => {
        const kind = afKind(node.unit.type || 'external');
        const hot = hovered === node.id;
        const linked = hovered && (edges || []).some((edge) => (edge.from === hovered && edge.to === node.id) || (edge.to === hovered && edge.from === node.id));
        return h('g', {
          key: node.id,
          className: `av-cg-node ${hot ? 'hot' : ''} ${hovered && !hot && !linked ? 'dim' : ''}`,
          onMouseEnter: () => setHovered(node.id),
          onMouseLeave: () => setHovered(null),
        },
          h('title', null, `${node.unit.name || node.id} · ${kind.label} · ${node.degree}`),
          h('rect', { x: node.x - nodeW / 2, y: node.y - nodeH / 2, width: nodeW, height: nodeH, rx: 2, stroke: kind.color }),
          h('circle', { cx: node.x - nodeW / 2 + 12, cy: node.y - 3, r: 3.5, fill: kind.color }),
          h('text', { x: node.x + 5, y: node.y - 2, className: 'av-cg-node-name', textAnchor: 'middle' }, trimmed(node.unit.name || node.id)),
          h('text', { x: node.x + 5, y: node.y + 12, className: 'av-cg-node-kind', textAnchor: 'middle' }, kind.label));
      });
      const types = new Map();
      for (const node of nodes) {
        const kind = afKind(node.unit.type || 'external');
        types.set(kind.label, { label: kind.label, color: kind.color, count: (types.get(kind.label)?.count || 0) + 1 });
      }
      return h('div', { className: 'av-codegraph-graph' },
        h('div', { className: 'av-codegraph-graph-head' },
          h('b', null, tr('单元关系图','Unit graph')),
          h('span', null, `${nodes.length} ${tr('个单元','units')} · ${(edges || []).length} ${tr('条跨单元关系','cross-unit edges')}`),
          h('em', null, tr('按扫描单元聚合；不是全量符号图','Aggregated by scanned units; not the full symbol graph'))),
        h('div', { className: 'av-codegraph-legend' }, [...types.values()].map((type) => h('span', { key: type.label }, h('i', { style: { background: type.color } }), type.label, h('em', null, String(type.count))))),
        h('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': tr('代码图谱单元关系图','Code graph unit relationships') },
          h('defs', null,
            h('marker', { id: 'av-cg-arrow-call', viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse' }, h('path', { d: 'M 0 0 L 8 4 L 0 8 Z', fill: 'var(--av-rust)' })),
            h('marker', { id: 'av-cg-arrow-import', viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse' }, h('path', { d: 'M 0 0 L 8 4 L 0 8 Z', fill: 'var(--av-sage)' }))),
          edgesSvg,
          nodesSvg));
    }

    const GRAPH_PALETTE = ['#4e79a7', '#f28e2b', '#e15759', '#76b7b2', '#59a14f', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#bab0ac'];

    function GraphifyGraphView({ graph, onRebuild = null, rebuilding = false }) {
      const [query, setQuery] = useState('');
      const [community, setCommunity] = useState('all');
      const [selected, setSelected] = useState(null);
      const [hovered, setHovered] = useState(null);
      const [zoom, setZoom] = useState(1);
      const [pan, setPan] = useState({ x: 0, y: 0 });
      const [wheelZoom, setWheelZoom] = useState(false);
      const dragRef = useRef(null);
      const W = 1200;
      const H = 720;
      const model = useMemo(() => {
        const nodes = (graph.nodes || []).map((node) => {
          const attributes = node.attributes || {};
          const communityValue = attributes.community ?? attributes.communityLabel ?? 0;
          return {
            id: node.key,
            label: attributes.label || node.key,
            file: attributes.sourceFile || '',
            loc: attributes.sourceLocation || '',
            community: String(communityValue),
            communityLabel: attributes.communityLabel || String(communityValue),
          };
        });
        const ids = new Set(nodes.map((node) => node.id));
        const edges = (graph.edges || []).filter((edge) => ids.has(edge.source) && ids.has(edge.target)).map((edge) => ({
          id: edge.key || `${edge.source}->${edge.target}`,
          source: edge.source,
          target: edge.target,
          relation: edge.attributes?.relation || 'related',
        }));
        const degree = new Map();
        for (const edge of edges) {
          degree.set(edge.source, (degree.get(edge.source) || 0) + 1);
          degree.set(edge.target, (degree.get(edge.target) || 0) + 1);
        }
        const groups = new Map();
        for (const node of nodes) {
          const group = groups.get(node.community) || { key: node.community, label: node.communityLabel, nodes: [] };
          group.nodes.push(node);
          groups.set(node.community, group);
        }
        const orderedGroups = [...groups.values()].sort((a, b) => b.nodes.length - a.nodes.length);
        const cols = Math.max(1, Math.ceil(Math.sqrt(orderedGroups.length)));
        const rows = Math.max(1, Math.ceil(orderedGroups.length / cols));
        const cellW = W / cols;
        const cellH = H / rows;
        const positions = new Map();
        orderedGroups.forEach((group, groupIndex) => {
          const angle = groupIndex * 2.399963229728653;
          const ring = Math.sqrt((groupIndex + 0.5) / Math.max(1, orderedGroups.length));
          const centerRadius = Math.min(W, H) * 0.42;
          const cx = W / 2 + Math.cos(angle) * centerRadius * ring * 1.35;
          const cy = H / 2 + Math.sin(angle) * centerRadius * ring * 0.9;
          const groupRadius = Math.min(78, 8 + Math.sqrt(group.nodes.length) * 10);
          group.nodes.forEach((node, index) => {
            const theta = index * 2.399963229728653;
            const radius = Math.min(groupRadius, 4 + Math.sqrt(index) * 7);
            positions.set(node.id, { x: cx + Math.cos(theta) * radius, y: cy + Math.sin(theta) * radius });
          });
        });
        const points = [...positions.values()];
        const minX = Math.min(...points.map((point) => point.x));
        const maxX = Math.max(...points.map((point) => point.x));
        const minY = Math.min(...points.map((point) => point.y));
        const maxY = Math.max(...points.map((point) => point.y));
        const scaleX = (W - 100) / Math.max(1, maxX - minX);
        const scaleY = (H - 100) / Math.max(1, maxY - minY);
        const scale = Math.min(scaleX, scaleY, 2.4);
        const offsetX = (W - (maxX - minX) * scale) / 2;
        const offsetY = (H - (maxY - minY) * scale) / 2;
        for (const [id, point] of positions) {
          positions.set(id, { x: (point.x - minX) * scale + offsetX, y: (point.y - minY) * scale + offsetY });
        }
        const colors = new Map();
        orderedGroups.forEach((group, index) => colors.set(group.key, GRAPH_PALETTE[index % GRAPH_PALETTE.length]));
        return { nodes, edges, degree, positions, groups: orderedGroups, colors, nodeById: new Map(nodes.map((node) => [node.id, node])) };
      }, [graph]);
      const queryText = query.trim().toLowerCase();
      const matches = useMemo(() => queryText ? model.nodes.filter((node) => `${node.label} ${node.file}`.toLowerCase().includes(queryText)) : [], [model.nodes, queryText]);
      const matchIds = useMemo(() => new Set(matches.map((node) => node.id)), [matches]);
      const visibleNode = (node) => (community === 'all' || node.community === community) && (!queryText || matchIds.has(node.id));
      const visibleEdge = (edge) => {
        const from = model.nodeById.get(edge.source);
        const to = model.nodeById.get(edge.target);
        return Boolean(from && to && visibleNode(from) && visibleNode(to));
      };
      const selectedNode = selected ? model.nodeById.get(selected) : null;
      const related = selected ? model.edges.filter((edge) => edge.source === selected || edge.target === selected).slice(0, 12) : [];
      const lineColor = (relation) => relation === 'calls' ? 'var(--av-rust)' : relation === 'imports' ? 'var(--av-sage)' : 'var(--av-line-3)';
      const handleWheel = (event) => {
        if (!wheelZoom) return;
        event.preventDefault();
        const rect = event.currentTarget.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const nextZoom = Math.max(0.55, Math.min(3.2, zoom * (event.deltaY < 0 ? 1.12 : 0.89)));
        if (nextZoom === zoom) return;
        const cursorX = ((event.clientX - rect.left) / rect.width) * W;
        const cursorY = ((event.clientY - rect.top) / rect.height) * H;
        const graphX = (cursorX - pan.x) / zoom;
        const graphY = (cursorY - pan.y) / zoom;
        setPan({ x: cursorX - graphX * nextZoom, y: cursorY - graphY * nextZoom });
        setZoom(nextZoom);
      };
      const dragStart = (event) => {
        if (event.target.closest?.('[data-gnode]') || event.target.closest?.('button')) return;
        dragRef.current = { x: event.clientX, y: event.clientY, pan };
        event.currentTarget.setPointerCapture?.(event.pointerId);
      };
      const dragMove = (event) => {
        if (!dragRef.current) return;
        setPan({ x: dragRef.current.pan.x + event.clientX - dragRef.current.x, y: dragRef.current.pan.y + event.clientY - dragRef.current.y });
      };
      const dragEnd = () => { dragRef.current = null; };
      const focusNode = (id) => {
        const point = model.positions.get(id);
        if (!point) return;
        const nextZoom = 1.25;
        setSelected(id);
        setZoom(nextZoom);
        setPan({ x: W / 2 - point.x * nextZoom, y: H / 2 - point.y * nextZoom });
      };
      if (!model.nodes.length) return h('div', { className: 'av-graphify-empty' }, tr('Graphify 图谱为空。','The Graphify graph is empty.'));
      return h('div', { className: 'av-graphify-view' },
        h('div', { className: 'av-graphify-head' },
          h('div', { className: 'av-graphify-title' },
            h('b', null, tr('Graphify 关系图','Graphify graph')),
            h('span', null, `${model.nodes.length.toLocaleString()} ${tr('节点','nodes')} · ${model.edges.length.toLocaleString()} ${tr('关系','edges')}${graph.truncated ? ` · ${tr('已按度数截取','degree-sampled')} ${graph.total?.nodes?.toLocaleString() || '?'}` : ''}`),
            h('em', { className: 'av-graphify-hint' }, wheelZoom ? tr('滚轮缩放已开启 · 拖拽平移','Scroll zoom on · drag to pan') : tr('滚轮缩放已锁定 · 拖拽平移','Scroll zoom locked · drag to pan'))),
          h('div', { className: 'av-graphify-controls' },
            h('label', { className: 'av-graphify-search' }, '⌕', h('input', { value: query, onChange: (event) => setQuery(event.target.value), placeholder: tr('搜索节点、文件','Search nodes or files'), 'aria-label': tr('搜索图谱节点','Search graph nodes') })),
            h('select', { className: 'av-select', value: community, onChange: (event) => setCommunity(event.target.value), 'aria-label': tr('按社区过滤','Filter by community') },
              h('option', { value: 'all' }, tr('全部社区','All communities')),
              model.groups.map((group) => h('option', { key: group.key, value: group.key }, `${group.label} (${group.nodes.length})`))),
            h('button', { type: 'button', className: `av-graphify-lock ${wheelZoom ? 'on' : ''}`, onClick: () => setWheelZoom((value) => !value), title: wheelZoom ? tr('关闭滚轮缩放','Disable scroll zoom') : tr('开启滚轮缩放','Enable scroll zoom'), 'aria-pressed': wheelZoom, 'aria-label': wheelZoom ? tr('关闭滚轮缩放','Disable scroll zoom') : tr('开启滚轮缩放','Enable scroll zoom') },
              h('svg', { width: 12, height: 12, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, 'aria-hidden': true },
                h('rect', { x: 3.5, y: 7, width: 9, height: 6, rx: 1 }),
                wheelZoom ? h('path', { d: 'M5.5 7V4.5a2.5 2.5 0 0 1 5 0V7' }) : h('path', { d: 'M5.5 7V5a2.5 2.5 0 0 1 5 0v2' }))),
            h('div', { className: 'av-graphify-zoom' },
              h('button', { type: 'button', onClick: () => setZoom((value) => Math.max(0.55, value * 0.85)), title: tr('缩小','Zoom out') }, '−'),
              h('button', { type: 'button', className: 'av-graphify-level', onClick: () => { setZoom(1); setPan({ x: 0, y: 0 }); }, title: tr('重置视图','Reset view') }, `${Math.round(zoom * 100)}%`),
              h('button', { type: 'button', onClick: () => setZoom((value) => Math.min(2.4, value * 1.15)), title: tr('放大','Zoom in') }, '+')),
            onRebuild ? h('button', { type: 'button', className: 'av-graphify-rebuild', disabled: rebuilding, onClick: onRebuild, title: tr('重新构建代码图谱','Rebuild code graph') }, h('span', null, '↻'), h('em', null, rebuilding ? tr('构建中…','Building…') : tr('重新构建','Rebuild'))) : null)),
        queryText ? h('div', { className: 'av-graphify-results' },
          h('span', null, `${matches.length} ${tr('个匹配','matches')}`),
          matches.slice(0, 8).map((node) => h('button', { key: node.id, type: 'button', onClick: () => focusNode(node.id) }, h('b', null, node.label), h('em', null, node.file)))) : null,
        h('div', { className: 'av-graphify-canvas' },
          h('svg', {
            viewBox: `0 0 ${W} ${H}`,
            role: 'img',
            'aria-label': tr('Graphify 代码关系图','Graphify code relationship graph'),
            onWheel: handleWheel,
            onPointerDown: dragStart,
            onPointerMove: dragMove,
            onPointerUp: dragEnd,
            onPointerCancel: dragEnd,
            onMouseLeave: () => { dragEnd(); setHovered(null); },
          },
            h('g', { transform: `translate(${pan.x} ${pan.y}) scale(${zoom})` },
              model.edges.map((edge) => {
                const from = model.positions.get(edge.source);
                const to = model.positions.get(edge.target);
                if (!from || !to) return null;
                const active = visibleEdge(edge);
                const hot = selected && (edge.source === selected || edge.target === selected);
                return h('line', {
                  key: edge.id,
                  x1: from.x, y1: from.y, x2: to.x, y2: to.y,
                  className: `av-graphify-edge ${active ? '' : 'dim'} ${hot ? 'hot' : ''}`,
                  stroke: lineColor(edge.relation),
                });
              }),
              model.nodes.map((node) => {
                const position = model.positions.get(node.id);
                const active = visibleNode(node);
                const hot = selected === node.id || hovered === node.id;
                const color = model.colors.get(node.community) || '#8a8574';
                return h('g', {
                  key: node.id,
                  className: `av-graphify-node ${active ? '' : 'dim'} ${hot ? 'hot' : ''}`,
                  'data-gnode': node.id,
                  onMouseEnter: () => setHovered(node.id),
                  onClick: () => setSelected(node.id),
                },
                  h('title', null, `${node.label}${node.file ? `\n${node.file}${node.loc ? `:${node.loc}` : ''}` : ''}\n${node.communityLabel}`),
                  h('circle', { cx: position.x, cy: position.y, r: hot ? 7 : 4.3, fill: color, stroke: 'var(--av-panel)', strokeWidth: 1 }),
                  hot ? h('text', { x: position.x + 8, y: position.y + 3, className: 'av-graphify-label' }, node.label) : null);
              }))),
          selectedNode ? h('aside', { className: 'av-graphify-selected' },
            h('button', { type: 'button', className: 'av-af-close', onClick: () => setSelected(null), title: tr('关闭','Close') }, '×'),
            h('span', { className: 'av-kicker' }, selectedNode.communityLabel),
            h('b', null, selectedNode.label),
            selectedNode.file ? h('code', null, `${selectedNode.file}${selectedNode.loc ? `:${selectedNode.loc}` : ''}`) : null,
            h('p', null, `${model.degree.get(selectedNode.id) || 0} ${tr('条关系','relationships')}`),
            related.length ? h('div', { className: 'av-graphify-related' }, related.map((edge) => {
              const other = model.nodeById.get(edge.source === selectedNode.id ? edge.target : edge.source);
              return other ? h('button', { key: edge.id, type: 'button', onClick: () => setSelected(other.id) }, other.label, h('em', null, edge.relation)) : null;
            })) : null) : null),
        graph.truncated ? h('p', { className: 'av-graphify-truncated' }, tr(`图为按度数截取的 ${model.nodes.length} 个节点（全量 ${graph.total?.nodes} 个），搜索仅覆盖截取范围。`, `Showing a degree-sampled ${model.nodes.length} nodes of ${graph.total?.nodes}; search covers the sample.`)) : null);
    }

    // Guide diagrams live next to the markdown and are served by the workflow
    // asset route. Only the guide-relative `assets/...` prefix is rewritten;
    // absolute paths and http(s) URLs stay untouched so an external image never
    // turns into a broken local one.
    function resolveMarkdownAsset(url, assetsBase) {
      const raw = String(url || '').trim();
      if (!raw) return '';
      if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(raw)) return raw;
      if (!raw.startsWith('assets/') || !assetsBase) return raw;
      return `${String(assetsBase).replace(/\/+$/, '')}/${raw.slice('assets/'.length)}`;
    }

    // Headings get stable, readable ids so the guide's table of contents can
    // link to them. The prefix keeps guide anchors from colliding with page ids.
    function mdSlug(text) {
      const slug = String(text || '')
        .toLowerCase()
        .replace(/[`*_~]/g, '')
        .replace(/[^\p{L}\p{N}\s-]/gu, '')
        .trim()
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-+|-+$/g, '');
      return slug || 'section';
    }

    function mdInline(text, keyPrefix, assetsBase = '', onImage = null) {
      return String(text || '').split(/(\*\*[^*]+\*\*|`[^`]+`|!\[[^\]]*\]\([^)\s]+\)|\[[^\]]+\]\(#[^)\s]+\))/g).filter(Boolean).map((part, index) => {
        const image = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(part);
        if (image) {
          const src = resolveMarkdownAsset(image[2], assetsBase);
          const alt = image[1] || '';
          if (onImage) {
            return h('img', {
              key: `${keyPrefix}-${index}`,
              className: 'av-md-zoomable',
              src,
              alt,
              loading: 'lazy',
              role: 'button',
              tabIndex: 0,
              title: tr('点击放大', 'Click to enlarge'),
              onClick: () => onImage(src, alt),
              onKeyDown: (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onImage(src, alt);
                }
              },
            });
          }
          return h('img', {
            key: `${keyPrefix}-${index}`,
            src,
            alt,
            loading: 'lazy',
          });
        }
        const anchor = /^\[([^\]]+)\]\((#[^)\s]+)\)$/.exec(part);
        if (anchor) {
          return h('a', { key: `${keyPrefix}-${index}`, href: anchor[2] }, anchor[1]);
        }
        if (part.startsWith('**') && part.endsWith('**')) return h('strong', { key: `${keyPrefix}-${index}` }, part.slice(2, -2));
        if (part.startsWith('`') && part.endsWith('`')) return h('code', { key: `${keyPrefix}-${index}` }, part.slice(1, -1));
        return part;
      });
    }

    function mdTableCells(line) {
      const trimmed = String(line || '').trim();
      if (!trimmed.startsWith('|')) return null;
      return trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
    }

    function mdTableSeparator(cells) {
      return Array.isArray(cells) && cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
    }

    function MarkdownLite({ text, assetsBase = '', onImage = null }) {
      const lines = String(text || '').split(/\r?\n/);
      const blocks = [];
      let list = null;
      let code = null;
      const flushList = () => {
        if (!list) return;
        blocks.push(list.type === 'ol'
          ? h('ol', { key: `list-${blocks.length}` }, list.items)
          : h('ul', { key: `list-${blocks.length}` }, list.items));
        list = null;
      };
      for (let index = 0; index < lines.length; index += 1) {
        const raw = lines[index];
        const line = raw.trim();
        if (/^```/.test(line)) {
          if (code) { blocks.push(h('pre', { key: `code-${index}` }, code.join('\n'))); code = null; }
          else { flushList(); code = []; }
          continue;
        }
        if (code) { code.push(raw); continue; }
        if (!line) { flushList(); continue; }
        const heading = line.match(/^(#{1,4})\s+(.*)$/);
        if (heading) {
          flushList();
          const level = heading[1].length;
          blocks.push(h(`h${Math.min(4, level + 1)}`, { key: `h-${index}`, id: `av-md-${mdSlug(heading[2])}` }, mdInline(heading[2], `h-${index}`, assetsBase, onImage)));
          continue;
        }
        const headerCells = mdTableCells(line);
        if (headerCells) {
          const separator = index + 1 < lines.length ? mdTableCells(lines[index + 1]) : null;
          if (mdTableSeparator(separator) && separator.length === headerCells.length) {
            flushList();
            const rows = [];
            let cursor = index + 2;
            while (cursor < lines.length) {
              const cells = mdTableCells(lines[cursor]);
              if (!cells) break;
              rows.push(cells);
              cursor += 1;
            }
            const head = h('thead', null, h('tr', null, headerCells.map((cell, cellIndex) => (
              h('th', { key: `th-${cellIndex}` }, mdInline(cell, `th-${index}-${cellIndex}`, assetsBase, onImage))
            ))));
            const body = h('tbody', null, rows.map((cells, rowIndex) => (
              h('tr', { key: `tr-${rowIndex}` }, headerCells.map((_, cellIndex) => (
                h('td', { key: `td-${cellIndex}` }, mdInline(cells[cellIndex] ?? '', `td-${index}-${rowIndex}-${cellIndex}`, assetsBase, onImage))
              )))
            )));
            blocks.push(h('div', { className: 'av-md-table-wrap', key: `table-${index}` }, h('table', null, head, body)));
            index = cursor - 1;
            continue;
          }
        }
        const bullet = line.match(/^[-*]\s+(.*)$/);
        const numbered = line.match(/^\d+\.\s+(.*)$/);
        if (bullet || numbered) {
          const type = numbered ? 'ol' : 'ul';
          if (!list || list.type !== type) { flushList(); list = { type, items: [] }; }
          list.items.push(h('li', { key: `li-${index}` }, mdInline((bullet || numbered)[1], `li-${index}`, assetsBase, onImage)));
          continue;
        }
        flushList();
        blocks.push(h('p', { key: `p-${index}` }, mdInline(line, `p-${index}`, assetsBase, onImage)));
      }
      flushList();
      if (code) blocks.push(h('pre', { key: 'code-final' }, code.join('\n')));
      return h('div', { className: 'av-md' }, blocks);
    }

    function Table({ columns, rows, empty = '暂无数据' }) {
      const grid = columns.map((column) => column.width || '1fr').join(' ');
      return h('div', { className: 'av-table' },
        h('div', { className: 'av-tr head', style: { gridTemplateColumns: grid } }, columns.map((column) => h('span', { key: column.key }, column.label))),
        rows.length ? rows.map((row, index) => h('div', { className: 'av-tr', key: row.id || row.key || index, style: { gridTemplateColumns: grid } }, columns.map((column) => h('span', { key: column.key }, column.render ? column.render(row) : row[column.key] ?? '—')))) : h('div', { className: 'av-empty' }, empty));
    }

    function relativeTime(value) {
      if (!value) return '';
      const diff = Date.now() - new Date(value).getTime();
      if (!Number.isFinite(diff) || diff < 0) return tr('刚刚','just now');
      const minutes = Math.floor(diff / 60000);
      if (minutes < 1) return tr('刚刚','just now');
      if (minutes < 60) return tr(`${minutes} 分钟前`, `${minutes}m ago`);
      const hours = Math.floor(minutes / 60);
      if (hours < 24) return tr(`${hours} 小时前`, `${hours}h ago`);
      const days = Math.floor(hours / 24);
      return tr(`${days} 天前`, `${days}d ago`);
    }

    function SnapshotSelect({ snapshots, value, onChange }) {
      const [open, setOpen] = useState(false);
      const boxRef = useRef(null);
      const menuRef = useRef(null);
      useEffect(() => {
        if (!open) return undefined;
        const close = (event) => { if (!boxRef.current?.contains(event.target)) setOpen(false); };
        const onKey = (event) => { if (event.key === 'Escape') setOpen(false); };
        document.addEventListener('mousedown', close);
        document.addEventListener('keydown', onKey);
        window.setTimeout(() => menuRef.current?.querySelector('.on')?.focus(), 0);
        return () => {
          document.removeEventListener('mousedown', close);
          document.removeEventListener('keydown', onKey);
        };
      }, [open]);
      const current = snapshots.find((item) => item.version === value) || snapshots[0];
      const date = (item) => item?.createdAt ? new Date(item.createdAt).toLocaleDateString('zh-CN') : '—';
      const time = (item) => item?.createdAt ? new Date(item.createdAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '';
      return h('div', { className: 'av-version-select', ref: boxRef },
        h('button', {
          className: 'av-version-trigger',
          type: 'button',
          disabled: !snapshots.length,
          'aria-haspopup': 'listbox',
          'aria-expanded': open,
          onClick: () => setOpen((state) => !state),
          onKeyDown: (event) => { if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true); } },
        }, h('span', null, current ? `${current.version} · ${date(current)}` : '—'), h('i', { className: open ? 'open' : '' }, '⌄')),
        open && h('div', { className: 'av-version-menu', role: 'listbox', ref: menuRef },
          snapshots.map((item) => h('button', {
            key: item.version,
            type: 'button',
            role: 'option',
            'aria-selected': item.version === value,
            className: `av-version-option ${item.version === value ? 'on' : ''}`,
            onClick: () => { onChange(item.version); setOpen(false); },
          },
            h('span', { className: 'av-version-check' }, item.version === value ? '✓' : ''),
            h('b', null, item.version),
            h('em', null, date(item)),
            h('small', null, time(item))))));
    }

    function TopBar({ projectName, subpage, query, onQuery, onAdd, onSettings, onPlugins, onRefresh, onOpenBrowser, syncAt, theme, syncEnabled, health, modelCheck, onCheckModel }) {
      const inputRef = useRef(null);
      useEffect(() => {
        const onKey = (event) => {
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
            event.preventDefault();
            inputRef.current?.focus();
          }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
      }, []);
      return h('header', { className: 'av-topbar' },
        h('div', { className: 'av-brand' },
          h('span', { className: 'av-brand-mark' }, h(ArcVistaIcon, { size: 24 })),
          h('div', null, h('b', null, 'ArcVista.'), h('small', null, '观界 · 系统观测台'))),
        h('div', { className: 'av-breadcrumb' }, h('button', { type: 'button', onClick: requestHome, title: tr('返回所有项目', 'Back to all projects') },
            h('span', { className: 'av-home-ico', 'aria-hidden': 'true' },
              h('svg', { width: 12, height: 12, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' },
                h('path', { d: 'M3 10.5 12 3l9 7.5' }), h('path', { d: 'M5.5 9.5V20h13V9.5' }))),
            h('span', null, tr('所有项目', 'All projects'))), h('i', null, '/'), h('strong', null, projectName || 'LOCAL'), subpage ? h(React.Fragment, null, h('i', null, '/'), h('strong', { className: 'av-breadcrumb-subpage' }, subpage)) : null),
        h('div', { className: 'av-top-actions' },
          h('label', { className: 'av-search' }, h('span', null, '⌕'), h('input', { ref: inputRef, value: query, onChange: (event) => onQuery(event.target.value), placeholder: tr('搜索项目、规范、需求', 'Search projects, conventions, requirements'), 'aria-label': '搜索项目' }), h('kbd', null, '⌘ K')),
          h('span', { className: `av-sync-pill ${syncEnabled ? (health?.status === 'offline' ? 'down' : health?.status === 'checking' ? 'checking' : '') : 'off'}` }, h('i', null), !syncEnabled ? tr('关闭','Off') : health?.status === 'offline' ? tr('离线','Offline') : health?.status === 'checking' ? tr('检测中…','Checking…') : syncAt ? `${tr('已同步','Synced')} · ${relativeTime(syncAt)}` : tr('在线','Online')),
          onCheckModel ? h('button', { className: `av-model-pill ${modelCheck?.status || 'idle'}`, type: 'button', onClick: onCheckModel, disabled: modelCheck?.status === 'checking', title: modelCheck?.message || tr('检查当前 DSH 模型是否可用','Check the current DSH model') }, h('i'), modelCheck?.status === 'checking' ? tr('检测中…','Checking…') : modelCheck?.status === 'ok' ? tr('模型可用','Model ready') : modelCheck?.status === 'error' ? tr('模型异常','Model error') : tr('模型检测','Check model')) : null,
          h('button', { className: 'av-btn primary av-add-btn', type: 'button', onClick: onAdd }, `+ ${tr('添加项目','Add project')}`),
          h('div', { className: 'av-action-group' },
            h('button', { className: 'av-tool-btn icon-only av-open-browser', type: 'button', onClick: onOpenBrowser, title: tr('在浏览器打开 ArcVista','Open ArcVista in browser'), 'aria-label': tr('在浏览器打开 ArcVista','Open ArcVista in browser') }, h(ChromeMark, { size: 14 })),
            h('button', { className: 'av-tool-btn icon-only', type: 'button', onClick: onRefresh, title: tr('刷新本页','Refresh page') }, '↻'),
            h('button', { className: 'av-tool-btn', type: 'button', onClick: onPlugins }, tr('插件','Plugins')),
            h('button', { className: 'av-tool-btn icon-only', type: 'button', onClick: onSettings, title: tr('插件设置','Plugin settings') }, '⚙')),
          h('span', { className: 'av-avatar', title: theme === 'day' ? '日间主题' : '夜航主题' }, 'ME')));
    }

    const AF_KIND = {
      frontend: { label: '前端', color: '#6c868b' },
      backend: { label: '后端', color: '#5f7955' },
      cloud: { label: '云服务', color: '#a98a4d' },
      database: { label: '数据', color: '#8a6f5a' },
      security: { label: '安全', color: '#b5563f' },
      messagebus: { label: '消息', color: '#c47f3f' },
      external: { label: '外部', color: '#8a8574' },
    };
    const AF_DOT = { cyan: '#6c868b', emerald: '#5f7955', amber: '#a98a4d', violet: '#8a6f5a', rose: '#b5563f', slate: '#8a8574' };
    const afKind = (kind) => AF_KIND[kind] || { label: String(kind || '外部'), color: '#8a8574' };
    const afClamp = (value, min, max) => Math.min(max, Math.max(min, value));

    const AF_SVG = 'http://www.w3.org/2000/svg';
    const afSafeNodeKey = (value) => String(value || 'node').replace(/[^a-zA-Z0-9_-]/g, '-').replace(/^-+/, '') || 'node';

    function afDrillBadge(state, labels) {
      const status = state.status === 'ready' ? 'ready' : (state.status === 'running' || state.status === 'queued') ? 'running' : 'failed';
      const progress = Number.isFinite(Number(state.progress)) ? Math.max(0, Math.min(100, Number(state.progress))) : 0;
      const group = document.createElementNS(AF_SVG, 'g');
      group.setAttribute('class', `av-drill-badge ${status}`);
      group.setAttribute('data-drill-badge', status);
      const title = document.createElementNS(AF_SVG, 'title');
      title.textContent = status === 'ready'
        ? labels.ready
        : status === 'running' ? `${labels.running} · ${progress}%` : `${state.status === 'interrupted' ? labels.interrupted : labels.failed}${state.error ? ` · ${state.error}` : ''}`;
      group.appendChild(title);
      const circle = document.createElementNS(AF_SVG, 'circle');
      circle.setAttribute('r', '9');
      circle.setAttribute('class', 'bdg-bg');
      group.appendChild(circle);
      if (status === 'running') {
        const track = document.createElementNS(AF_SVG, 'circle');
        track.setAttribute('r', '6.9');
        track.setAttribute('class', 'bdg-track');
        group.appendChild(track);
        const spin = document.createElementNS(AF_SVG, 'g');
        spin.setAttribute('class', 'bdg-spin');
        const arc = document.createElementNS(AF_SVG, 'circle');
        arc.setAttribute('r', '6.9');
        arc.setAttribute('class', 'bdg-arc');
        const circumference = 2 * Math.PI * 6.9;
        arc.setAttribute('stroke-dasharray', `${circumference.toFixed(2)} ${circumference.toFixed(2)}`);
        arc.setAttribute('stroke-dashoffset', `${(circumference * (1 - progress / 100)).toFixed(2)}`);
        arc.setAttribute('transform', 'rotate(-90)');
        spin.appendChild(arc);
        group.appendChild(spin);
        const glyph = document.createElementNS(AF_SVG, 'path');
        glyph.setAttribute('d', 'M0 -3 L0 1.9 M-2.4 -0.4 L0 2 L2.4 -0.4');
        glyph.setAttribute('class', 'bdg-glyph');
        group.appendChild(glyph);
      } else if (status === 'ready') {
        const glyph = document.createElementNS(AF_SVG, 'path');
        glyph.setAttribute('d', 'M0 -3.2 L0 2.1 M-2.5 -0.4 L0 2.2 L2.5 -0.4');
        glyph.setAttribute('class', 'bdg-glyph');
        group.appendChild(glyph);
      } else {
        const mark = document.createElementNS(AF_SVG, 'path');
        mark.setAttribute('d', 'M0 -3.9 L0 1 M0 3.5 L0 3.6');
        mark.setAttribute('class', 'bdg-glyph bdg-bang');
        group.appendChild(mark);
      }
      return group;
    }

    function afPath(connections, from, to) {
      if (!from || !to || from === to) return null;
      const outgoing = new Map();
      for (const connection of connections) {
        if (!outgoing.has(connection.from)) outgoing.set(connection.from, []);
        outgoing.get(connection.from).push(connection);
      }
      const queue = [[from, []]];
      const seen = new Set([from]);
      while (queue.length) {
        const [id, edges] = queue.shift();
        for (const edge of outgoing.get(id) || []) {
          if (seen.has(edge.to)) continue;
          const next = [...edges, edge];
          if (edge.to === to) return { nodes: [from, ...next.map((item) => item.to)], edges: next };
          seen.add(edge.to);
          queue.push([edge.to, next]);
        }
      }
      return null;
    }

    function afDuration(value) {
      const total = Math.max(0, Number(value) || 0);
      const seconds = Math.floor(total / 1000);
      const minutes = Math.floor(seconds / 60);
      const hours = Math.floor(minutes / 60);
      if (hours) return `${hours}:${String(minutes % 60).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
      return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    }

    function archifyRepairAdvice(error, status = 'failed') {
      const text = String(error || '');
      const advice = [];
      if (status === 'interrupted') {
        advice.push(tr('任务因插件宿主重启中断，直接点「重新生成」即可。', 'The job was interrupted by a host restart; click Regenerate.'));
        advice.push(tr('如果反复中断，重启 DSH 后再试。', 'If it keeps interrupting, restart DSH and retry.'));
        return advice;
      }
      const fix = text.match(/Suggested fix:\s*([^\n]+)/i)?.[1]?.trim();
      if (fix) advice.push(`${tr('Archify 的几何定位：', 'Archify geometry fix: ')}${fix}${tr('。重新生成时让模型按此调整标签位置。', ' Ask the model to apply it on regeneration.')}`);
      if (/schema validation|additional properties|allowed values|must be equal|must NOT have|\/meta|\/cards|\/components/i.test(text)) {
        advice.push(tr('这是候选 JSON 的 schema 字段问题，不是画布布局问题；插件的清理层应已处理常见字段。若仍出现，请重启 DSH 后重新生成，并把错误发回。', 'This is a candidate JSON schema issue, not a canvas layout issue. The sanitizer should handle common fields; restart DSH and regenerate, and report the error if it persists.'));
      } else if (/overlap|label|layout|布局|重叠|越界/i.test(text)) {
        advice.push(tr('这是布局 / 标签冲突：换一个模型重新生成，或在自定义提示词中要求合并基础设施节点、减少非主干连接并避免标签重叠。', 'This is a layout / label collision: regenerate with another model, or ask the custom prompt to merge infrastructure nodes, reduce non-trunk edges and avoid label overlaps.'));
        advice.push(tr('手动生成时可以把这条错误贴进「自定义提示词」，让模型优先修复该几何冲突。', 'Paste this error into the custom prompt so the model prioritizes that geometry conflict.'));
      }
      if (/timeout|aborted|超时|timed out/i.test(text)) {
        advice.push(tr('模型调用超时：到「设置 → 分析与模型」把「架构任务超时」调大，或换更快的模型。', 'Model call timed out: raise the architecture timeout in Settings → Analysis & model, or use a faster model.'));
      } else if (/max.?tokens|token|截断|truncated/i.test(text)) {
        advice.push(tr('模型输出可能被截断：到设置里把「架构输出上限」调大后重试。', 'The model output may be truncated: raise the architecture output limit in Settings and retry.'));
      }
      if (/模型修复失败|没有返回 candidate|LLM|模型|model/i.test(text)) {
        advice.push(tr('换一个 DSH 模型再试；如果刚更新过插件，重启 DSH 以加载新的插件宿主。', 'Try another DSH model; restart DSH after an update so the new plugin host loads.'));
      } else {
        advice.push(tr('换一个模型或调整提示词后重试；连续失败时重启 DSH 再生成。', 'Retry with another model or prompt; restart DSH if it keeps failing.'));
      }
      return advice.slice(0, 4);
    }

    function afMoment(value) {
      if (!value) return '—';
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return '—';
      return date.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    }

    function afMethodInfo(artifact) {
      const source = String(artifact?.source || '');
      if (source === 'scan-fallback') {
        return {
          key: 'scan',
          label: tr('扫描图', 'Scan diagram'),
          title: tr('确定性扫描图', 'Deterministic scan diagram'),
          summary: tr('本次模型工具循环未完成，插件用扫描事实构建确定性 candidate，再经官方 Archify CLI 以 deliver / standard 渲染。图上的结构、标签与关系来自扫描器，不是模型作者结果。', 'The model tool loop did not finish this time. The plugin built a deterministic candidate from scan facts and rendered it with the official Archify CLI (deliver / standard). Structure, labels and relationships come from the scanner, not from model authoring.'),
        };
      }
      if (source === 'archify+model') {
        return {
          key: 'model',
          label: tr('模型作者 + Archify 校验', 'Model author + Archify'),
          title: tr('模型作者 + Archify 校验', 'Model author + Archify'),
          summary: tr('模型按 Archify skill 编写 candidate，插件执行官方 CLI，把 validate/deliver/finalize 的诊断作为 tool result 回填，模型据此迭代，直到 Archify 校验通过。', 'The model wrote the candidate following the Archify skill. The plugin ran the official CLI and fed validate/deliver/finalize diagnostics back as tool results, so the model could iterate until Archify accepted the artifact.'),
        };
      }
      if (source === 'archify+agent') {
        return {
          key: 'model',
          label: tr('Agent + Archify', 'Agent + Archify'),
          title: tr('Scoped Agent + Archify', 'Scoped Agent + Archify'),
          summary: tr('本次由 scoped DSH Agent 调用 Archify 工具生成，插件负责事实包与产物落盘。', 'A scoped DSH Agent called the Archify tool; the plugin provided the facts pack and stored the artifact.'),
        };
      }
      if (source === 'reference-fallback') {
        return {
          key: 'reference',
          label: tr('已有 Archify 图', 'Existing Archify diagram'),
          title: tr('项目已有 Archify 图', 'Existing project Archify diagram'),
          summary: tr('本次复用了项目中已有的 Archify 架构图，没有重新生成。', 'This version reused an existing Archify diagram from the project instead of regenerating it.'),
        };
      }
      return {
        key: 'unknown',
        label: tr('未记录方式', 'Method not recorded'),
        title: tr('未记录生成方式', 'Method not recorded'),
        summary: tr('这个版本没有记录生成来源；可以重新生成以获得模型作者或扫描回退的明确标记。', 'This version has no recorded source. Regenerate to get an explicit model-author or scan-fallback marker.'),
      };
    }

    function ArchifyProcess({ stages, defaultOpen = false, compact = false }) {
      if (!Array.isArray(stages) || !stages.length) return null;
      return h('details', { className: `av-af-process ${compact ? 'compact' : ''}`, open: defaultOpen || undefined },
        h('summary', null, h('b', null, tr('生成过程', 'Generation process')), h('span', null, `${stages.length} ${tr('步', 'steps')}`)),
        h('div', { className: 'av-af-process-list' }, stages.map((stage, index) => {
          const details = stage.details || {};
          return h('div', { key: `${stage.key || index}-${index}`, className: `av-af-process-step ${stage.status || 'running'}` },
            h('div', { className: 'av-af-process-head' },
              h('span', null, `${stage.status === 'ok' ? '✓' : stage.status === 'failed' ? '×' : '•'} ${stage.label || stage.key}`),
              stage.durationMs ? h('em', null, afDuration(stage.durationMs)) : null),
            details.note ? h('p', { className: 'av-af-process-note' }, details.note) : null,
            details.input ? h('div', { className: 'av-af-process-io' }, h('b', null, tr('输入', 'In')), h('span', null, details.input)) : null,
            details.output ? h('div', { className: 'av-af-process-io output' }, h('b', null, tr('输出', 'Out')), h('span', null, details.output)) : null,
            stage.error ? h('code', null, stage.error) : null);
        })));
    }

    function ArchifyArtifactView({ artifact, projectId, maxTokens, modelTimeoutMs, onRegenerate, busy = false }) {
      const [drillStack, setDrillStack] = useState([]);
      const activeFrame = drillStack[drillStack.length - 1] || null;
      const view = activeFrame?.drill || artifact;
      const nodes = view.nodes || [];
      const connections = view.connections || [];
      const cards = view.cards || [];
      const [selected, setSelected] = useState(null);
      const [hovered, setHovered] = useState(null);
      const [offKinds, setOffKinds] = useState(() => new Set());
      const [zoom, setZoom] = useState(1);
      const [pan, setPan] = useState({ x: 0, y: 0 });
      const [wheelZoom, setWheelZoom] = useState(false);
      const [dragging, setDragging] = useState(false);
      const [query, setQuery] = useState('');
      const [pathMode, setPathMode] = useState(false);
      const [pathFrom, setPathFrom] = useState('');
      const [pathTo, setPathTo] = useState('');
      const hostRef = useRef(null);
      const canvasRef = useRef(null);
      const dragRef = useRef(null);
      const suppressClick = useRef(false);
      const [drill, setDrill] = useState(null);
      const [drillPromptOpen, setDrillPromptOpen] = useState(false);
      const [drillPromptLoading, setDrillPromptLoading] = useState(false);
      const [drillPromptError, setDrillPromptError] = useState('');
      const [drillPromptData, setDrillPromptData] = useState(null);
      const [drillPromptCustom, setDrillPromptCustom] = useState('');
      const [drillPromptContextMode, setDrillPromptContextMode] = useState('default');
      const [drillPromptSaving, setDrillPromptSaving] = useState(false);
      const [artifactOpenBusy, setArtifactOpenBusy] = useState(false);
      const [artifactOpenError, setArtifactOpenError] = useState('');
      const [methodOpen, setMethodOpen] = useState(false);
      const [drillClock, setDrillClock] = useState(Date.now());
      const [drillStates, setDrillStates] = useState({});
      const [drillIndex, setDrillIndex] = useState([]);

      useEffect(() => {
        if (!methodOpen) return undefined;
        const onKeyDown = (event) => { if (event.key === 'Escape') setMethodOpen(false); };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
      }, [methodOpen]);

      const methodView = activeFrame?.drill || artifact;
      const method = afMethodInfo(methodView);
      const methodContext = methodView.context || methodView.statusInfo?.context || null;
      const methodStages = Array.isArray(methodView.stages) ? methodView.stages : [];
      const methodCell = (label, value) => h('div', { className: 'av-method-cell', key: label }, h('span', null, label), h('b', null, value === undefined || value === null || value === '' ? '—' : value));
      const methodBadge = h('span', { className: `av-method-badge ${method.key}` }, h('i', null), method.label);
      const methodDialog = methodOpen ? h('div', {
        className: 'av-folder-scrim',
        onClick: (event) => { if (event.target === event.currentTarget) setMethodOpen(false); },
      }, h('div', { className: 'av-arch-dialog av-method-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': tr('系统画像的生成方式', 'How this portrait was made') },
        h('div', { className: 'av-arch-dialog-head' },
          h('div', null,
            h('div', { className: 'av-kicker' }, 'ARCHIFY · METHOD'),
            h('h2', null, tr('系统画像的生成方式', 'How this portrait was made')),
            h('p', null, `${methodView.version || ''} · ${methodView.status || ''} · ${tr('来源', 'Source')} ${methodView.source || '—'}`)),
          h('button', { className: 'av-af-close', type: 'button', onClick: () => setMethodOpen(false), title: tr('关闭', 'Close') }, '×')),
        h('div', { className: 'av-arch-dialog-body' },
          h('div', { className: 'av-method-lead' },
            methodBadge,
            h('p', null, method.summary),
            methodView.warning ? h('div', { className: 'av-af-warning' }, methodView.warning) : null,
            methodView.error ? h('div', { className: 'av-af-warning' }, methodView.error) : null),
          h('div', { className: 'av-method-grid' },
            methodCell(tr('组件', 'Components'), methodView.componentCount ?? nodes.length),
            methodCell(tr('关系', 'Relationships'), methodView.connectionCount ?? connections.length),
            methodCell(tr('模型', 'Model'), methodView.model?.model ? `${methodView.model.provider || ''} / ${methodView.model.model}` : '—'),
            methodCell(tr('尝试', 'Attempts'), methodView.attempts ?? '—'),
            methodCell(tr('耗时', 'Duration'), methodView.durationMs ? afDuration(methodView.durationMs) : '—'),
            methodCell(tr('质量档', 'Quality'), methodView.quality || '—'),
            methodCell(tr('生成时间', 'Generated'), methodView.generatedAt ? afMoment(methodView.generatedAt) : '—'),
            methodCell(tr('状态', 'Status'), methodView.status || '—')),
          h('section', { className: 'av-method-section' },
            h('h3', null, tr('扫描范围', 'Scan scope')),
            methodContext ? h('div', { className: 'av-method-grid' },
              methodCell(tr('模块', 'Modules'), methodContext.modules),
              methodCell(tr('接口', 'Endpoints'), methodContext.endpoints),
              methodCell(tr('配置', 'Configs'), methodContext.configs),
              methodCell(tr('源码片段', 'Source snippets'), methodContext.sources),
              methodCell(tr('文件路径', 'File paths'), methodContext.files),
              methodCell(tr('事实包字符', 'Fact characters'), methodContext.characters),
              methodCell(tr('截断', 'Truncated'), methodContext.truncated ? tr('是', 'yes') : tr('否', 'no'))) : h('div', { className: 'av-method-empty' }, tr('这个版本没有记录扫描范围。', 'This version has no recorded scan scope.'))),
          h('section', { className: 'av-method-section' },
            h('h3', null, tr('生成过程', 'Pipeline')),
            methodStages.length ? h('div', { className: 'av-method-steps' }, methodStages.map((stage, index) => h('div', {
              key: `${stage.key || 'stage'}-${index}`,
              className: `av-method-step ${stage.status === 'ok' ? 'ok' : stage.status === 'failed' ? 'failed' : ''}`,
            },
            h('div', { className: 'av-method-step-head' },
              h('b', null, stage.label || stage.key || tr('阶段', 'Stage')),
              h('em', null, `${stage.status || '—'}${stage.durationMs ? ` · ${afDuration(stage.durationMs)}` : ''}`)),
            stage.details?.note ? h('p', null, stage.details.note) : null,
            stage.details?.input ? h('code', { className: 'in' }, `${tr('输入', 'Input')}：${stage.details.input}`) : null,
            stage.details?.output ? h('code', null, `${tr('输出', 'Output')}：${stage.details.output}`) : null,
            stage.error ? h('code', null, `${tr('错误', 'Error')}：${stage.error}`) : null))) : h('div', { className: 'av-method-empty' }, tr('这个版本还没有记录生成过程。', 'This version has no recorded pipeline.'))),
          h('section', { className: 'av-method-section' },
            h('h3', null, tr('产物', 'Artifact')),
            h('div', { className: 'av-method-path' }, h('span', null, tr('路径', 'Path')), h('code', null, methodView.path || '—')),
            h('div', { className: 'av-method-path' }, h('span', null, tr('来源键', 'Source key')), h('code', null, methodView.source || '—')),
            methodView.evidence?.referenceCount ? h('div', { className: 'av-method-path' }, h('span', null, tr('源码引用', 'Source refs')), h('code', null, String(methodView.evidence.referenceCount))) : null)),
        h('div', { className: 'av-arch-dialog-foot' },
          h('span', null, tr('详情来自本次 .arcvista/archify 状态文件；重新生成会写入新的阶段与来源。', 'Details come from this version’s .arcvista/archify status file; regenerating writes new stages and source.')),
          h('div', null, h('button', { className: 'av-btn', type: 'button', onClick: () => setMethodOpen(false) }, tr('关闭', 'Close')))))) : null;
      const byId = useMemo(() => Object.fromEntries(nodes.map((node) => [node.id, node])), [nodes]);
      const activeId = hovered || selected;
      const neighbors = useMemo(() => {
        const set = new Set();
        if (!activeId) return set;
        for (const connection of connections) {
          if (connection.from === activeId) set.add(connection.to);
          if (connection.to === activeId) set.add(connection.from);
        }
        return set;
      }, [connections, activeId]);
      const matches = useMemo(() => {
        const text = query.trim().toLowerCase();
        if (!text) return new Set();
        return new Set(nodes.filter((node) => `${node.label} ${node.id} ${node.sublabel || ''}`.toLowerCase().includes(text)).map((node) => node.id));
      }, [nodes, query]);
      const path = useMemo(() => afPath(connections, pathFrom, pathTo), [connections, pathFrom, pathTo]);
      const pathNodeIds = useMemo(() => new Set(path?.nodes || []), [path]);
      const pathEdgeKeys = useMemo(() => new Set((path?.edges || []).map((edge) => `${edge.from}->${edge.to}`)), [path]);
      const visibleNodes = query.trim() ? nodes.filter((node) => matches.has(node.id)) : nodes;
      const drillSummary = useMemo(() => {
        let ready = 0;
        let running = 0;
        let failed = 0;
        for (const node of nodes) {
          const state = drillStates[afSafeNodeKey(node.id)];
          if (!state) continue;
          if (state.status === 'ready') ready += 1;
          else if (state.status === 'running' || state.status === 'queued') running += 1;
          else failed += 1;
        }
        return { ready, running, failed };
      }, [nodes, drillStates]);
      const selectedNode = selected ? byId[selected] : null;
      const incoming = selected ? connections.filter((connection) => connection.to === selected) : [];
      const outgoing = selected ? connections.filter((connection) => connection.from === selected) : [];
      const drillRunning = drill && ['queued', 'running'].includes(drill.status);
      const drillStartedMs = drill?.startedAt ? new Date(drill.startedAt).getTime() : null;
      const drillElapsed = drillStartedMs ? Math.max(0, drillClock - drillStartedMs) : (drill?.elapsedMs || 0);
      const drillProgress = Number.isFinite(Number(drill?.progress)) ? Math.max(0, Math.min(100, Number(drill.progress))) : 0;
      const drillStageChips = (drill?.stages || []).slice(-5).map((stage, index) => h('span', {
        key: `${stage.key || index}-${index}`,
        className: `av-af-stage ${stage.status === 'ok' ? 'ok' : stage.status === 'failed' ? 'failed' : 'running'}`,
      }, `${stage.status === 'ok' ? '✓' : stage.status === 'failed' ? '×' : '•'} ${stage.label || stage.key}${stage.durationMs ? ` · ${afDuration(stage.durationMs)}` : ''}`));
      const nodePath = drillStack.map((frame) => frame.nodeId);
      const drillPathQuery = nodePath.length ? `&path=${encodeURIComponent(JSON.stringify(nodePath))}` : '';
      const popDrillTo = (index) => setDrillStack((stack) => stack.slice(0, Math.max(0, index)));
      const enterDrill = () => {
        if (!selected || !drill?.available) return;
        setDrillStack((stack) => [...stack, { nodeId: selected, label: selectedNode?.label || selected, drill }]);
      };

      const externalDrill = useMemo(() => {
        if (!selectedNode || drill?.status !== 'missing') return null;
        const names = new Set([afSafeNodeKey(selectedNode.id), afSafeNodeKey(selectedNode.label)]);
        return (drillIndex || []).find((item) => (item.nodePath || []).length === 0 && item.status === 'ready' && names.has(afSafeNodeKey(item.nodeId))) || null;
      }, [selectedNode, drill, drillIndex]);

      const enterDrillFromBadge = async (nodeId) => {
        const key = afSafeNodeKey(nodeId);
        const state = drillStates[key];
        if (!state || state.status !== 'ready') {
          selectNode(nodeId);
          centerNode(nodeId);
          return;
        }
        const external = Boolean(state.external);
        const path = Array.isArray(state.nodePath) ? state.nodePath : (external ? [] : drillStack.map((frame) => frame.nodeId));
        const targetId = state.nodeId || nodeId;
        try {
          const query = path.length ? `&path=${encodeURIComponent(JSON.stringify(path))}` : '';
          const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(projectId)}/archify/drilldown?version=${encodeURIComponent(artifact.version)}&node=${encodeURIComponent(targetId)}${query}`);
          const data = await response.json().catch(() => null);
          if (!data || (!data.available && data.status !== 'ready')) throw new Error(tr('读取子架构失败', 'Could not load the sub-architecture'));
          if (external) {
            setDrillStack([{ nodeId: targetId, label: state.nodeLabel || nodeId, drill: data }]);
          } else {
            setDrillStack((stack) => [...stack, { nodeId: targetId, label: state.nodeLabel || nodeId, drill: data }]);
          }
        } catch (error) {
          selectNode(nodeId);
          centerNode(nodeId);
          setDrill({ status: 'failed', error: String(error?.message || error) });
        }
      };

      const enterExternalDrill = async (item = externalDrill) => {
        if (!item || !projectId || !artifact.version) return;
        try {
          const path = Array.isArray(item.nodePath) ? item.nodePath : [];
          const query = path.length ? `&path=${encodeURIComponent(JSON.stringify(path))}` : '';
          const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(projectId)}/archify/drilldown?version=${encodeURIComponent(artifact.version)}&node=${encodeURIComponent(item.nodeId)}${query}`);
          const data = await response.json().catch(() => null);
          if (!data || (!data.available && data.status !== 'ready')) throw new Error(tr('读取已有子架构失败', 'Could not load the existing sub-architecture'));
          setDrillStack([{ nodeId: item.nodeId, label: item.nodeLabel || item.nodeId, drill: data }]);
        } catch (error) {
          setDrill({ status: 'failed', error: String(error?.message || error) });
        }
      };
      useEffect(() => {
        setSelected(null); setDrill(null); setQuery(''); setOffKinds(new Set());
        setZoom(1); setPan({ x: 0, y: 0 }); setPathFrom(''); setPathTo(''); setPathMode(false);
        setDrillPromptOpen(false); setDrillPromptData(null);
      }, [drillStack]);

      const startDrill = async (options = {}) => {
        if (!selected || !artifact.version || !projectId) return;
        const customPrompt = typeof options.customPrompt === 'string' ? options.customPrompt : '';
        const contextMode = options.contextMode === 'sources' ? 'sources' : 'default';
        try {
          const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(projectId)}/archify/drilldown`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ version: artifact.version, nodeId: selected, nodePath, maxTokens, modelTimeoutMs, customPrompt, contextMode }),
          });
          const data = await response.json().catch(() => null);
          const next = data?.error && !data.status ? { ...data, status: 'failed' } : (data || { status: 'failed', error: tr('生成失败', 'Generation failed') });
          if (data?.started && (!next.status || next.status === 'missing')) next.status = 'queued';
          setDrill(next);
        } catch (error) {
          setDrill({ status: 'failed', error: String(error.message || error) });
        }
      };

      const openDrillPrompt = async () => {
        if (!selected || !artifact.version || !projectId) return;
        setDrillPromptOpen(true);
        setDrillPromptLoading(true);
        setDrillPromptError('');
        setDrillPromptData(null);
        try {
          const pathQuery = drillStack.length ? `&path=${encodeURIComponent(JSON.stringify(drillStack.map((frame) => frame.nodeId)))}` : '';
          const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(projectId)}/archify/drilldown/prompt?version=${encodeURIComponent(artifact.version)}&node=${encodeURIComponent(selected)}${pathQuery}`, { cache: 'no-store' });
          const data = await response.json().catch(() => null);
          if (!response.ok) {
            if (response.status === 404 && data?.error === 'not_found') {
              setDrillPromptData({ node: byId[selected] || null, stats: {}, system: '', user: '', customPrompt: '', contextMode: 'default', previewUnavailable: true });
              setDrillPromptCustom('');
              setDrillPromptContextMode('default');
              return;
            }
            throw new Error(data?.message || data?.error || tr('读取提示词失败', 'Could not load the prompt'));
          }
          setDrillPromptData(data);
          setDrillPromptCustom(typeof data.customPrompt === 'string' ? data.customPrompt : '');
          setDrillPromptContextMode(data.contextMode === 'sources' ? 'sources' : 'default');
        } catch (error) {
          setDrillPromptError(String(error?.message || error));
        } finally {
          setDrillPromptLoading(false);
        }
      };

      const closeDrillPrompt = () => {
        if (!drillPromptSaving) setDrillPromptOpen(false);
      };

      const beginDrill = () => {
        if (selectedNode?.kind === 'external') {
          openDrillPrompt();
          return;
        }
        startDrill();
      };

      const confirmDrillPrompt = async () => {
        if (!drillPromptData || drillPromptSaving) return;
        if (drillPromptData.node?.kind === 'external' && !drillPromptCustom.trim()) {
          setDrillPromptError(tr('外部系统需要补充上下文或分析要求后才能下钻。', 'External systems need extra context or instructions before drilldown.'));
          return;
        }
        setDrillPromptSaving(true);
        setDrillPromptOpen(false);
        await startDrill({ customPrompt: drillPromptCustom.trim(), contextMode: drillPromptContextMode });
        setDrillPromptSaving(false);
      };

      const drillSection = !drill
        ? h('p', { className: 'av-af-none' }, tr('正在读取深度分析状态…', 'Reading deep analysis status…'))
        : drill.status === 'missing'
          ? h('div', { className: 'av-af-drill' },
            externalDrill
              ? h(React.Fragment, null,
                h('p', { className: 'av-af-none' }, tr('该模块已在主架构下钻完成，可直接进入，无需重复分析。', 'This module already has a drilled sub-architecture; open it instead of analyzing again.')),
                h('button', { className: 'av-btn sm primary', type: 'button', onClick: () => enterExternalDrill(externalDrill) }, tr('进入已有子架构', 'Open existing sub-architecture')))
              : h(React.Fragment, null,
                h('p', { className: 'av-af-none' }, tr('深度分析尚未开始，点击按钮后才会调用模型。', 'Deep analysis has not started; the model runs only after you click.')),
                h('button', { className: 'av-btn sm', type: 'button', onClick: beginDrill }, tr('开始深度分析', 'Start deep analysis'))))
          : drillRunning
            ? h('div', { className: 'av-af-drill' },
              h('div', { className: 'av-af-progress-head' }, h('b', null, tr('模型分析中', 'Model analysis')), h('em', null, `${drillProgress}%`)),
              h('div', { className: 'av-progress' }, h('i', { style: { width: `${drillProgress}%` } })),
              h('div', { className: 'av-af-meta-line' }, `${drill.stageLabel || tr('准备中', 'Preparing')} · ${tr('已用', 'Elapsed')} ${afDuration(drillElapsed)}${drill.model?.model ? ` · ${drill.model.model}` : ''}`),
              drillStageChips.length ? h('div', { className: 'av-af-stages' }, drillStageChips) : null,
              h('p', { className: 'av-af-none' }, tr('子架构与详情在后台生成，完成后可在这里打开。', 'The sub-architecture and detail are generated in the background.')))
            : drill.status === 'ready'
              ? h('div', { className: 'av-af-drill' },
                h('p', { className: 'av-af-drill-summary' }, drill.detail?.summary || tr('子架构分析已完成。', 'Sub-architecture analysis is ready.')),
                h('div', { className: 'av-af-meta-line' }, `${drill.nodes?.length || 0} ${tr('个组件', 'components')} · ${afDuration(drill.durationMs || 0)}${drill.model?.model ? ` · ${drill.model.model}` : ''}`),
                h('button', { className: 'av-btn sm primary', type: 'button', onClick: enterDrill }, tr('进入子架构', 'Enter sub-architecture')))
              : h('div', { className: 'av-af-drill' },
                h('p', { className: 'av-af-none' }, tr('深度分析失败。', 'Deep analysis failed.')),
                drill.error ? h('code', { className: 'av-af-drill-error' }, String(drill.error)) : null,
                h('button', { className: 'av-btn sm', type: 'button', onClick: beginDrill }, tr('重试', 'Retry')));

      useEffect(() => {
        const host = hostRef.current;
        if (!host) return;
        const domKinds = new Map();
        for (const element of host.querySelectorAll('[data-node-id]')) domKinds.set(element.getAttribute('data-node-id'), element.getAttribute('data-node-kind'));
        const kindOf = (id) => byId[id]?.kind || domKinds.get(id) || 'external';
        for (const element of host.querySelectorAll('[data-node-id]')) {
          const id = element.getAttribute('data-node-id');
          const hidden = offKinds.has(kindOf(id));
          const active = id === activeId;
          const near = Boolean(activeId) && neighbors.has(id);
          element.classList.toggle('av-af-dim', hidden || (Boolean(activeId) && !active && !near));
          element.classList.toggle('av-af-hot', active);
          element.classList.toggle('av-af-near', near);
          element.classList.toggle('av-af-find', matches.has(id));
          element.classList.toggle('av-af-path', pathNodeIds.has(id));
        }
        for (const element of host.querySelectorAll('[data-edge-from]')) {
          const from = element.getAttribute('data-edge-from');
          const to = element.getAttribute('data-edge-to');
          const hidden = offKinds.has(kindOf(from)) || offKinds.has(kindOf(to));
          const incident = Boolean(activeId) && (from === activeId || to === activeId);
          const onPath = pathEdgeKeys.has(`${from}->${to}`);
          element.classList.toggle('av-af-edge-dim', hidden || (Boolean(activeId) && !incident));
          element.classList.toggle('av-af-edge-hot', incident || onPath);
          element.classList.toggle('av-af-edge-path', onPath);
        }
      }, [byId, activeId, neighbors, matches, pathNodeIds, pathEdgeKeys, offKinds]);

      useEffect(() => {
        const host = hostRef.current;
        const svg = host?.querySelector('svg');
        if (!svg) return;
        svg.querySelectorAll('[data-edge-particle]').forEach((element) => element.remove());
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;
        const edges = [...svg.querySelectorAll('path[data-edge-from]')];
        edges.forEach((edge, index) => {
          if (!edge.getAttribute('id')) edge.setAttribute('id', `av-af-edge-source-${index}`);
          const id = edge.getAttribute('id');
          let fill = 'currentColor';
          try {
            const stroke = window.getComputedStyle(edge).stroke;
            if (stroke && stroke !== 'none') fill = stroke;
          } catch { /* keep currentColor */ }
          const particle = document.createElementNS(AF_SVG, 'circle');
          particle.setAttribute('class', 'av-af-edge-particle');
          particle.setAttribute('data-edge-particle', '1');
          particle.setAttribute('data-edge-from', edge.getAttribute('data-edge-from') || '');
          particle.setAttribute('data-edge-to', edge.getAttribute('data-edge-to') || '');
          particle.setAttribute('r', '2.2');
          particle.setAttribute('fill', fill);
          const motion = document.createElementNS(AF_SVG, 'animateMotion');
          motion.setAttribute('dur', `${2.6 + (index % 5) * 0.5}s`);
          motion.setAttribute('begin', `${(index % 7) * 0.28}s`);
          motion.setAttribute('repeatCount', 'indefinite');
          motion.setAttribute('rotate', 'auto');
          const mpath = document.createElementNS(AF_SVG, 'mpath');
          mpath.setAttribute('href', `#${id}`);
          mpath.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', `#${id}`);
          motion.appendChild(mpath);
          particle.appendChild(motion);
          svg.appendChild(particle);
        });
      }, [view.svg, artifact.svg, artifact.version, drillStack.length]);

      useEffect(() => {
        const svg = hostRef.current?.querySelector('svg');
        if (svg) svg.style.transform = `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`;
      }, [pan, zoom]);

      useEffect(() => {
        setDrill(null);
        if (!selected || !artifact.version || !projectId) return undefined;
        let alive = true;
        const nodeId = selected;
        const endpoint = `/arcvista/api/projects/${encodeURIComponent(projectId)}/archify/drilldown?version=${encodeURIComponent(artifact.version)}&node=${encodeURIComponent(nodeId)}${drillStack.length ? `&path=${encodeURIComponent(JSON.stringify(drillStack.map((frame) => frame.nodeId)))}` : ''}`;
        const timer = window.setTimeout(async () => {
          try {
            const response = await fetch(endpoint);
            let data = await response.json().catch(() => null);
            if (!alive) return;
            if (data?.error && !data.status) data = { ...data, status: 'failed' };
            if (data?.started && (!data.status || data.status === 'missing')) data = { ...data, status: 'queued' };
            setDrill(data || { status: 'missing' });
          } catch {
            if (alive) setDrill({ status: 'failed', error: tr('无法读取下钻任务', 'Could not read drilldown job') });
          }
        }, 500);
        return () => { alive = false; window.clearTimeout(timer); };
      }, [selected, artifact.version, projectId, drillStack.length]);

      useEffect(() => {
        if (!projectId || !artifact.version) { setDrillStates({}); return undefined; }
        let alive = true;
        let timer = null;
        let perNodeFallback = false;
        const currentPath = drillStack.map((frame) => frame.nodeId);
        const pathKey = JSON.stringify(currentPath);
        const pathQuery = currentPath.length ? `&path=${encodeURIComponent(pathKey)}` : '';
        const base = `/arcvista/api/projects/${encodeURIComponent(projectId)}/archify`;
        const query = (nodeId) => `${base}/drilldown?version=${encodeURIComponent(artifact.version)}&node=${encodeURIComponent(nodeId)}${pathQuery}`;
        const samePath = (nodePath) => JSON.stringify(Array.isArray(nodePath) ? nodePath : []) === pathKey;
        const fetchList = async () => {
          const response = await fetch(`${base}/drilldowns?version=${encodeURIComponent(artifact.version)}`);
          if (response.status === 404) { perNodeFallback = true; return null; }
          if (!response.ok) return null;
          const data = await response.json().catch(() => null);
          return Array.isArray(data?.items) ? data.items : null;
        };
        const fetchNode = async (node) => {
          const response = await fetch(query(node.id));
          const data = await response.json().catch(() => null);
          if (!data || !data.status || data.status === 'missing') return null;
          return {
            key: afSafeNodeKey(node.id),
            nodeId: node.id,
            nodePath: currentPath,
            status: data.status,
            progress: Number(data.progress) || 0,
            stageLabel: data.stageLabel || null,
            error: data.error || null,
            componentCount: data.nodes?.length ?? data.statusInfo?.componentCount ?? null,
          };
        };
        const load = async () => {
          try {
            let items = await fetchList();
            if (!items && perNodeFallback) {
              items = (await Promise.all(nodes.map(fetchNode))).filter(Boolean);
            }
            if (!alive || !Array.isArray(items)) return;
            setDrillIndex(items);
            const next = {};
            for (const item of items) {
              if (!samePath(item.nodePath)) continue;
              // Drill status keys include every ancestor (e.g. core--orders).
              // The SVG badge lookup is scoped to the current view, so key by
              // the node id here instead of the path-qualified nodeKey.
              next[afSafeNodeKey(item.nodeId || item.key)] = item;
            }
            if (currentPath.length) {
              // Inside a sub-architecture, a node may be the same module that
              // was already drilled at the top level. Surface that as a badge
              // and let the passport jump to the existing sub-architecture
              // instead of starting a duplicate model job. Model-authored
              // subgraphs may use a different id for the same label, so match
              // both id and label.
              for (const node of nodes) {
                const key = afSafeNodeKey(node.id);
                if (next[key]) continue;
                const names = new Set([key, afSafeNodeKey(node.label)]);
                const match = items.find((item) => (item.nodePath || []).length === 0
                  && (item.status === 'ready' || item.status === 'running' || item.status === 'queued')
                  && names.has(afSafeNodeKey(item.nodeId)));
                if (match) next[key] = { ...match, external: true };
              }
            }
            setDrillStates(next);
            if (items.some((item) => samePath(item.nodePath) && (item.status === 'running' || item.status === 'queued'))) {
              timer = window.setTimeout(load, 2500);
            }
          } catch { /* keep the last known badges */ }
        };
        load();
        return () => { alive = false; if (timer) window.clearTimeout(timer); };
      }, [projectId, artifact.version, drill?.status, drillStack.length]);

      useEffect(() => {
        const host = hostRef.current;
        if (!host) return;
        for (const element of host.querySelectorAll('.av-drill-badge')) element.remove();
        if (!host.querySelector('svg') || !Object.keys(drillStates).length) return;
        const labels = {
          ready: tr('子架构已下钻，可查看详情', 'Sub-architecture drilled down'),
          running: tr('正在下钻分析', 'Drilldown running'),
          failed: tr('下钻分析失败', 'Drilldown failed'),
          interrupted: tr('下钻已中断，可重试', 'Drilldown interrupted'),
        };
        for (const element of host.querySelectorAll('[data-node-id]')) {
          const nodeId = element.getAttribute('data-node-id');
          const state = drillStates[afSafeNodeKey(nodeId)]
            || Object.values(drillStates).find((candidate) => afSafeNodeKey(candidate.nodeId || candidate.key) === afSafeNodeKey(nodeId));
          if (!state) continue;
          const badge = afDrillBadge(state, labels);
          const rect = element.querySelector('rect:not(.c-mask)') || element.querySelector('rect');
          let cx;
          let cy;
          if (rect && rect.getAttribute('x') !== null && rect.getAttribute('width') !== null) {
            cx = Number(rect.getAttribute('x')) + Number(rect.getAttribute('width')) - 15;
            cy = Number(rect.getAttribute('y')) + 15;
          } else {
            const box = element.getBBox?.();
            if (!box) continue;
            cx = box.x + box.width - 15;
            cy = box.y + 15;
          }
          if (!Number.isFinite(cx) || !Number.isFinite(cy)) continue;
          badge.setAttribute('transform', `translate(${cx} ${cy})`);
          element.appendChild(badge);
        }
      }, [artifact.version, drillStates, view.svg, artifact.svg]);

      useEffect(() => {
        if (!selected || !projectId || !drill || !['queued', 'running'].includes(drill.status)) return undefined;
        let alive = true;
        const nodeId = selected;
        const tick = async () => {
          try {
            const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(projectId)}/archify/drilldown?version=${encodeURIComponent(artifact.version)}&node=${encodeURIComponent(nodeId)}${drillStack.length ? `&path=${encodeURIComponent(JSON.stringify(drillStack.map((frame) => frame.nodeId)))}` : ''}`);
            const data = await response.json().catch(() => null);
            if (alive && data) setDrill(data);
          } catch { /* keep polling */ }
        };
        tick();
        const timer = window.setInterval(tick, 2000);
        return () => { alive = false; window.clearInterval(timer); };
      }, [selected, projectId, drill?.status, artifact.version, drillStack.length]);

      useEffect(() => {
        if (!drill || !['queued', 'running'].includes(drill.status)) return undefined;
        const timer = window.setInterval(() => setDrillClock(Date.now()), 1000);
        return () => window.clearInterval(timer);
      }, [drill?.status]);

      const applyZoom = (value) => {
        const next = afClamp(value, 0.55, 2.4);
        const canvas = canvasRef.current;
        if (!canvas) { setZoom(next); return; }
        const ratio = next / zoom;
        const cx = canvas.clientWidth / 2;
        const cy = canvas.clientHeight / 2;
        setPan({ x: pan.x - (cx - pan.x) * (ratio - 1), y: pan.y - (cy - pan.y) * (ratio - 1) });
        setZoom(next);
      };
      const resetView = () => { setZoom(1); setPan({ x: 0, y: 0 }); };
      const selectNode = (id) => { setSelected(id); setHovered(null); };
      const centerNode = (id) => {
        const host = hostRef.current;
        const canvas = canvasRef.current;
        if (!host || !canvas) return;
        const element = [...host.querySelectorAll('[data-node-id]')].find((item) => item.getAttribute('data-node-id') === id);
        if (!element) return;
        const canvasRect = canvas.getBoundingClientRect();
        const nodeRect = element.getBoundingClientRect();
        setPan({
          x: pan.x + (canvasRect.width / 2 - (nodeRect.left - canvasRect.left + nodeRect.width / 2)),
          y: pan.y + (canvasRect.height / 2 - (nodeRect.top - canvasRect.top + nodeRect.height / 2)),
        });
      };
      const toggleKind = (kind) => {
        const turningOff = !offKinds.has(kind);
        if (turningOff && selected && byId[selected]?.kind === kind) setSelected(null);
        setOffKinds((current) => {
          const next = new Set(current);
          if (next.has(kind)) next.delete(kind); else next.add(kind);
          return next;
        });
      };
      const togglePath = () => {
        setPathMode((current) => !current);
        setPathFrom('');
        setPathTo('');
      };
      const pickForPath = (id) => {
        if (!pathFrom || pathTo) { setPathFrom(id); setPathTo(''); return; }
        if (id === pathFrom) { setPathFrom(''); return; }
        setPathTo(id);
      };
      const onNodeClick = (id) => {
        setSelected(id);
        if (pathMode) pickForPath(id);
      };
      const handleClick = (event) => {
        if (suppressClick.current) { suppressClick.current = false; return; }
        const badge = event.target.closest?.('[data-drill-badge]');
        if (badge) {
          const node = badge.closest?.('[data-node-id]');
          if (node) { enterDrillFromBadge(node.getAttribute('data-node-id')); return; }
        }
        const legend = event.target.closest?.('[data-legend-kind]');
        if (legend) { toggleKind(legend.getAttribute('data-legend-kind')); return; }
        const node = event.target.closest?.('[data-node-id]');
        if (node) onNodeClick(node.getAttribute('data-node-id'));
      };
      const handleKeyDown = (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        const node = event.target.closest?.('[data-node-id]');
        if (!node) return;
        event.preventDefault();
        onNodeClick(node.getAttribute('data-node-id'));
      };
      const onPointerDown = (event) => {
        if (event.button !== 0 || event.target.closest?.('button, input, a')) return;
        dragRef.current = { x: event.clientX, y: event.clientY, pan, moved: false };
        setDragging(true);
      };
      const onPointerMove = (event) => {
        const drag = dragRef.current;
        if (!drag) return;
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
        if (drag.moved) setPan({ x: drag.pan.x + dx, y: drag.pan.y + dy });
      };
      const endDrag = () => {
        const drag = dragRef.current;
        dragRef.current = null;
        setDragging(false);
        if (drag?.moved) {
          suppressClick.current = true;
          window.setTimeout(() => { suppressClick.current = false; }, 0);
        }
      };
      useEffect(() => {
        window.addEventListener('pointerup', endDrag);
        return () => window.removeEventListener('pointerup', endDrag);
      }, []);

      const pathSummary = !pathFrom
        ? '点击起点与终点，追踪有向路径'
        : !pathTo
          ? `起点 ${byId[pathFrom]?.label || pathFrom} · 再点一个终点`
          : path
            ? `已解析 · ${path.nodes.length - 1} 跳 · ${path.nodes.map((id) => byId[id]?.label || id).join(' → ')}`
            : '两个节点之间没有有向关系';

      const relationRow = (connection, otherKey) => {
        const otherId = connection[otherKey];
        const other = byId[otherId];
        return h('button', { key: connection.id, type: 'button', className: 'av-af-rel', onClick: () => { selectNode(otherId); centerNode(otherId); } },
          h('i', { style: { background: afKind(other?.kind).color } }),
          h('b', null, other?.label || otherId),
          connection.label ? h('em', null, connection.label) : null);
      };

      const passport = selectedNode ? h('div', { className: 'av-af-passport' },
        h('div', { className: 'av-af-passport-head' },
          h('span', { className: 'av-af-kindchip', style: { '--af-kind': afKind(selectedNode.kind).color } }, afKind(selectedNode.kind).label),
          h('button', { className: 'av-af-close', type: 'button', onClick: () => setSelected(null), title: tr('关闭','Close') }, '×')),
        h('h3', null, selectedNode.label),
        selectedNode.sublabel ? h('p', { className: 'av-af-sub' }, selectedNode.sublabel) : null,
        h('div', { className: 'av-af-chips' },
          selectedNode.tag ? h('span', null, selectedNode.tag) : null,
          selectedNode.context ? h('span', null, selectedNode.context) : null,
          h('code', null, selectedNode.id)),
        h('div', { className: 'av-af-sec' }, h('b', null, tr('已验证来源','Verified sources')), h('em', null, `${selectedNode.sources?.length || 0}`)),
        (selectedNode.sources || []).length ? selectedNode.sources.slice(0, 10).map((source, index) => {
          const label = source.line ? `L${source.line}${source.endLine ? `–${source.endLine}` : ''}` : '';
          const content = [
            h('strong', { key: 'path' }, source.path),
            label ? h('small', { key: 'line' }, label) : null,
            source.label ? h('span', { key: 'note' }, source.label) : null,
          ];
          return source.href
            ? h('a', { key: index, className: 'av-af-source', href: source.href, target: '_blank', rel: 'noreferrer', title: source.path }, content)
            : h('div', { key: index, className: 'av-af-source' }, content);
        }) : h('p', { className: 'av-af-none' }, tr('这个节点没有记录源码引用。','No source references recorded for this node.')),
        h('div', { className: 'av-af-sec' }, h('b', null, tr('上游','Upstream')), h('em', null, String(incoming.length))),
        incoming.length ? incoming.map((connection) => relationRow(connection, 'from')) : h('p', { className: 'av-af-none' }, tr('没有上游关系。','No upstream relationship.')),
        h('div', { className: 'av-af-sec' }, h('b', null, tr('下游','Downstream')), h('em', null, String(outgoing.length))),
        outgoing.length ? outgoing.map((connection) => relationRow(connection, 'to')) : h('p', { className: 'av-af-none' }, tr('没有下游关系。','No downstream relationship.')),
        h('div', { className: 'av-af-sec' }, h('b', null, tr('深度分析','Deep analysis')), h('em', null, drill?.status === 'ready' ? tr('完成','Ready') : drillRunning ? tr('生成中','Running') : externalDrill ? tr('主架构已下钻','Drilled at top level') : '')),
        h('div', { className: 'av-af-prompt-row' },
          h('button', {
            className: 'av-af-prompt-btn',
            type: 'button',
            onClick: openDrillPrompt,
            title: tr('查看 / 调整下钻提示词', 'View / edit the drilldown prompt'),
            'aria-label': tr('查看 / 调整下钻提示词', 'View / edit the drilldown prompt'),
          }, h(SlidersMark, { size: 12 }), tr('提示词', 'Prompt')),
          selectedNode.kind === 'external' ? h('em', null, tr('外部系统需补充要求', 'External systems need extra context')) : null),
        drillSection) : null;

      const cardsBlock = h('div', { className: 'av-af-cards' },
        h('div', { className: 'av-af-rail-head' }, tr('关键要点','Key notes'), h('span', null, String(cards.length))),
        cards.length ? cards.map((card) => h('div', { className: 'av-af-card', key: card.title },
          h('h4', null, h('i', { style: { background: AF_DOT[card.dot] || '#8a8574' } }), card.title),
          h('ul', null, card.items.map((item, index) => h('li', { key: index }, item)))))
          : h('p', { className: 'av-af-none', style: { padding: '0 13px 12px' } }, tr('产物没有附带要点卡片。','No notes cards in this artifact.')));

      const processBlock = h(ArchifyProcess, { stages: artifact.stages || [], compact: true });

      const nodeIndex = h('div', null,
        h('div', { className: 'av-af-rail-head' }, tr('节点索引','Node index'), h('span', null, `${visibleNodes.length}/${nodes.length}`)),
        h('div', { className: 'av-af-index' }, visibleNodes.map((node) => h('button', {
          key: node.id,
          type: 'button',
          className: selected === node.id ? 'on' : '',
          onClick: () => { selectNode(node.id); centerNode(node.id); },
        }, h('i', { style: { background: afKind(node.kind).color } }), h('b', null, node.label), h('em', null, afKind(node.kind).label)))));

      const openArtifactInBrowser = async () => {
        if (!artifact.path || !projectId) return;
        setArtifactOpenBusy(true); setArtifactOpenError('');
        try {
          const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(projectId)}/artifacts/open`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ version: artifact.version }),
          });
          const data = await response.json().catch(() => null);
          if (!response.ok) {
            if (response.status === 404) throw new Error(tr('浏览器打开接口尚未加载，请重启 DSH 后再试。', 'The browser-open endpoint is not loaded yet; restart DSH and try again.'));
            throw new Error(data?.message || data?.error || tr('打开架构产物失败', 'Failed to open artifact'));
          }
        } catch (failure) {
          setArtifactOpenError(String(failure?.message || failure));
        } finally {
          setArtifactOpenBusy(false);
        }
      };

      const promptNode = drillPromptData?.node || selectedNode;
      const promptStats = drillPromptData?.stats || {};
      const promptPreview = drillPromptData?.previewUnavailable
        ? h('div', { className: 'av-drill-prompt-note' },
          tr('当前 Host 还没有加载提示词预览接口，重启 DSH 后可查看完整提示词；额外要求仍会用于本次下钻。', 'The running Host does not expose prompt preview yet; restart DSH to see the full prompt. Extra instructions still apply to this run.'))
        : drillPromptData
          ? h(React.Fragment, null,
            h('div', { className: 'av-drill-prompt-stats' },
              h('span', null, `${promptNode?.kind || 'component'} · ${promptNode?.label || ''}`),
              h('span', null, `${tr('文件', 'Files')} ${promptStats.files || 0}`),
              h('span', null, `${tr('接口', 'Endpoints')} ${promptStats.endpoints || 0}`),
              h('span', null, `${tr('配置', 'Configs')} ${promptStats.configs || 0}`),
              h('span', null, `${tr('源码片段', 'Sources')} ${promptStats.sources || 0}`),
              promptStats.truncated ? h('em', null, tr('已截断', 'truncated')) : null),
            promptNode?.kind === 'external' ? h('div', { className: 'av-drill-prompt-note' },
              tr('这是外部系统节点，没有本地源码。请在下方补充上下文或分析要求后再下钻，否则结果只能基于邻居关系推断。', 'This is an external system with no local source. Add context or instructions below before drilling; otherwise the result can only infer from neighbors.')) : null,
            h('details', { className: 'av-drill-prompt-system' },
              h('summary', null, tr('系统提示词（Archify 契约）', 'System prompt (Archify contract)')),
              h('pre', null, drillPromptData.system || '')),
            h('div', { className: 'av-drill-prompt-field' },
              h('span', null, tr('本次完整提示词（只读）', 'Full prompt for this run (read-only)')),
              h('pre', { className: 'av-drill-prompt-pre' }, drillPromptData.user || '')))
          : null;
      const drillPromptContent = drillPromptLoading
        ? h('div', { className: 'av-empty' }, tr('读取提示词…', 'Loading prompt…'))
        : drillPromptError
          ? h('div', { className: 'av-error' }, drillPromptError)
          : drillPromptData
            ? h(React.Fragment, null,
              promptPreview,
              h('label', { className: 'av-drill-prompt-field' },
                h('span', null, tr('额外要求', 'Extra instructions')),
                h('textarea', {
                  rows: 5,
                  value: drillPromptCustom,
                  placeholder: tr('例如：这是微信小程序 API，重点分析登录、支付回调与消息推送的依赖。', 'For example: this is the WeChat Mini Program API; focus on login, payment callbacks and message push.'),
                  onChange: (event) => { setDrillPromptCustom(event.target.value); if (drillPromptError) setDrillPromptError(''); },
                })),
              h('div', { className: 'av-drill-prompt-context' },
                h('span', null, tr('上下文范围', 'Context scope')),
                h('div', { className: 'av-segment' },
                  [['default', tr('扫描事实', 'Scan facts')], ['sources', tr('再加源码片段', 'Add source snippets')]].map(([value, label]) => h('button', {
                    key: value,
                    type: 'button',
                    className: drillPromptContextMode === value ? 'on' : '',
                    onClick: () => setDrillPromptContextMode(value),
                  }, label)))))
            : null;

      const drillPromptDialog = drillPromptOpen ? h('div', {
        className: 'av-folder-scrim',
        onMouseDown: (event) => { if (event.target === event.currentTarget) closeDrillPrompt(); },
      }, h('section', { className: 'av-drill-prompt-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': tr('下钻提示词', 'Drilldown prompt') },
        h('div', { className: 'av-drill-prompt-head' },
          h('div', null,
            h('div', { className: 'av-kicker' }, 'ARCHIFY · DRILLDOWN PROMPT'),
            h('h2', null, tr('下钻提示词', 'Drilldown prompt')),
            h('p', null, `${selectedNode?.label || selected || ''}${selectedNode ? ` · ${afKind(selectedNode.kind).label}` : ''}${artifact.version ? ` · ${artifact.version}` : ''}`)),
          h('button', { className: 'av-af-close', type: 'button', disabled: drillPromptSaving, onClick: closeDrillPrompt, title: tr('关闭', 'Close') }, '×')),
        h('div', { className: 'av-drill-prompt-body' }, drillPromptContent),
        h('div', { className: 'av-drill-prompt-foot' },
          h('span', null, tr('额外要求会按项目 / 版本 / 节点保存，下次下钻自动带出。', 'Extra instructions are saved per project, version and node.')),
          h('div', null,
            h('button', { className: 'av-btn', type: 'button', disabled: drillPromptSaving, onClick: closeDrillPrompt }, tr('取消', 'Cancel')),
            h('button', {
              className: 'av-btn primary',
              type: 'button',
              disabled: drillPromptSaving || drillPromptLoading || !drillPromptData || (promptNode?.kind === 'external' && !drillPromptCustom.trim()),
              onClick: confirmDrillPrompt,
            }, drillPromptSaving ? tr('处理中…', 'Working…') : drill?.status === 'ready' ? tr('保存并重新生成', 'Save & regenerate') : tr('保存并开始下钻', 'Save & start')))))) : null;

      return h(React.Fragment, null, h('div', { className: 'av-af' },
        h('div', { className: 'av-af-head' },
          h('div', { className: 'av-af-title' },
            h('div', { className: 'av-kicker' }, 'ARCHIFY · SYSTEM ATLAS'),
            h('h2', null, artifact.title),
            h('p', null, `${nodes.length} ${tr('个组件','components')} · ${connections.length} ${tr('条关系','relationships')}${artifact.quality ? ` · ${artifact.quality}` : ''}`),
            artifact.path ? h('div', { className: 'av-af-path', title: artifact.path }, h('span', null, tr('产物','Artifact')), h('code', null, artifact.path)) : null,
            artifact.warning ? h('div', { className: 'av-af-warning' }, artifact.warning) : null),
          h('div', { className: 'av-af-meta' },
            h('span', { className: 'av-af-version' }, `${artifact.version || ''} · ${artifact.status === 'ready' ? tr('已生成','Ready') : tr('状态未知','Unknown')}`),
            h('span', null, `${tr('产物时间','Artifact')} ${afMoment(artifact.generatedAt)}`),
            artifact.durationMs ? h('span', null, `${tr('耗时','Duration')} ${afDuration(artifact.durationMs)}`) : null,
            artifact.source ? h('span', null, artifact.source === 'scan-fallback' ? tr('来源 扫描回退','Source scan fallback') : artifact.source === 'reference-fallback' ? tr('来源 项目已有 Archify 图','Source project Archify reference') : artifact.source === 'archify+agent' ? tr('来源 Archify + Agent','Source Archify + agent') : tr('来源 Archify + 模型','Source Archify + model')) : null,
            artifact.model?.model ? h('span', null, `${tr('模型','Model')} ${artifact.model.model}`) : null,
            artifact.repository?.url ? h('a', { href: artifact.repository.url, target: '_blank', rel: 'noreferrer' }, artifact.repository.label || artifact.repository.url) : null,
            artifact.evidence?.referenceCount ? h('span', null, `${artifact.evidence.referenceCount} ${tr('处已验证源码引用','verified source references')}`) : null)),
        drillStack.length ? h('div', { className: 'av-drill-crumbs' },
          h('button', { type: 'button', onClick: () => popDrillTo(0), title: tr('返回系统总体架构','Back to system architecture') }, tr('系统架构','Architecture')),
          drillStack.map((frame, index) => h(React.Fragment, { key: `${frame.nodeId}-${index}` },
            h('i', null, '/'),
            index === drillStack.length - 1
              ? h('strong', null, frame.label)
              : h('button', { type: 'button', onClick: () => popDrillTo(index + 1) }, frame.label)))) : null,
        h('div', { className: 'av-af-toolbar' },
          h('div', { className: 'av-af-kinds' }, (view.legend || artifact.legend || []).map((item) => {
            const meta = afKind(item.kind);
            return h('button', { key: item.kind, type: 'button', className: `av-af-kind ${offKinds.has(item.kind) ? 'off' : ''}`, onClick: () => toggleKind(item.kind), 'aria-pressed': !offKinds.has(item.kind) },
              h('i', { style: { background: meta.color } }), item.label || meta.label, h('em', null, String(item.count)));
          })),
          h('button', { className: `av-af-method ${method.key}`, type: 'button', onClick: () => setMethodOpen(true), title: tr('查看本次扫描与生成方式', 'View how this scan was made'), 'aria-haspopup': 'dialog', 'aria-expanded': methodOpen ? 'true' : 'false' },
            h('i', null), h('span', null, method.label), h('em', null, tr('详情', 'Details'))),
          h('label', { className: 'av-af-search' }, '⌕', h('input', {
            value: query,
            onChange: (event) => setQuery(event.target.value),
            placeholder: tr('查找节点','Find node'),
            'aria-label': tr('查找节点','Find node'),
            onKeyDown: (event) => {
              if (event.key !== 'Enter') return;
              const first = visibleNodes[0];
              if (first) { selectNode(first.id); centerNode(first.id); }
            },
          })),
          h('div', { className: 'av-af-tools' },
            onRegenerate ? h('button', {
              type: 'button',
              onClick: () => onRegenerate(activeFrame ? { nodeId: activeFrame.nodeId, nodePath: drillStack.slice(0, -1).map((frame) => frame.nodeId), label: activeFrame.label } : null),
              disabled: busy,
              title: activeFrame ? `${tr('重新生成子架构', 'Regenerate sub-architecture')}：${activeFrame.label}` : tr('重新生成系统架构图', 'Regenerate architecture'),
              'aria-label': activeFrame ? `${tr('重新生成子架构', 'Regenerate sub-architecture')}：${activeFrame.label}` : tr('重新生成系统架构图', 'Regenerate architecture'),
            }, busy ? '…' : activeFrame ? tr('重新生成', 'Regenerate') : '↻') : null,
            h('button', { type: 'button', className: pathMode ? 'on' : '', onClick: togglePath, title: tr('追踪有向路径','Trace directed path'), 'aria-label': tr('追踪有向路径','Trace directed path') }, tr('路径','Path')),
            h('button', { type: 'button', onClick: () => applyZoom(zoom * 0.87), title: tr('缩小','Zoom out'), 'aria-label': tr('缩小','Zoom out') }, '−'),
            h('button', { type: 'button', className: 'av-af-zoom', onClick: resetView, title: tr('重置视图','Reset view'), 'aria-label': tr('重置视图','Reset view') }, `${Math.round(zoom * 100)}%`),
            h('button', { type: 'button', onClick: () => applyZoom(zoom * 1.15), title: tr('放大','Zoom in'), 'aria-label': tr('放大','Zoom in') }, '+'))),
        h('div', { className: 'av-af-body' },
          h('div', {
            className: `av-af-canvas ${dragging ? 'dragging' : ''}`,
            ref: canvasRef,
            tabIndex: 0,
            onPointerDown,
            onPointerMove,
            onPointerUp: endDrag,
            onPointerCancel: endDrag,
            onClick: handleClick,
            onKeyDown: handleKeyDown,
            onMouseOver: (event) => {
              const node = event.target.closest?.('[data-node-id]');
              setHovered(node ? node.getAttribute('data-node-id') : null);
            },
            onMouseLeave: () => setHovered(null),
          },
          h('div', { className: 'av-af-svg-host', ref: hostRef, dangerouslySetInnerHTML: { __html: view.svg || artifact.svg } }),
          pathMode ? h('div', { className: 'av-af-pathbar' },
            h('span', null, pathSummary),
            h('button', { type: 'button', onClick: () => { setPathFrom(''); setPathTo(''); } }, tr('清除','Clear'))) : null,
          h('div', { className: 'av-af-hint' }, tr('拖拽平移 · 点击节点查看来源','Drag to pan · click a node for sources'))),
          h('aside', { className: 'av-af-rail' }, selectedNode ? passport : cardsBlock, processBlock, nodeIndex)),
        h('div', { className: 'av-af-foot' },
          h('span', null, `${nodes.length} ${tr('个节点','nodes')} · ${connections.length} ${tr('条关系','relationships')} · ${artifact.evidence?.referenceCount || 0} ${tr('处源码引用','source refs')}${artifact.generatedAt ? ` · ${tr('产物','Artifact')} ${afMoment(artifact.generatedAt)}` : ''}${artifact.durationMs ? ` · ${tr('耗时','Duration')} ${afDuration(artifact.durationMs)}` : ''}${drillSummary.ready ? ` · ${drillSummary.ready} ${tr('个已下钻','drilled')}` : ''}${drillSummary.running ? ` · ${drillSummary.running} ${tr('个分析中','analyzing')}` : ''}${drillSummary.failed ? ` · ${drillSummary.failed} ${tr('个下钻中断','drilldown interrupted')}` : ''}`),
          h('div', { className: 'av-af-foot-right' },
            h('span', { className: 'av-af-artifact-path', title: artifact.path },
              h('em', null, tr('产物','Artifact')),
              h('code', null, artifact.path)),
            h('button', { className: 'av-af-browser', type: 'button', disabled: artifactOpenBusy, onClick: openArtifactInBrowser, title: artifactOpenBusy ? tr('打开中…','Opening…') : tr('用浏览器打开架构产物','Open architecture artifact in browser'), 'aria-label': tr('用浏览器打开架构产物','Open architecture artifact in browser') },
              h(ChromeMark, { size: 14 })),
            artifactOpenError ? h('span', { className: 'av-af-open-error' }, artifactOpenError) : null)),
        methodDialog, drillPromptDialog));
    }

    const EP_TOKEN_ZH = {
      get: '获取', list: '列表', page: '分页', query: '查询', search: '搜索', add: '新增', create: '创建',
      save: '保存', update: '更新', edit: '修改', delete: '删除', remove: '删除', export: '导出',
      import: '导入', upload: '上传', download: '下载', login: '登录', logout: '登出', register: '注册',
      reset: '重置', change: '修改', bind: '绑定', unbind: '解绑', send: '发送', verify: '验证',
      check: '检查', test: '测试', info: '信息', detail: '详情', status: '状态', enable: '启用',
      disable: '停用', refresh: '刷新', sync: '同步', preview: '预览', publish: '发布', cancel: '取消',
      close: '关闭', approve: '审批', reject: '驳回', assign: '分配', grant: '授权', copy: '复制',
      move: '移动', sort: '排序', count: '数量', stat: '统计', summary: '概览', overview: '概览',
      dashboard: '看板', workbench: '工作台', profile: '个人中心', avatar: '头像', password: '密码',
      passwd: '密码', sms: '短信', code: '验证码', social: '社交', tenant: '租户', client: '客户端',
      captcha: '验证码', email: '邮箱', phone: '手机号', mobile: '手机号', role: '角色', user: '用户',
      menu: '菜单', dept: '部门', post: '岗位', dict: '字典', data: '数据', config: '参数',
      setting: '设置', settings: '设置', notice: '公告', log: '日志', online: '在线', job: '任务',
      task: '任务', server: '服务', cache: '缓存', file: '文件', oss: '存储', order: '订单',
      product: '商品', pay: '支付', finance: '财务', logistics: '物流', mall: '商城', app: '应用',
      web: '网站', api: '接口', system: '系统', sys: '系统', monitor: '监控', tool: '工具',
      auth: '认证', workflow: '工作流', im: '即时通讯', message: '消息', chat: '聊天',
      notification: '通知', location: '定位', project: '项目', requirement: '需求', comment: '评论',
      history: '历史', record: '记录', report: '报表', home: '首页', index: '首页', route: '路由',
      router: '路由', permission: '权限', employee: '员工', staff: '员工', customer: '客户',
      inventory: '库存', stock: '库存', category: '分类', brand: '品牌', cart: '购物车',
      coupon: '优惠券', address: '地址', refund: '退款', contract: '合同', plan: '计划',
      alert: '告警', rule: '规则', template: '模板', tag: '标签', group: '分组', org: '组织',
      region: '区域', version: '版本', param: '参数', params: '参数', type: '类型', name: '名称',
      title: '标题', content: '内容', image: '图片', file: '文件', doc: '文档', folder: '文件夹',
      directory: '目录', path: '路径', url: '链接', token: '令牌', session: '会话', device: '设备',
      account: '账号', flow: '流程', node: '节点', instance: '实例', definition: '定义',
      deploy: '部署', form: '表单', field: '字段', table: '表格', database: '数据库', db: '数据库',
      redis: '缓存', kafka: '消息', queue: '队列', topic: '主题', gateway: '网关', service: '服务',
      cloud: '云', docker: '容器', git: '仓库', repo: '仓库', branch: '分支', commit: '提交',
      merge: '合并', release: '发布', issue: '问题', bug: '缺陷', sprint: '迭代', board: '看板',
      card: '卡片', member: '成员', invite: '邀请', join: '加入', leave: '离开', priority: '优先级',
      start: '开始', end: '结束', archive: '归档', restore: '恢复', backup: '备份',
      migration: '迁移', init: '初始化', install: '安装', upgrade: '升级', license: '授权',
      audit: '审计', gen: '生成', codegen: '代码生成', operlog: '操作日志', loginlog: '登录日志',
    };
    const EP_VERBS = new Set(['get', 'list', 'page', 'query', 'search', 'add', 'create', 'save', 'update', 'edit', 'delete', 'remove', 'export', 'import', 'upload', 'download', 'login', 'logout', 'register', 'reset', 'change', 'bind', 'unbind', 'send', 'verify', 'check', 'test', 'refresh', 'sync', 'preview', 'publish', 'cancel', 'close', 'approve', 'reject', 'assign', 'grant', 'copy', 'move', 'sort', 'count', 'stat', 'enable', 'disable', 'restore', 'archive', 'start', 'stop', 'run', 'gen']);
    const EP_MODULE_ZH = {
      auth: '认证', system: '系统管理', monitor: '系统监控', tool: '系统工具', im: '即时通讯',
      demo: '示例', workflow: '工作流', resource: '资源', codegen: '代码生成', common: '公共',
      app: '应用', web: '网站', admin: '管理端', api: '接口', user: '用户', role: '角色',
      menu: '菜单', dept: '部门', dict: '字典', config: '参数', notice: '公告', log: '日志',
      online: '在线用户', job: '定时任务', server: '服务监控', cache: '缓存', profile: '个人中心',
      tenant: '租户', client: '客户端', social: '社交登录', oss: '文件存储', file: '文件',
      order: '订单', product: '商品', pay: '支付', finance: '财务', logistics: '物流',
    };
    const epWords = (value) => String(value || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_\-./]+/g, ' ').split(/\s+/).filter(Boolean);
    const epLookup = (word) => EP_TOKEN_ZH[word.toLowerCase()] || EP_TOKEN_ZH[word.toLowerCase().replace(/s$/, '')] || '';
    const epTranslate = (value) => {
      const words = epWords(value);
      if (!words.length) return '';
      const out = words.map(epLookup);
      return out.every(Boolean) ? out.join('') : '';
    };
    const epHumanize = (value) => epWords(value).map((word) => word.toLowerCase()).join(' ') || String(value || '');
    const epNameFromPath = (pathValue) => {
      const parts = String(pathValue || '').split('/').filter(Boolean).filter((part) => !/^(api|rest|app|v\d+)$/i.test(part) && !/^\d+$/.test(part));
      if (!parts.length) return '';
      const last = parts[parts.length - 1];
      const previous = parts[parts.length - 2] || '';
      const words = epWords(last);
      if (words.length === 1 && EP_VERBS.has(words[0].toLowerCase())) {
        const noun = epTranslate(previous);
        const verb = epTranslate(words[0]);
        return verb ? (noun && noun !== verb ? `${noun}${verb}` : verb) : '';
      }
      return epTranslate(last);
    };
    const epModuleMeta = (endpoint) => {
      if (endpoint.module) return { code: endpoint.module, label: endpoint.moduleLabel || endpoint.module };
      const parts = String(endpoint.path || '').split('/').filter(Boolean).filter((part) => !/^(api|rest|app|v\d+)$/i.test(part) && !/^\d+$/.test(part));
      const key = parts[0] || 'root';
      return { code: key, label: EP_MODULE_ZH[key.toLowerCase()] || epTranslate(key) || epHumanize(key) };
    };
    const epDisplayName = (endpoint) => endpoint.name || epNameFromPath(endpoint.path) || epTranslate(endpoint.path) || endpoint.path;

    function EndpointsPanel({ endpoints, version }) {
      const [query, setQuery] = useState('');
      const [methods, setMethods] = useState(() => new Set());
      const [publicOnly, setPublicOnly] = useState(false);
      const [openKeys, setOpenKeys] = useState(() => new Set());
      const [copied, setCopied] = useState('');
      const searchRef = useRef(null);

      const groups = useMemo(() => {
        const map = new Map();
        for (const endpoint of endpoints) {
          const meta = epModuleMeta(endpoint);
          const key = `${endpoint.service || ''}::${meta.code}`;
          let group = map.get(key);
          if (!group) {
            group = { key, code: meta.code, label: meta.label, service: endpoint.service || '—', rows: [] };
            map.set(key, group);
          }
          group.rows.push(endpoint);
        }
        const list = [...map.values()];
        for (const group of list) {
          group.rows.sort((left, right) => String(left.path).localeCompare(String(right.path)));
          group.methods = group.rows.reduce((acc, row) => { acc[row.method] = (acc[row.method] || 0) + 1; return acc; }, {});
        }
        list.sort((left, right) => right.rows.length - left.rows.length || left.label.localeCompare(right.label));
        return list;
      }, [endpoints]);

      const methodCounts = useMemo(() => endpoints.reduce((acc, row) => { acc[row.method] = (acc[row.method] || 0) + 1; return acc; }, {}), [endpoints]);
      const publicCount = useMemo(() => endpoints.filter((row) => row.auth === '公开').length, [endpoints]);

      const signature = `${version || ''}:${endpoints.length}`;
      useEffect(() => {
        const initial = endpoints.length > 0 && endpoints.length <= 250;
        setOpenKeys(initial ? new Set(groups.map((group) => group.key)) : new Set());
      }, [signature]);

      useEffect(() => {
        const onKeyDown = (event) => {
          if (event.key !== '/' || event.defaultPrevented) return;
          const target = event.target;
          if (target && /^(input|textarea|select)$/i.test(target.tagName || '')) return;
          event.preventDefault();
          searchRef.current?.focus();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
      }, []);

      const visibleGroups = useMemo(() => {
        const text = query.trim().toLowerCase();
        return groups.map((group) => {
          const rows = group.rows.filter((row) => {
            if (methods.size && !methods.has(row.method)) return false;
            if (publicOnly && row.auth !== '公开') return false;
            if (!text) return true;
            return `${epDisplayName(row)} ${row.path} ${row.service || ''} ${group.label} ${group.code}`.toLowerCase().includes(text);
          });
          if (!rows.length) return null;
          return { ...group, rows, methods: rows.reduce((acc, row) => { acc[row.method] = (acc[row.method] || 0) + 1; return acc; }, {}) };
        }).filter(Boolean);
      }, [groups, query, methods, publicOnly]);

      const visibleCount = visibleGroups.reduce((sum, group) => sum + group.rows.length, 0);
      const searching = Boolean(query.trim());
      const isOpen = (key) => searching || openKeys.has(key);
      const methodSummary = (counts) => ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'].filter((method) => counts[method]).map((method) => `${method} ${counts[method]}`).join(' · ');

      const toggleGroup = (key) => setOpenKeys((current) => {
        const next = new Set(current);
        if (next.has(key)) next.delete(key); else next.add(key);
        return next;
      });
      const toggleMethod = (method) => setMethods((current) => {
        const next = new Set(current);
        if (next.has(method)) next.delete(method); else next.add(method);
        return next;
      });
      const copyPath = async (row) => {
        const key = `${row.method} ${row.path}`;
        try {
          await navigator.clipboard.writeText(row.path);
          setCopied(key);
          window.setTimeout(() => setCopied((current) => current === key ? '' : current), 1200);
        } catch { /* clipboard unavailable */ }
      };

      const renderRow = (row) => {
        const key = `${row.method} ${row.path}`;
        return h('div', { className: 'av-ep-row', key, title: row.file ? `${row.file}${row.line ? `:${row.line}` : ''}` : undefined },
          h('span', { className: `av-method ${row.method}` }, row.method),
          h('div', { className: 'av-ep-main' },
            h('b', null, epDisplayName(row)),
            h('code', null, row.path)),
          h('span', { className: `av-ep-auth ${row.auth === '公开' ? 'pub' : ''}` }, row.auth || '—'),
          h('button', { className: 'av-ep-copy', type: 'button', title: tr('复制路径', 'Copy path'), onClick: () => copyPath(row) }, copied === key ? '✓' : '⧉'));
      };

      return h('div', { className: 'av-section av-ep' },
        h('div', { className: 'av-section-head' }, tr('接口清单', 'Endpoints'), h('span', null, `${endpoints.length} ${tr('个接口', 'endpoints')} · ${groups.length} ${tr('个模块', 'modules')}`)),
        h('div', { className: 'av-ep-summary' },
          h('span', null, h('b', null, String(endpoints.length)), tr('个接口', 'endpoints')),
          h('span', null, h('b', null, String(groups.length)), tr('个模块', 'modules')),
          h('span', { className: 'pub' }, h('b', null, String(publicCount)), tr('个公开', 'public')),
          h('span', null, methodSummary(methodCounts) || '—')),
        h('div', { className: 'av-ep-toolbar' },
          h('label', { className: 'av-ep-search' }, '⌕', h('input', {
            ref: searchRef,
            value: query,
            onChange: (event) => setQuery(event.target.value),
            placeholder: tr('搜索名称、路径、模块或服务（按 / 聚焦）', 'Search name, path, module or service (press /)'),
            'aria-label': tr('搜索接口', 'Search endpoints'),
          })),
          h('div', { className: 'av-ep-methods' },
            h('button', { type: 'button', onClick: () => setMethods(new Set()) }, tr('全部方法', 'All methods')),
            ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'].filter((method) => methodCounts[method]).map((method) => h('button', {
              key: method, type: 'button', className: methods.has(method) ? 'on' : '', 'aria-pressed': methods.has(method), onClick: () => toggleMethod(method),
            }, `${method} ${methodCounts[method]}`))),
          h('button', { type: 'button', className: `av-ep-public ${publicOnly ? 'on' : ''}`, 'aria-pressed': publicOnly, onClick: () => setPublicOnly((current) => !current) }, tr('只看公开', 'Public only')),
          h('div', { className: 'av-ep-actions' },
            h('button', { type: 'button', onClick: () => setOpenKeys(new Set(visibleGroups.map((group) => group.key))) }, tr('全部展开', 'Expand all')),
            h('button', { type: 'button', onClick: () => setOpenKeys(new Set()) }, tr('全部收起', 'Collapse all')))),
        !endpoints.length
          ? h('div', { className: 'av-ep-empty' }, tr('当前快照没有接口 payload', 'No endpoint payload in this snapshot'))
          : !visibleGroups.length
            ? h('div', { className: 'av-ep-empty' }, tr('没有匹配的接口，换个关键词或清除筛选。', 'No matching endpoints. Try another keyword.'))
            : visibleGroups.map((group) => {
              const open = isOpen(group.key);
              return h('section', { className: `av-ep-group ${open ? 'open' : ''}`, key: group.key },
                h('button', { className: 'av-ep-group-head', type: 'button', 'aria-expanded': open, onClick: () => toggleGroup(group.key) },
                  h('span', { className: 'av-ep-caret' }, open ? '▾' : '▸'),
                  h('span', { className: 'av-ep-group-title' },
                    h('span', { className: 'av-ep-group-label' }, group.label),
                    h('code', { className: 'av-ep-group-code' }, `(${group.code})`)),
                  h('span', { className: 'av-ep-group-service' }, group.service),
                  h('span', { className: 'av-ep-group-methods' }, methodSummary(group.methods)),
                  h('span', { className: 'av-ep-group-count' }, String(group.rows.length))),
                open ? h('div', { className: 'av-ep-rows' }, group.rows.map(renderRow)) : null);
            }),
        h('div', { className: 'av-ep-foot' },
          h('span', null, `${tr('已显示', 'Showing')} ${visibleCount} / ${endpoints.length} ${tr('个接口', 'endpoints')} · ${visibleGroups.length} / ${groups.length} ${tr('个模块', 'modules')}`),
          h('span', null, tr('点击模块名展开；按 / 快速搜索', 'Click a module to expand; press / to search'))));
    }

    const CURRENT_CSS = `
      .av-pd-current {
        fill: none;
        stroke: #2f7f8f;
        stroke-width: 2;
        stroke-linecap: round;
        stroke-dasharray: 10 90;
        pathLength: 100;
        opacity: .85;
        pointer-events: none;
        filter: drop-shadow(0 0 3px rgba(47, 127, 143, .55));
        animation: av-pd-current-flow 1.7s linear infinite;
      }
      @keyframes av-pd-current-flow {
        from { stroke-dashoffset: 100; }
        to { stroke-dashoffset: 0; }
      }
      @media (prefers-reduced-motion: reduce) {
        .av-pd-current { animation: none; stroke-dasharray: 0; opacity: 0; }
      }
    `;

    function ProcessDiagram({ diagram, artifact, onOpenArtifact, controlsRef, onZoomChange }) {
      const [zoom, setZoom] = useState(1);
      const [pan, setPan] = useState({ x: 0, y: 0 });
      const [selected, setSelected] = useState(null);
      const [hiddenKinds, setHiddenKinds] = useState(() => new Set());
      const [renderError, setRenderError] = useState('');
      const viewportRef = useRef(null);
      const hostRef = useRef(null);
      const dragRef = useRef(null);
      const nodeById = useMemo(() => new Map((diagram.nodes || []).map((node) => [node.id, node])), [diagram.nodes]);
      const kindLabel = (kind) => ({
        frontend: tr('用户界面', 'Frontend'),
        backend: tr('后端服务', 'Backend'),
        database: tr('数据存储', 'Database'),
        security: tr('安全权限', 'Security'),
        messagebus: tr('消息通道', 'Message bus'),
        cloud: tr('云服务', 'Cloud'),
        external: tr('外部系统', 'External'),
      }[kind] || kind || tr('节点', 'Node'));

      // Refuse to mount a broken/huge artifact: injecting an invalid SVG can
      // freeze the renderer (and the whole app).
      const styleBytes = (diagram.styles || []).reduce((total, css) => total + css.length, 0);
      const diagramTooBig = (diagram.svg || '').length > 2_000_000
        || styleBytes > 1_500_000
        || (diagram.nodes || []).length > 400;

      const fitPage = () => {
        const viewport = viewportRef.current;
        if (!viewport || !diagram.width || !diagram.height) return;
        const rect = viewport.getBoundingClientRect();
        const availableHeight = Math.max(320, window.innerHeight - rect.top - 120);
        const byWidth = (viewport.clientWidth - 8) / diagram.width;
        const byHeight = availableHeight / diagram.height;
        // Fit the page, never upscale: a 900px diagram should not blow up to
        // 170% just because the window is wide.
        const next = Math.max(0.35, Math.min(1, Math.round(Math.min(byWidth, byHeight) * 100) / 100));
        setZoom(next);
        setPan({ x: 0, y: 0 });
      };
      // Opens at 100%; the toolbar zoom group can fit the page on demand.
      useEffect(() => {
        setZoom(1);
        setPan({ x: 0, y: 0 });
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [diagram.width, diagram.height, diagram.svg, diagramTooBig]);

      useEffect(() => {
        const host = hostRef.current;
        if (!host || !diagram.svg) return;
        const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' });
        const styles = (diagram.styles || []).join('\n');
        if (diagramTooBig) return;
        try {
          shadow.innerHTML = `<style>${styles}</style>`
            + '<style>svg{display:block;width:100%;height:100%}</style>'
            + `<style>${CURRENT_CSS}</style>`
            + `<div data-theme="light" class="av-pd-shadow-body">${diagram.svg}</div>`;
          // The delivered HTML runs a JS motion layer; without it the wires are
          // static, so pulse a thin glow along every authored edge instead.
          for (const path of shadow.querySelectorAll('path[data-edge-from]')) {
            const pulse = path.cloneNode(false);
            pulse.removeAttribute('marker-end');
            pulse.removeAttribute('marker-start');
            pulse.removeAttribute('id');
            pulse.setAttribute('class', `${path.getAttribute('class') || ''} av-pd-current`);
            path.parentNode?.insertBefore(pulse, path.nextSibling);
          }
        } catch (error) {
          setRenderError(String(error?.message || error));
        }
      }, [diagram]);

      const neighbors = useMemo(() => {
        const set = new Set();
        if (!selected) return set;
        for (const edge of diagram.edges || []) {
          if (edge.from === selected) set.add(edge.to);
          if (edge.to === selected) set.add(edge.from);
        }
        return set;
      }, [diagram.edges, selected]);

      useEffect(() => {
        const host = hostRef.current;
        const root = host?.shadowRoot || host;
        if (!root) return;
        for (const element of root.querySelectorAll('[data-node-id]')) {
          const id = element.getAttribute('data-node-id');
          const kind = element.getAttribute('data-node-kind') || nodeById.get(id)?.kind || '';
          const hidden = hiddenKinds.has(kind);
          const near = Boolean(selected) && neighbors.has(id);
          element.classList.toggle('av-pd-dim', hidden || (Boolean(selected) && id !== selected && !near));
          element.classList.toggle('av-pd-hot', id === selected);
        }
        for (const element of root.querySelectorAll('[data-edge-from]')) {
          const from = element.getAttribute('data-edge-from');
          const to = element.getAttribute('data-edge-to');
          const kindFrom = nodeById.get(from)?.kind || '';
          const kindTo = nodeById.get(to)?.kind || '';
          const hidden = hiddenKinds.has(kindFrom) || hiddenKinds.has(kindTo);
          const incident = Boolean(selected) && (from === selected || to === selected);
          element.classList.toggle('av-pd-edge-dim', hidden || (Boolean(selected) && !incident));
          element.classList.toggle('av-pd-edge-hot', incident);
        }
      }, [selected, hiddenKinds, neighbors, nodeById, diagram.svg]);

      useEffect(() => {
        const move = (event) => {
          const drag = dragRef.current;
          if (!drag) return;
          setPan({ x: drag.pan.x + (event.clientX - drag.x), y: drag.pan.y + (event.clientY - drag.y) });
        };
        const up = () => { dragRef.current = null; };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
        return () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
      }, []);

      const zoomBy = (delta) => setZoom((value) => Math.max(0.35, Math.min(2.5, Math.round((value + delta) * 100) / 100)));
      if (controlsRef) controlsRef.current = { fitPage, zoomBy, setZoom };
      useEffect(() => {
        onZoomChange?.(zoom);
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [zoom]);

      const selectedNode = selected ? nodeById.get(selected) || null : null;
      if (diagramTooBig || renderError) {
        return h('div', { className: 'av-pc-empty' },
          h('p', null, renderError
            ? tr(`原生图渲染失败：${renderError}`, `Could not render the native diagram: ${renderError}`)
            : tr(`原生图超出可渲染范围，已停止渲染（${Math.round((diagram.svg || '').length / 1024)} KB · ${(diagram.nodes || []).length} 节点）`, `The native diagram is too large to render (${Math.round((diagram.svg || '').length / 1024)} KB · ${(diagram.nodes || []).length} nodes).`)),
          h('p', null, tr('产物可能在生成时损坏，点「重新生成」重试。', 'The artifact may be corrupt; try 重新生成.')));
      }
      return h('div', { className: 'av-pd' },
        h('div', {
          className: 'av-pd-viewport',
          ref: viewportRef,
          onClick: (event) => {
            const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
            const hit = path.map((node) => node?.getAttribute?.('data-node-id')).find(Boolean);
            setSelected(hit || null);
          },
          onMouseDown: (event) => {
            if (event.button !== 0) return;
            dragRef.current = { x: event.clientX, y: event.clientY, pan };
          },
          onWheel: (event) => {
            if (!event.altKey && !event.ctrlKey && !event.metaKey) return;
            event.preventDefault();
            setZoom((value) => Math.max(0.35, Math.min(2.5, Math.round((value + (event.deltaY < 0 ? 0.08 : -0.08)) * 100) / 100)));
          },
        },
        h('div', { className: 'av-pd-canvas', style: { height: `${Math.round((diagram.height || 600) * zoom) + 8}px`, maxHeight: 'calc(100vh - 40px)', overflow: 'auto' } },
          h('div', {
            className: 'av-pd-svg-host',
            ref: hostRef,
            'data-diagram': diagram.svg ? 'ready' : 'empty',
            'data-nodes': String((diagram.nodes || []).length),
            style: {
              width: `${diagram.width || 800}px`,
              height: `${diagram.height || 600}px`,
              transform: `scale(${zoom}) translate(${pan.x / zoom}px, ${pan.y / zoom}px)`,
            },
          }))),
        h('div', { className: 'av-pd-foot' },
          (diagram.legend || []).length ? h('div', { className: 'av-pd-legend' },
            diagram.legend.map((item) => h('button', {
              key: item.kind,
              type: 'button',
              className: `av-pd-legend-item ${hiddenKinds.has(item.kind) ? 'off' : ''}`,
              onClick: () => setHiddenKinds((current) => {
                const next = new Set(current);
                if (next.has(item.kind)) next.delete(item.kind); else next.add(item.kind);
                return next;
              }),
            }, h('i', { className: `av-pc-legend-dot kind-${item.kind}` }), `${item.label || kindLabel(item.kind)} ${item.count}`))) : h('span'),
          artifact ? h('div', { className: 'av-pc-artifact-inline', title: artifact },
            h('span', { className: 'av-pc-artifact-label' }, tr('产物', 'Artifact')),
            h('code', null, artifact),
            h('button', {
              className: 'av-pc-artifact-open',
              type: 'button',
              title: tr('用 Chrome 打开 Archify 产物', 'Open the Archify artifact in Chrome'),
              'aria-label': tr('用 Chrome 打开 Archify 产物', 'Open the Archify artifact in Chrome'),
              onClick: onOpenArtifact,
            }, h(ChromeMark, { size: 13 }))) : null),
        selectedNode ? h('div', { className: 'av-pd-detail' },
          h('div', { className: 'av-pd-detail-head' },
            h('b', null, selectedNode.label),
            h('button', { type: 'button', title: tr('关闭', 'Close'), onClick: () => setSelected(null) }, '×')),
          selectedNode.sublabel ? h('p', null, selectedNode.sublabel) : null,
          h('div', { className: 'av-pd-detail-meta' }, `${kindLabel(selectedNode.kind)}${selectedNode.tag ? ` · ${selectedNode.tag}` : ''}`)) : null);
    }

    function ProcessPanel({ project, modelSelection, options }) {
      const base = `/arcvista/api/projects/${encodeURIComponent(project.id)}/process`;
      const [overview, setOverview] = useState(null);
      const [loading, setLoading] = useState(true);
      const [error, setError] = useState('');
      const [notice, setNotice] = useState('');
      const [addOpen, setAddOpen] = useState(false);
      const [addDraft, setAddDraft] = useState({ name: '', domain: '', summary: '' });
      const [addBusy, setAddBusy] = useState(false);
      const [addError, setAddError] = useState('');
      const [currentId, setCurrentId] = useState(null);
      const [detail, setDetail] = useState(null);
      const [detailLoading, setDetailLoading] = useState(false);
      const [confirmRegen, setConfirmRegen] = useState(false);
      const [deleteTarget, setDeleteTarget] = useState(null);
      const [diagramZoom, setDiagramZoom] = useState(1);
      const diagramControls = useRef(null);
      const [deleteBusy, setDeleteBusy] = useState(false);
      const [diagram, setDiagram] = useState(null);
      const [diagramState, setDiagramState] = useState('idle');
      const [diagramToken, setDiagramToken] = useState(0);
      const diagramCache = useRef(new Map());

      const previousIdentify = useRef(null);

      const postJson = async (url, body = {}, method = 'POST') => {
        const response = await fetchWithTimeout(url, {
          method,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.message || data.error || `HTTP ${response.status}`);
        return data;
      };

      const loadOverview = async ({ silent = false } = {}) => {
        if (!silent) setLoading(true);
        try {
          const response = await fetchWithTimeout(base, { cache: 'no-store' });
          const data = await response.json();
          if (!response.ok) throw new Error(data.message || '读取业务流程失败');
          setOverview(data);
          setError('');
          return data;
        } catch (failure) {
          setError(String(failure.message || failure));
          return null;
        } finally {
          if (!silent) setLoading(false);
        }
      };

      const loadDetail = async (id) => {
        setDetailLoading(true);
        try {
          const response = await fetchWithTimeout(`${base}/businesses/${encodeURIComponent(id)}`, { cache: 'no-store' });
          const data = await response.json();
          if (!response.ok) throw new Error(data.message || '读取流程图失败');
          setDetail(data);
        } catch (failure) {
          setError(String(failure.message || failure));
        } finally {
          setDetailLoading(false);
        }
      };

      useEffect(() => { loadOverview(); }, [project.id]);

      useEffect(() => {
        if (!currentId) { setDetail(null); setDiagram(null); setDiagramState('idle'); return; }
        loadDetail(currentId);
      }, [currentId]);

      useEffect(() => {
        if (!currentId || !detail?.business?.flow?.artifact) {
          setDiagram(null);
          setDiagramState('idle');
          return undefined;
        }
        const revision = detail?.business?.flow?.revision ?? 0;
        const key = `${currentId}:${revision}`;
        const cached = diagramCache.current.get(key);
        if (cached) {
          setDiagram(cached);
          setDiagramState('ready');
          return undefined;
        }
        let alive = true;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        setDiagramState('loading');
        fetch(`${base}/businesses/${encodeURIComponent(currentId)}/diagram`, { signal: controller.signal })
          .then((response) => response.json())
          .then((data) => {
            if (!alive) return;
            const next = data?.diagram || null;
            if (next?.available) diagramCache.current.set(key, next);
            setDiagram(next?.available ? next : null);
            setDiagramState(next?.available ? 'ready' : (next?.error || 'missing'));
          })
          .catch((error) => {
            if (!alive || error?.name === 'AbortError') return;
            setDiagram(null);
            setDiagramState('failed');
          })
          .finally(() => clearTimeout(timer));
        return () => {
          alive = false;
          controller.abort();
          clearTimeout(timer);
        };
      }, [base, currentId, diagramToken, detail?.business?.flow?.artifact, detail?.business?.flow?.revision]);

      const identifyStatus = overview?.identify?.status;
      useEffect(() => {
        if (identifyStatus !== 'queued' && identifyStatus !== 'running') return undefined;
        const timer = setInterval(() => loadOverview({ silent: true }), 1500);
        return () => clearInterval(timer);
      }, [identifyStatus, project.id]);

      useEffect(() => {
        const status = overview?.identify?.status;
        const previous = previousIdentify.current;
        if ((previous === 'queued' || previous === 'running') && status === 'ready') {
          const count = (overview?.candidates || []).filter((item) => item.state === 'new').length;
          setNotice(count
            ? tr(`识别完成：发现 ${count} 个可流程化的业务域。`, `Identification finished: ${count} candidate domain(s).`)
            : tr('识别完成，没有发现新的候选业务。', 'Identification finished with no new candidates.'));
        }
        if ((previous === 'queued' || previous === 'running') && status === 'failed') {
          setNotice(tr(`识别失败：${overview?.identify?.error || '未知错误'}`, `Identification failed: ${overview?.identify?.error || 'unknown error'}`));
        }
        previousIdentify.current = status;
      }, [overview?.identify?.status]);

      const generationStatus = detail?.generation?.status;
      useEffect(() => {
        if (!currentId || (generationStatus !== 'queued' && generationStatus !== 'running')) return undefined;
        const timer = setInterval(async () => {
          try {
            const response = await fetch(`${base}/businesses/${encodeURIComponent(currentId)}/generate`, { cache: 'no-store' });
            const data = await response.json();
            if (!data?.job) return;
            setDetail((current) => (current ? { ...current, generation: data.job } : current));
            if (['ready', 'failed', 'interrupted'].includes(data.job.status)) {
              clearInterval(timer);
              loadDetail(currentId);
              loadOverview({ silent: true });
            }
          } catch {
            // The next tick retries; a transient read must not kill the poller.
          }
        }, 1200);
        return () => clearInterval(timer);
      }, [generationStatus, currentId]);

      const startIdentify = async () => {
        setNotice('');
        setError('');
        try {
          await postJson(`${base}/identify`, {
            modelSelection,
            maxTokens: options?.modelMaxTokens,
            modelTimeoutMs: options?.modelTimeoutMs,
          });
          await loadOverview({ silent: true });
        } catch (failure) {
          setError(String(failure.message || failure));
        }
      };

      const adopt = async (key, generate) => {
        setError('');
        try {
          const data = await postJson(`${base}/candidates/${encodeURIComponent(key)}/adopt`, { generate });
          await loadOverview({ silent: true });
          setCurrentId(data.business.id);
        } catch (failure) {
          setError(String(failure.message || failure));
        }
      };

      const dismiss = async (key) => {
        try {
          await postJson(`${base}/candidates/${encodeURIComponent(key)}/dismiss`, {});
          await loadOverview({ silent: true });
        } catch (failure) {
          setError(String(failure.message || failure));
        }
      };

      const submitAdd = async () => {
        setAddBusy(true);
        setAddError('');
        try {
          const domainPaths = addDraft.domain.split(/[\n,]/).map((value) => value.trim()).filter(Boolean);
          const data = await postJson(`${base}/businesses`, {
            name: addDraft.name.trim(),
            summary: addDraft.summary.trim(),
            domainPaths,
            generate: true,
          });
          setAddOpen(false);
          setAddDraft({ name: '', domain: '', summary: '' });
          await loadOverview({ silent: true });
          setCurrentId(data.business.id);
        } catch (failure) {
          setAddError(String(failure.message || failure));
        } finally {
          setAddBusy(false);
        }
      };

      const graph = detail?.business?.graph || { nodes: [], edges: [] };
      const generation = detail?.generation || null;
      const generating = Boolean(generation && (generation.status === 'queued' || generation.status === 'running'));
      const businesses = overview?.businesses || [];
      const candidates = (overview?.candidates || []).filter((item) => item.state === 'new');
      const identify = overview?.identify || null;
      const identifyRunning = Boolean(identify && (identify.status === 'queued' || identify.status === 'running'));
      const kpi = (label, value) => h('div', { className: 'av-pc-kpi' }, h('b', null, String(value)), h('span', null, label));
      const identifyBanner = identifyRunning ? h('div', { className: 'av-pc-banner' },
        h('span', { className: 'av-analysis-dot' }),
        h('b', null, identify.status === 'queued' ? tr('排队识别业务域', 'Queued') : tr('正在识别可流程化业务', 'Identifying domains')),
        h('em', null, `${Math.max(0, Math.min(100, Number(identify.progress) || 0))}%`)) : null;
      const generationBanner = generating ? h('div', { className: 'av-pc-banner' },
        h('span', { className: 'av-analysis-dot' }),
        h('b', null, generation.stageLabel || generation.stage || tr('正在生成流程图', 'Generating flow')),
        h('em', null, `${Math.max(0, Math.min(100, Number(generation.progress) || 0))}%`)) : null;
      const generatorLabel = (value) => {
        if (value === 'archify') return tr('Archify 生成', 'Archify generated');
        if (value === 'manual') return tr('手动编辑', 'Edited manually');
        return tr('模型直出', 'Direct model');
      };
      const flowStatusLabel = (status) => ({
        idle: tr('未生成', 'Not generated'),
        queued: tr('排队中', 'Queued'),
        running: tr('生成中', 'Generating'),
        ready: tr('已就绪', 'Ready'),
        failed: tr('生成失败', 'Failed'),
        interrupted: tr('已中断', 'Interrupted'),
      }[status] || String(status || ''));

      const regenerate = async () => {
        setConfirmRegen(false);
        try {
          const data = await postJson(`${base}/businesses/${encodeURIComponent(currentId)}/generate`, {
            modelSelection,
            maxTokens: options?.modelMaxTokens,
            modelTimeoutMs: options?.modelTimeoutMs,
            contextMode: 'facts',
          });
          if (data.job) setDetail((current) => (current ? { ...current, generation: data.job } : current));
          else await loadDetail(currentId);
        } catch (failure) {
          setError(String(failure.message || failure));
        }
      };

      const deleteBusiness = async () => {
        const target = deleteTarget;
        if (!target || deleteBusy) return;
        setDeleteBusy(true);
        setError('');
        try {
          await postJson(`${base}/businesses/${encodeURIComponent(target.id)}`, {}, 'DELETE');
          setDeleteTarget(null);
          if (currentId === target.id) { setCurrentId(null); setDetail(null); }
          setNotice(tr(`已删除业务「${target.name}」及其产物。`, `Deleted "${target.name}" and its artifact.`));
          await loadOverview({ silent: true });
        } catch (failure) {
          setError(String(failure?.message || failure));
        } finally {
          setDeleteBusy(false);
        }
      };

      // Opens the Archify-rendered workflow HTML with the system browser.
      const openArtifact = async () => {
        if (!currentId) return;
        try {
          const response = await fetch(`${base}/businesses/${encodeURIComponent(currentId)}/open`, { method: 'POST' });
          const data = await response.json().catch(() => ({}));
          if (!response.ok || !data.ok) throw new Error(data.message || tr('打开失败', 'Could not open the artifact'));
        } catch (failure) {
          setError(String(failure.message || failure));
        }
      };

      const addDialog = addOpen ? h('div', {
        className: 'av-import-scrim',
        onMouseDown: (event) => { if (event.target === event.currentTarget && !addBusy) setAddOpen(false); },
      },
        h('section', { className: 'av-pc-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': tr('添加业务', 'Add business') },
          h('div', { className: 'av-pc-dialog-head' },
            h('div', { className: 'av-kicker' }, 'ARCVISTA · PROCESS'),
            h('h2', null, tr('添加业务', 'Add business')),
            h('p', null, tr('输入业务名称；关键领域目录用来让模型只在这些代码里找依据。', 'Name the business; key directories scope where the model looks for evidence.'))),
          h('div', { className: 'av-pc-dialog-body' },
            h('label', { className: 'av-pc-field' },
              h('span', null, `${tr('业务名称', 'Business name')} *`),
              h('input', {
                value: addDraft.name,
                maxLength: 60,
                autoFocus: true,
                placeholder: tr('例如：订单', 'e.g. Orders'),
                onChange: (event) => setAddDraft((draft) => ({ ...draft, name: event.target.value })),
              })),
            h('label', { className: 'av-pc-field' },
              h('span', null, tr('关键领域目录（可选）', 'Key domain directories (optional)')),
              h('textarea', {
                rows: 3,
                value: addDraft.domain,
                placeholder: 'src/main/java/com/shop/order',
                onChange: (event) => setAddDraft((draft) => ({ ...draft, domain: event.target.value })),
              }),
              h('small', null, tr('一行一个相对路径；不填则在全项目范围内找。', 'One relative path per line; leave empty to search the whole project.'))),
            h('label', { className: 'av-pc-field' },
              h('span', null, tr('业务说明（可选）', 'Description (optional)')),
              h('textarea', {
                rows: 2,
                value: addDraft.summary,
                onChange: (event) => setAddDraft((draft) => ({ ...draft, summary: event.target.value })),
              })),
            addError ? h('div', { className: 'av-error' }, addError) : null),
          h('div', { className: 'av-pc-dialog-foot' },
            h('span', null, tr('添加后立即生成流程图。', 'The flow is generated right after adding.')),
            h('div', null,
              h('button', { className: 'av-btn', type: 'button', disabled: addBusy, onClick: () => setAddOpen(false) }, tr('取消', 'Cancel')),
              h('button', { className: 'av-btn primary', type: 'button', disabled: addBusy || !addDraft.name.trim(), onClick: submitAdd }, addBusy ? tr('添加中…', 'Adding…') : tr('添加并生成', 'Add & generate')))))) : null;

      const confirmRegenDialog = h(ConfirmDialog, {
        open: confirmRegen,
        title: tr('重新生成流程图？', 'Regenerate the flow?'),
        message: tr('Archify 会重新编排节点与连线，当前图形会被替换。', 'Archify re-authors the nodes and connections; the current diagram is replaced.'),
        confirmLabel: tr('重新生成', 'Regenerate'),
        onConfirm: regenerate,
        onCancel: () => setConfirmRegen(false),
      });

      if (!currentId) {
        if (loading && !overview) return h('div', { className: 'av-loading' }, tr('读取业务流程…', 'Loading business process…'));
        const enabled = overview ? overview.enabled !== false : true;
        return h('div', { className: 'av-pc' },
          h('div', { className: 'av-pc-head' },
            h('div', { className: 'av-pc-title' },
              h('div', { className: 'av-kicker' }, 'ARCVISTA · PROCESS'),
              h('h2', null, tr('业务流程', 'Business process')),
              h('p', null, tr('从业务方向看系统：先识别可流程化的业务域，再为每个业务生成 Archify 流程图。', 'A business-first view: identify candidate domains, then generate an Archify flow for each.'))),
            h('div', { className: 'av-pc-actions' },
              h('button', { className: 'av-btn sm', type: 'button', disabled: identifyRunning, onClick: startIdentify }, identifyRunning ? tr('识别中…', 'Identifying…') : tr('识别可流程化业务', 'Identify domains')),
              h('button', { className: 'av-btn sm primary', type: 'button', onClick: () => { setAddError(''); setAddOpen(true); } }, tr('+ 添加业务', '+ Add business')))),
          !enabled ? h('div', { className: 'av-sync-note' }, tr('当前项目没有启用「业务流程」模块，可以在页签右侧的「模块」里打开。', 'The process module is not enabled for this project; enable it from the Modules menu.')) : null,
          error ? h('div', { className: 'av-error', style: { marginTop: 12 } }, error) : null,
          notice ? h('div', { className: 'av-sync-note' }, notice) : null,
          identify?.status === 'failed' && identify.error ? h('div', { className: 'av-error', style: { marginTop: 8 } }, `${tr('识别失败', 'Identification failed')}：${identify.error}`) : null,
          identifyBanner,
          h('div', { className: 'av-pc-kpis' },
            kpi(tr('业务域', 'Businesses'), businesses.length),
            kpi(tr('已生成流程图', 'Flows ready'), businesses.filter((item) => item.flowStatus === 'ready').length),
            kpi(tr('待采纳候选', 'New candidates'), candidates.length),
            kpi(tr('需求条目', 'Requirements'), businesses.reduce((total, item) => total + (item.requirementCount || 0), 0))),
          candidates.length ? h('div', { className: 'av-pc-section' },
            h('div', { className: 'av-pc-section-head' },
              h('b', null, tr('识别出的业务候选', 'Identified candidates')),
              h('span', null, tr(`${candidates.length} 个待处理`, `${candidates.length} pending`))),
            h('div', { className: 'av-pc-grid' }, candidates.map((candidate) => {
              const confidence = Math.round((candidate.confidence || 0) * 100);
              return h('div', { key: candidate.key, className: 'av-pc-card candidate' },
                h('div', { className: 'av-pc-card-head' },
                  h('div', { className: 'av-pc-card-title' },
                    h('span', { className: 'av-pc-card-kicker' }, tr('候选业务', 'Candidate')),
                    h('h3', null, candidate.name)),
                  h('span', { className: 'av-pc-confidence', title: tr(`置信度 ${confidence}%`, `confidence ${confidence}%`) },
                    h('span', { className: 'meter' }, h('i', { style: { width: `${confidence}%` } })),
                    h('em', null, `${confidence}%`))),
                h('p', { className: 'av-pc-card-desc' }, candidate.summary || tr('无说明', 'No summary')),
                candidate.domainPaths?.length ? h('div', { className: 'av-pc-card-field' },
                  h('span', null, tr('关键领域目录', 'Key directories')),
                  h('div', { className: 'av-pc-paths' }, candidate.domainPaths.map((item) => h('code', { key: item, title: item }, item)))) : null,
                candidate.evidence?.length ? h('div', { className: 'av-pc-card-field' },
                  h('span', null, tr('证据', 'Evidence')),
                  h('div', { className: 'av-pc-evidence' }, candidate.evidence.slice(0, 3).map((item) => h('div', { key: item.path },
                    h('code', { title: item.path }, item.path),
                    item.label ? h('em', null, item.label) : null)))) : null,
                h('div', { className: 'av-pc-card-foot' },
                  h('button', { className: 'av-btn sm primary', type: 'button', onClick: () => adopt(candidate.key, true) }, tr('采纳并生成', 'Adopt & generate')),
                  h('button', { className: 'av-btn sm', type: 'button', onClick: () => adopt(candidate.key, false) }, tr('仅采纳', 'Adopt')),
                  h('button', { className: 'av-btn sm subtle', type: 'button', onClick: () => dismiss(candidate.key) }, tr('忽略', 'Dismiss'))));
            }))) : null,
          businesses.length ? h('div', { className: 'av-pc-section' },
            h('div', { className: 'av-pc-section-head' },
              h('b', null, tr('业务域', 'Business domains')),
              h('span', null, tr(`${businesses.length} 个`, `${businesses.length}`))),
            h('div', { className: 'av-pc-grid' }, businesses.map((business) => h('div', {
              key: business.id,
              className: 'av-pc-card business',
              role: 'button',
              tabIndex: 0,
              onClick: () => setCurrentId(business.id),
              onKeyDown: (event) => {
                if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setCurrentId(business.id); }
              },
            },
              h('div', { className: 'av-pc-card-head' },
                h('div', { className: 'av-pc-card-title' }, h('h3', null, business.name)),
                h('span', { className: `av-pc-status ${business.flowStatus}` }, flowStatusLabel(business.flowStatus))),
              h('p', { className: 'av-pc-card-desc' }, business.summary || tr('还没有业务说明', 'No description yet')),
              (business.flowStatus === 'running' || business.flowStatus === 'queued')
                ? h('div', { className: 'av-pc-card-hint' }, tr('正在生成流程图，完成后这里显示节点与需求统计。', 'Generating the flow; node and requirement counts appear once it completes.'))
                : h('div', { className: 'av-pc-metrics' },
                  h('span', null, h('b', null, String(business.nodeCount)), tr('节点', 'nodes')),
                  h('span', null, h('b', null, String(business.edgeCount)), tr('连线', 'edges')),
                  h('span', null, h('b', null, String(business.requirementCount)), tr('需求', 'reqs')),
                  business.orphanCount ? h('span', { className: 'warn' }, h('b', null, String(business.orphanCount)), tr('未挂载', 'unassigned')) : null),
              h('div', { className: 'av-pc-card-footline' },
                h('em', null, business.updatedAt ? `${tr('更新', 'Updated')} ${new Date(business.updatedAt).toLocaleString('zh-CN')}` : ''),
                h('button', {
                  className: 'av-pc-card-del',
                  type: 'button',
                  title: tr('删除业务及产物', 'Delete business and artifact'),
                  onClick: (event) => { event.stopPropagation(); setDeleteTarget(business); },
                }, tr('删除', 'Delete')),
                h('span', { className: 'av-pc-open' }, tr('打开 →', 'Open →'))))))) : h('div', { className: 'av-pc-empty' },
            h('p', null, businesses.length || candidates.length ? '' : tr('还没有业务域。先点「识别可流程化业务」，或者手动添加一个。', 'No business domains yet. Identify candidates or add one manually.')),
            businesses.length || candidates.length ? null : h('div', { className: 'av-pc-empty-actions' },
              h('button', { className: 'av-btn primary', type: 'button', onClick: startIdentify }, tr('识别可流程化业务', 'Identify domains')),
              h('button', { className: 'av-btn', type: 'button', onClick: () => setAddOpen(true) }, tr('+ 添加业务', '+ Add business')))),
          addDialog,
          h(ConfirmDialog, {
            open: Boolean(deleteTarget),
            danger: true,
            title: tr('删除业务及其产物？', 'Delete business and artifact?'),
            message: tr(`将删除「${deleteTarget?.name || ''}」的节点、需求，以及 .arcvista/process 下的 Archify 产物，无法恢复。`, `Deletes "${deleteTarget?.name || ''}", its nodes, requirements and the Archify artifact under .arcvista/process. This cannot be undone.`),
            confirmLabel: deleteBusy ? tr('删除中…', 'Deleting…') : tr('删除', 'Delete'),
            busy: deleteBusy,
            onConfirm: deleteBusiness,
            onCancel: () => { if (!deleteBusy) setDeleteTarget(null); },
          }));
      }

      const diagramErrorLabel = (() => {
        if (!diagramState || ['idle', 'loading', 'ready', 'missing', 'timeout'].includes(diagramState)) return '';
        return ({
          artifact_missing: tr('产物文件不存在', 'artifact file is missing'),
          svg_missing: tr('产物里没有 SVG', 'the artifact has no SVG'),
          artifact_invalid_viewbox: tr('SVG 尺寸不合法', 'invalid SVG viewBox'),
          artifact_too_large: tr('产物过大', 'the artifact is too large'),
          artifact_too_many_nodes: tr('节点数量超出上限', 'too many nodes'),
          failed: tr('读取请求失败', 'the read request failed'),
        }[diagramState] || String(diagramState));
      })();
      const businessName = detail?.business?.name || '';
      return h('div', { className: 'av-pc' },
        h('div', { className: 'av-pc-crumbs' },
          h('button', { className: 'av-pc-crumb', type: 'button', onClick: () => { setCurrentId(null); setDetail(null); } }, tr('业务流程', 'Business process')),
          h('span', null, '/'),
          h('b', null, businessName || tr('读取中…', 'Loading…'))),
        h('div', { className: 'av-pc-toolbar' },
          h('div', { className: 'av-pc-toolbar-meta' },
            h('span', null, `${graph.nodes.length} ${tr('节点', 'nodes')} · ${graph.edges.length} ${tr('连线', 'edges')} · ${tr('修订', 'rev')} ${detail?.business?.flow?.revision ?? 0}`),
            detail?.business?.flow?.generator ? h('em', null, generatorLabel(detail.business.flow.generator)) : null,
            detail?.business?.flow?.model ? h('em', null, `${detail.business.flow.model.provider}/${detail.business.flow.model.model}`) : null,
            detailLoading ? h('em', null, tr('读取中…', 'Loading…')) : null),
          h('div', { className: 'av-pc-toolbar-actions' },
            h('button', { className: 'av-btn sm', type: 'button', disabled: generating, onClick: () => setConfirmRegen(true) }, generating ? tr('生成中…', 'Generating…') : tr('重新生成', 'Regenerate')),
            h('div', { className: 'av-pc-zoom' },
              h('button', { type: 'button', title: tr('缩小', 'Zoom out'), 'aria-label': tr('缩小', 'Zoom out'), onClick: () => diagramControls.current?.zoomBy(-0.1) }, '−'),
              h('span', null, `${Math.round((Number.isFinite(diagramZoom) ? diagramZoom : 1) * 100)}%`),
              h('button', { type: 'button', title: tr('放大', 'Zoom in'), 'aria-label': tr('放大', 'Zoom in'), onClick: () => diagramControls.current?.zoomBy(0.1) }, '+'),
              h('button', { className: 'av-btn sm', type: 'button', onClick: () => diagramControls.current?.fitPage() }, tr('适应画面', 'Fit'))))),
        error ? h('div', { className: 'av-error' }, error) : null,
        !detail && !detailLoading
          ? h('div', { className: 'av-pc-empty' },
            h('p', null, tr('读取业务信息失败。', 'Could not read the business.')),
            h('button', { className: 'av-btn primary', type: 'button', onClick: () => loadDetail(currentId) }, tr('重试读取', 'Retry')))
          : null,
        detail?.business?.flow?.warning ? h('div', { className: 'av-sync-note' }, detail.business.flow.warning) : null,
        generationBanner,
        generation?.status === 'failed' && !generating ? h('div', { className: 'av-error' }, `${tr('生成失败', 'Generation failed')}：${generation.error || ''}`) : null,
        generation?.status === 'interrupted' ? h('div', { className: 'av-error' }, tr('上次生成被宿主重启中断，请重新生成。', 'The last run was interrupted by a host restart; regenerate.')) : null,
        diagram?.available
          ? h(ProcessDiagram, {
            diagram,
            artifact: detail?.business?.flow?.artifact || '',
            onOpenArtifact: openArtifact,
            controlsRef: diagramControls,
            onZoomChange: setDiagramZoom,
          })
          : h('div', { className: 'av-pc-empty' },
            h('p', null, diagramState === 'loading'
              ? tr('正在读取 Archify 产物…', 'Loading the Archify artifact…')
              : diagramState === 'timeout'
                ? tr('读取原生图超时，Host 可能正在忙。', 'Reading the native diagram timed out; the host may be busy.')
                : diagramErrorLabel
                  ? tr(`原生图读取失败：${diagramErrorLabel}。`, `Could not read the native diagram: ${diagramErrorLabel}.`)
                  : tr('还没有可用的原生图，生成一次即可。', 'No native diagram yet; generate one first.')),
            diagramState === 'timeout' || diagramErrorLabel
              ? h('div', { className: 'av-pc-empty-actions' },
                h('button', { className: 'av-btn', type: 'button', onClick: () => { diagramCache.current.delete(`${currentId}:${detail?.business?.flow?.revision ?? 0}`); setDiagramToken((value) => value + 1); } }, tr('重试读取', 'Retry')),
                h('button', { className: 'av-btn primary', type: 'button', disabled: generating, onClick: regenerate }, tr('重新生成', 'Regenerate')))
              : h('button', { className: 'av-btn primary', type: 'button', disabled: generating, onClick: regenerate }, tr('生成流程图', 'Generate flow'))),
        confirmRegenDialog);
    }


    const IMPACT_GRAPH_COLORS = ['#b34c25', '#3b7f8c', '#5f7a48', '#97701f', '#7a5a8c', '#5c6fa8', '#a9553d', '#4f7b70'];

    const IMPACT_SECTIONS = [
      { key: 'features', label: '需求功能点', labelEn: 'Functional changes', hint: '从分支差异梳理出的功能点', hintEn: 'Functional points inferred from the diff', color: '#b34c25' },
      { key: 'frontend', label: '前端改动清单', labelEn: 'Frontend changes', hint: '页面 / 组件 / 状态 / 样式 / 路由', hintEn: 'Pages, components, state, styles, routes', color: '#3b7f8c' },
      { key: 'backend', label: '后端改动清单', labelEn: 'Backend changes', hint: 'Controller / Service / Mapper / 任务 / 配置', hintEn: 'Controllers, services, mappers, jobs, configuration', color: '#5f7a48' },
      { key: 'database', label: '数据库与 SQL 变更', labelEn: 'Database & SQL', hint: '迁移脚本 / 表结构 / 索引 / 数据修复', hintEn: 'Migrations, schema, indexes, data fixes', color: '#8a6f5a' },
      { key: 'endpoints', label: '接口清单', labelEn: 'API changes', hint: '新增 / 修改 / 删除的接口与出入参', hintEn: 'Added, changed and removed endpoints', color: '#5c6fa8' },
      { key: 'risks', label: '风险与注意事项', labelEn: 'Risks & notes', hint: '兼容性 / 数据 / 权限 / 发布 / 回滚', hintEn: 'Compatibility, data, security, rollout, rollback', color: '#b0412c', risk: true },
      { key: 'recommendations', label: '实施建议', labelEn: 'Recommendations', hint: '按优先级排序的行动项', hintEn: 'Prioritized actions', color: '#97701f' },
      { key: 'process', label: '业务流程变更', labelEn: 'Process changes', hint: '可能受影响的业务流程', hintEn: 'Business processes that may be affected', color: '#7a5a8c' },
      { key: 'sql', label: '升级 SQL 脚本（DDL / DML）', labelEn: 'Upgrade SQL (DDL / DML)', hint: '本次升级需要执行的 DDL 与 DML 脚本，标注来源或推断', hintEn: 'DDL and DML scripts to run for this upgrade, marked confirmed or inferred', color: '#a9553d' },
      { key: 'scope', label: '影响范围', labelEn: 'Impact scope', hint: '数据库对象 / 服务 / 接口 / 前端 / 配置 / 业务流程', hintEn: 'Data objects, services, APIs, frontend, config, processes', color: '#2f7d8c' },
    ];

    function impactLevelClass(level) {
      return level === 'high' ? 'risk' : level === 'low' ? 'ok' : 'warn';
    }

    function impactLevelLabel(level) {
      return level === 'high' ? tr('高', 'High') : level === 'low' ? tr('低', 'Low') : tr('中', 'Medium');
    }

    function ImpactPanel({ project, modelSelection }) {
      const base = `/arcvista/api/projects/${encodeURIComponent(project.id)}/impact`;
      const [loading, setLoading] = useState(true);
      const [graph, setGraph] = useState({ commits: [], total: 0, truncated: false, maxLane: 0, currentBranch: null });
      const [graphError, setGraphError] = useState(null);
      const [graphFilter, setGraphFilter] = useState('');
      const [repo, setRepo] = useState(null);
      const [repoError, setRepoError] = useState(null);
      const [enabled, setEnabled] = useState(true);
      const [baseRef, setBaseRef] = useState('');
      const [headRef, setHeadRef] = useState('');
      const [job, setJob] = useState(null);
      const [report, setReport] = useState(null);
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState('');
      const [notice, setNotice] = useState('');
      const [activeSection, setActiveSection] = useState('overview');
      const [pickerOpen, setPickerOpen] = useState(false);
      const [copiedSql, setCopiedSql] = useState('');
      const pollTimer = useRef(null);
      const panelRef = useRef(null);

      const fetchOverview = async ({ silent = false, baseName = '', headName = '' } = {}) => {
        if (!silent) setLoading(true);
        try {
          const params = new URLSearchParams();
          if (baseName) params.set('base', baseName);
          if (headName) params.set('head', headName);
          const query = params.toString();
          const response = await fetchWithTimeout(`${base}${query ? `?${query}` : ''}`, { cache: 'no-store' });
          const data = await response.json();
          if (!response.ok) throw new Error(data.message || '读取影响分析失败');
          const graphData = data.graph || { commits: [], total: 0, truncated: false, maxLane: 0 };
          const commits = graphData.commits || [];
          const reportBase = data.report?.base?.commit || '';
          const reportHead = data.report?.head?.commit || '';
          setGraph({ ...graphData, commits });
          setGraphError(data.graphError || null);
          setRepo(data.repo || null);
          setRepoError(data.repoError || null);
          setEnabled(data.enabled !== false);
          setBaseRef((previous) => (previous && commits.some((row) => row.hash === previous) ? previous : (commits.some((row) => row.hash === reportBase) ? reportBase : '')));
          setHeadRef((previous) => (previous && commits.some((row) => row.hash === previous) ? previous : (commits.some((row) => row.hash === reportHead) ? reportHead : '')));
          if (data.job) setJob(data.job);
          if (data.report) setReport(data.report);
          return data;
        } catch (failure) {
          setError(String(failure?.message || failure));
          return null;
        } finally {
          if (!silent) setLoading(false);
        }
      };

      useEffect(() => {
        setError('');
        fetchOverview();
      }, [project.id]);

      useEffect(() => {
        if (job?.status !== 'running') return undefined;
        pollTimer.current = setTimeout(async () => {
          try {
            const response = await fetchWithTimeout(`${base}/job`, { cache: 'no-store' });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || '读取分析进度失败');
            const next = data.job || null;
            setJob(next);
            if (next?.status === 'ready') {
              setNotice(tr('分析完成，报告已更新。', 'Analysis finished; the report is now updated.'));
              await fetchOverview({ silent: true, baseName: baseRef, headName: headRef });
            } else if (next?.status === 'failed') {
              setError(next.error || tr('影响分析失败。', 'Impact analysis failed.'));
            }
          } catch (failure) {
            setError(String(failure?.message || failure));
          }
        }, 1400);
        return () => clearTimeout(pollTimer.current);
      }, [job, baseRef, headRef]);

      useEffect(() => {
        if (!report) return undefined;
        const scroller = panelRef.current?.closest('.av-page');
        if (!scroller) return undefined;
        const update = () => {
          let current = 'overview';
          for (const section of IMPACT_SECTIONS) {
            const element = document.getElementById(`impact-${section.key}`);
            if (element && element.getBoundingClientRect().top <= 150) current = section.key;
          }
          setActiveSection((previous) => (previous === current ? previous : current));
        };
        update();
        scroller.addEventListener('scroll', update, { passive: true });
        return () => scroller.removeEventListener('scroll', update);
      }, [report]);

      const analyze = async () => {
        if (!baseRef || !headRef) {
          setError(tr('请先在提交图中选择两个 commit 作为基准与目标。', 'Pick two commits from the graph as base and head.'));
          return;
        }
        if (baseRef === headRef) {
          setError(tr('基准 commit 和目标 commit 不能相同。', 'Choose two different commits.'));
          return;
        }
        setBusy(true);
        setError('');
        setNotice('');
        setReport(null);
        setActiveSection('overview');
        setPickerOpen(false);
        setJob({ status: 'running', stage: '准备分析', progress: 2, base: baseRef, head: headRef });
        try {
          const response = await fetchWithTimeout(`${base}/analyze`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ base: baseRef, head: headRef, modelSelection: modelSelection || null }),
          });
          const data = await response.json();
          if (!response.ok) throw new Error(data.message || data.error || '启动分析失败');
          if (data.job) setJob(data.job);
        } catch (failure) {
          setError(String(failure?.message || failure));
          setJob(null);
        } finally {
          setBusy(false);
        }
      };

      const swapSelection = () => {
        const previous = baseRef;
        setBaseRef(headRef);
        setHeadRef(previous);
      };

      const clearSelection = () => {
        setBaseRef('');
        setHeadRef('');
      };

      const pickCommit = (hash) => {
        if (job?.status === 'running') return;
        setError('');
        setNotice('');
        if (baseRef === hash) { setBaseRef(''); return; }
        if (headRef === hash) { setHeadRef(''); return; }
        if (!baseRef) { setBaseRef(hash); return; }
        if (!headRef) { setHeadRef(hash); return; }
        setBaseRef(hash);
        setHeadRef('');
      };

      const commitMeta = (hash) => graph.commits.find((row) => row.hash === hash) || null;

      const formatCommitDate = (value) => {
        const text = String(value || '');
        return text ? text.slice(0, 16).replace('T', ' ') : '';
      };

      const commitFilter = graphFilter.trim().toLowerCase();
      const filteredCommits = commitFilter
        ? graph.commits.filter((row) => `${row.hash} ${row.short} ${row.subject} ${row.author} ${(row.refs || []).map((ref) => ref.name).join(' ')}`.toLowerCase().includes(commitFilter))
        : graph.commits;
      const graphLaneGap = 14;
      const graphMaxLanes = 8;
      const graphWidth = Math.min(graphMaxLanes, Math.max(1, Number(graph.maxLane || 0) + 1)) * graphLaneGap + 4;
      const laneX = (lane) => Math.min(graphMaxLanes - 1, Math.max(0, Number(lane) || 0)) * graphLaneGap + 8;
      const renderCommitGraph = (row) => {
        const graphHeight = 32;
        const midY = graphHeight / 2;
        const shapes = [];
        for (const lane of row.linesBefore || []) {
          if (lane >= graphMaxLanes) continue;
          shapes.push(h('line', { key: `b${lane}`, x1: laneX(lane), y1: 0, x2: laneX(lane), y2: midY, stroke: IMPACT_GRAPH_COLORS[lane % IMPACT_GRAPH_COLORS.length], strokeWidth: 1.5 }));
        }
        for (const lane of row.linesAfter || []) {
          if (lane >= graphMaxLanes) continue;
          shapes.push(h('line', { key: `a${lane}`, x1: laneX(lane), y1: midY, x2: laneX(lane), y2: graphHeight, stroke: IMPACT_GRAPH_COLORS[lane % IMPACT_GRAPH_COLORS.length], strokeWidth: 1.5 }));
        }
        for (const link of row.links || []) {
          if (link.from >= graphMaxLanes && link.to >= graphMaxLanes) continue;
          if (link.from === link.to) continue;
          const x1 = laneX(link.from);
          const x2 = laneX(link.to);
          shapes.push(h('path', {
            key: `l${link.from}-${link.to}`,
            d: `M ${x1} ${midY} C ${x1} ${midY + 7} ${x2} ${graphHeight - 7} ${x2} ${graphHeight}`,
            fill: 'none',
            stroke: IMPACT_GRAPH_COLORS[Math.min(link.from, link.to) % IMPACT_GRAPH_COLORS.length],
            strokeWidth: 1.5,
          }));
        }
        const lane = Math.min(graphMaxLanes - 1, Math.max(0, Number(row.lane) || 0));
        const selected = baseRef === row.hash || headRef === row.hash;
        shapes.push(h('circle', { key: 'dot', cx: laneX(lane), cy: midY, r: selected ? 5 : 3.6, fill: IMPACT_GRAPH_COLORS[lane % IMPACT_GRAPH_COLORS.length], stroke: selected ? 'var(--av-ink)' : 'var(--av-panel)', strokeWidth: selected ? 1.5 : 1 }));
        return h('svg', { className: 'av-impact-graph-svg', width: graphWidth, height: graphHeight, viewBox: `0 0 ${graphWidth} ${graphHeight}`, 'aria-hidden': true }, shapes);
      };

      const renderCommitRow = (row) => {
        const isBase = baseRef === row.hash;
        const isHead = headRef === row.hash;
        return h('button', {
          key: row.hash,
          type: 'button',
          className: `av-impact-commit${isBase ? ' is-base' : ''}${isHead ? ' is-head' : ''}`,
          disabled: job?.status === 'running',
          onClick: () => pickCommit(row.hash),
          title: `${row.hash}\n${row.subject || ''}`,
        },
          h('span', { className: 'av-impact-commit-graph' }, renderCommitGraph(row)),
          h('span', { className: 'av-impact-commit-main' },
            h('span', { className: 'av-impact-commit-top' },
              (row.refs || []).map((ref, index) => h('span', { key: `${ref.name}-${index}`, className: `av-impact-ref ref-${ref.type}` }, ref.name)),
              h('b', { className: 'av-impact-commit-subject' }, row.subject || '(no message)')),
            h('span', { className: 'av-impact-commit-meta' }, `${row.author || ''} · ${formatCommitDate(row.date)} · ${row.short || row.hash.slice(0, 7)}`)),
          h('span', { className: 'av-impact-commit-mark' }, isBase ? tr('基准 A', 'Base A') : isHead ? tr('目标 B', 'Head B') : ''));
      };

      const jumpToSection = (key) => {
        const node = document.getElementById(`impact-${key}`);
        if (node) node.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setActiveSection(key);
      };

      const renderFiles = (files) => (files?.length
        ? h('div', { className: 'av-impact-files' }, files.slice(0, 12).map((file) => h('code', { key: file }, file)))
        : h('span', { className: 'av-impact-no-file' }, '—'));

      const copySql = async (key, sql) => {
        if (!sql) return;
        try {
          await navigator.clipboard.writeText(sql);
          setCopiedSql(key);
          setTimeout(() => setCopiedSql((current) => (current === key ? '' : current)), 1600);
        } catch {
          setNotice(tr('复制失败，请手动选择 SQL 文本复制。', 'Copy failed; select the SQL text manually.'));
        }
      };

      const sectionCount = (section) => {
        if (section.key === 'sql') return (report?.report?.ddl?.length || 0) + (report?.report?.dml?.length || 0);
        if (section.key === 'scope') return report?.report?.scope?.length || 0;
        return (report?.report?.[section.key] || []).length;
      };

      const SCOPE_AREA_LABELS = {
        database: tr('数据库', 'Database'),
        backend: tr('后端', 'Backend'),
        frontend: tr('前端', 'Frontend'),
        api: tr('接口', 'API'),
        process: tr('业务流程', 'Process'),
        config: tr('配置', 'Config'),
        deployment: tr('部署', 'Deployment'),
        other: tr('其他', 'Other'),
      };

      const renderSqlList = (kind, items) => h('div', { className: 'av-impact-sql-group' },
        h('div', { className: 'av-impact-sql-group-head' },
          h('span', { className: 'av-impact-sql-kind' }, kind === 'ddl' ? 'DDL' : 'DML'),
          h('b', null, kind === 'ddl' ? tr('结构变更脚本', 'Schema scripts') : tr('数据变更脚本', 'Data scripts')),
          h('em', null, String(items.length))),
        items.length ? h('div', { className: 'av-impact-sql-list' }, items.map((item, itemIndex) => {
          const key = `${kind}-${itemIndex}`;
          return h('article', { key, className: 'av-impact-sql-card' },
            h('div', { className: 'av-impact-sql-head' },
              h('div', { className: 'av-impact-sql-title' },
                h('b', null, item.title || `${kind.toUpperCase()} ${itemIndex + 1}`),
                item.object ? h('code', null, item.object) : null,
                h('span', { className: `av-tag ${item.confidence === 'confirmed' ? 'ok' : 'warn'}` }, item.confidence === 'confirmed' ? tr('来自迁移文件', 'From migration') : tr('模型推断 · 需确认', 'Inferred · verify'))),
              h('button', { className: 'av-btn sm av-impact-copy', type: 'button', disabled: !item.sql, onClick: () => copySql(key, item.sql || '') }, copiedSql === key ? tr('已复制', 'Copied') : tr('复制 SQL', 'Copy SQL'))),
            item.description ? h('p', { className: 'av-impact-sql-desc' }, item.description) : null,
            item.sql ? h('pre', { className: 'av-impact-sql-code' }, h('code', null, item.sql)) : h('p', { className: 'av-impact-empty' }, tr('未提供 SQL 文本。', 'No SQL provided.')),
            item.files?.length ? renderFiles(item.files) : null);
        })) : h('p', { className: 'av-impact-empty' }, kind === 'ddl' ? tr('未给出 DDL 脚本。', 'No DDL scripts provided.') : tr('未给出 DML 脚本。', 'No DML scripts provided.')));

      const renderSqlSection = () => {
        const ddls = report?.report?.ddl || [];
        const dmls = report?.report?.dml || [];
        const noSqlFiles = (report?.notes || []).some((note) => /未包含 .sql/.test(note)) || !(report?.diff?.sqlFiles || []).length;
        return h('div', { className: 'av-impact-sql-wrap' },
          noSqlFiles ? h('div', { className: 'av-impact-note' }, tr('本次差异未包含 .sql/.ddl/.dml 文件：以下 DDL/DML 由模型根据实体、Mapper 与代码变更推断，执行前请人工确认表名、字段类型与数据范围。', 'This diff contains no .sql/.ddl/.dml files: the DDL/DML below is inferred from entity, mapper and code changes; verify table names, column types and data scope before executing.')) : null,
          renderSqlList('ddl', ddls),
          renderSqlList('dml', dmls));
      };

      const renderScopeSection = () => {
        const scopes = report?.report?.scope || [];
        if (!scopes.length) return h('p', { className: 'av-impact-empty' }, tr('未给出影响范围，请重新生成报告或人工确认。', 'No impact scope provided; regenerate the report or verify manually.'));
        return h('div', { className: 'av-impact-table-wrap' },
          h('table', { className: 'av-impact-table' },
            h('thead', null, h('tr', null,
              h('th', null, '#'),
              h('th', null, tr('领域', 'Area')),
              h('th', null, tr('影响对象与说明', 'Target & impact')),
              h('th', null, tr('等级', 'Level')),
              h('th', null, tr('涉及文件', 'Files')))),
            h('tbody', null, scopes.map((item, itemIndex) => h('tr', { key: itemIndex },
              h('td', { className: 'av-impact-td-num' }, String(itemIndex + 1).padStart(2, '0')),
              h('td', { className: 'av-impact-scope-area' }, SCOPE_AREA_LABELS[item.area] || item.area),
              h('td', null,
                h('b', { className: 'av-impact-scope-target' }, item.target),
                item.detail ? h('p', { className: 'av-impact-scope-detail' }, item.detail) : null),
              h('td', null, h('span', { className: `av-tag ${impactLevelClass(item.level)}` }, impactLevelLabel(item.level))),
              h('td', { className: 'av-impact-cell-files' }, renderFiles(item.files)))))));
      };

      const renderSection = (section, index) => {
        const items = report?.report?.[section.key] || [];
        let body;
        if (section.key === 'sql') {
          body = renderSqlSection();
        } else if (section.key === 'scope') {
          body = renderScopeSection();
        } else if (!items.length) {
          body = h('p', { className: 'av-impact-empty' }, tr('本部分未发现相关变更。', 'No related changes found in this section.'));
        } else if (section.risk) {
          body = h('div', { className: 'av-impact-risk-list' }, items.map((item, itemIndex) => h('article', {
            key: itemIndex,
            className: `av-impact-risk risk-${item.severity || 'medium'}`,
          },
            h('div', { className: 'av-impact-risk-head' },
              h('span', { className: `av-tag ${impactLevelClass(item.severity)}` }, impactLevelLabel(item.severity)),
              h('b', null, item.title)),
            item.detail ? h('p', null, item.detail) : null,
            item.files?.length ? renderFiles(item.files) : null)));
        } else if (section.key === 'recommendations') {
          body = h('div', { className: 'av-impact-actions' }, items.map((item, itemIndex) => h('article', {
            key: itemIndex,
            className: `av-impact-action priority-${item.priority || 'medium'}`,
          },
            h('div', { className: 'av-impact-action-head' },
              h('span', { className: 'av-impact-action-seq' }, String(itemIndex + 1).padStart(2, '0')),
              item.priority ? h('span', { className: `av-tag ${impactLevelClass(item.priority)}` }, impactLevelLabel(item.priority)) : null,
              h('b', null, item.title)),
            item.detail ? h('p', null, item.detail) : null,
            item.files?.length ? renderFiles(item.files) : null)));
        } else {
          body = h('div', { className: 'av-impact-table-wrap' },
            h('table', { className: 'av-impact-table' },
              h('thead', null, h('tr', null,
                h('th', null, '#'),
                h('th', null, tr('事项', 'Item')),
                h('th', null, tr('说明', 'Detail')),
                h('th', null, tr('涉及文件', 'Files')))),
              h('tbody', null, items.map((item, itemIndex) => h('tr', { key: itemIndex },
                h('td', { className: 'av-impact-td-num' }, String(itemIndex + 1).padStart(2, '0')),
                h('td', { className: 'av-impact-cell-title' }, item.title),
                h('td', null, item.detail || '—'),
                h('td', { className: 'av-impact-cell-files' }, renderFiles(item.files)))))));
        }
        return h('section', { key: section.key, id: `impact-${section.key}`, className: `av-impact-section ${section.risk ? 'is-risk' : ''}`, style: { '--sec': section.color } },
          h('header', { className: 'av-impact-sec-head' },
            h('span', { className: 'av-impact-sec-num' }, String(index + 1).padStart(2, '0')),
            h('div', { className: 'av-impact-sec-title' },
              h('h3', null, tr(section.label, section.labelEn)),
              h('p', null, tr(section.hint, section.hintEn))),
            h('span', { className: 'av-impact-sec-count' }, String(sectionCount(section)))),
          body);
      };

      const riskItems = report?.report?.risks || [];
      const highRisk = riskItems.filter((item) => item.severity === 'high').length;
      const kpis = report ? [
        { label: tr('改动文件', 'Files'), value: report.diff?.stats?.files ?? 0, sub: `${report.diff?.commits?.length ?? 0} ${tr('个提交', 'commits')}` },
        { label: tr('新增代码', 'Added'), value: `+${report.diff?.stats?.additions ?? 0}`, sub: tr('行', 'lines'), tone: 'add' },
        { label: tr('删除代码', 'Removed'), value: `-${report.diff?.stats?.deletions ?? 0}`, sub: tr('行', 'lines'), tone: 'del' },
        { label: tr('风险项', 'Risks'), value: riskItems.length, sub: highRisk ? `${highRisk} ${tr('项高危', 'high')}` : tr('无高危', 'none high'), tone: highRisk ? 'risk' : '' },
        { label: tr('接口变更', 'Endpoints'), value: (report.report?.endpoints || []).length, sub: tr('个接口', 'endpoints') },
        { label: tr('数据库变更', 'Database'), value: (report.report?.database || []).length, sub: tr('项', 'items') },
        { label: tr('升级 SQL 脚本', 'SQL scripts'), value: (report.report?.ddl || []).length + (report.report?.dml || []).length, sub: `DDL ${(report.report?.ddl || []).length} · DML ${(report.report?.dml || []).length}`, tone: (report.report?.ddl || []).length + (report.report?.dml || []).length ? 'sql' : '' },
        { label: tr('业务流程', 'Process'), value: (report.report?.process || []).length, sub: tr('项', 'items') },
        { label: tr('实施建议', 'Actions'), value: (report.report?.recommendations || []).length, sub: tr('条', 'items') },
      ] : [];

      const reportLayout = report ? h('div', { className: 'av-impact-layout' },
        h('div', { className: 'av-impact-nav-wrap' }, h('nav', { className: 'av-impact-nav', 'aria-label': tr('报告导航', 'Report navigation') },
          h('div', { className: 'av-impact-nav-title' }, tr('报告导航', 'Report sections')),
          h('button', { type: 'button', className: `av-impact-nav-item ${activeSection === 'overview' ? 'on' : ''}`, onClick: () => jumpToSection('overview') },
            h('span', { className: 'av-impact-nav-num' }, '00'), h('b', null, tr('总览', 'Overview')), h('em', null, '·')),
          IMPACT_SECTIONS.map((section, index) => h('button', {
            key: section.key,
            type: 'button',
            className: `av-impact-nav-item ${activeSection === section.key ? 'on' : ''}`,
            style: { '--sec': section.color },
            onClick: () => jumpToSection(section.key),
          },
            h('span', { className: 'av-impact-nav-num' }, String(index + 1).padStart(2, '0')),
            h('b', null, tr(section.label, section.labelEn)),
            h('em', null, String(sectionCount(section))))),
          h('div', { className: 'av-impact-nav-foot' },
            h('span', null, `+${report.diff?.stats?.additions ?? 0} / -${report.diff?.stats?.deletions ?? 0} ${tr('行', 'lines')}`),
            report.model?.model ? h('span', null, [report.model.provider, report.model.model].filter(Boolean).join(' · ')) : null,
            report.diff?.truncated ? h('span', { className: 'warn' }, tr('差异已截断，结果需人工复核', 'Diff truncated; review manually')) : null))),
        h('div', { className: 'av-impact-main' },
          h('section', { id: 'impact-overview', className: 'av-impact-hero' },
            h('span', { className: 'av-impact-hero-kicker' }, `IMPACT REPORT${report.createdAt ? ` · ${new Date(report.createdAt).toLocaleString('zh-CN')}` : ''}`),
            h('h2', null, tr('提交影响分析报告', 'Commit impact report')),
            h('div', { className: 'av-impact-hero-branch' },
              h('span', { className: 'av-impact-hero-label' }, tr('基准', 'Base')),
              h('code', { title: report.base.commit || '' }, report.base.short || String(report.base.name || '').slice(0, 8)),
              report.base.subject ? h('small', { className: 'av-impact-hero-subject', title: report.base.subject }, report.base.subject) : null,
              h('span', null, '→'),
              h('span', { className: 'av-impact-hero-label' }, tr('目标', 'Head')),
              h('code', { title: report.head.commit || '' }, report.head.short || String(report.head.name || '').slice(0, 8)),
              report.head.subject ? h('small', { className: 'av-impact-hero-subject', title: report.head.subject }, report.head.subject) : null,
              report.mergeBase ? h('small', null, `merge-base ${String(report.mergeBase).slice(0, 8)}`) : null),
            report.report?.summary ? h('p', null, report.report.summary) : null),
          h('div', { className: 'av-impact-kpis' }, kpis.map((kpi) => h('div', { key: kpi.label, className: `av-impact-kpi ${kpi.tone || ''}` },
            h('span', null, kpi.label),
            h('b', null, String(kpi.value)),
            h('small', null, kpi.sub)))),
          report.notes?.length ? h('div', { className: 'av-impact-note' }, report.notes.join(' · ')) : null,
          IMPACT_SECTIONS.map(renderSection))) : h('div', { className: 'av-impact-empty-state' },
        h('b', null, tr('还没有影响分析报告', 'No impact report yet')),
        h('p', null, tr('点击 A / B 选择框，在弹窗的提交图中依次选择基准 A、目标 B，再点击「开始对比」；报告会展示改动范围、DDL/DML 升级脚本、影响范围、风险与实施建议。', 'Click the A / B slots, pick base A and head B in the commit graph dialog, then press Compare; the report covers changes, DDL/DML scripts, impact scope, risks and recommendations.')),
        h('div', { className: 'av-impact-empty-hints' }, IMPACT_SECTIONS.map((section) => h('span', { key: section.key }, tr(section.label, section.labelEn)))));

      if (loading) return h('div', { className: 'av-loading' }, tr('读取提交图…', 'Reading the commit graph…'));

      if (!enabled) {
        return h('div', { className: 'av-section' },
          h('div', { className: 'av-sync-note' }, tr('当前项目没有启用「影响分析」模块，可以在页签右侧的「模块」里打开。', 'The impact analysis module is not enabled for this project; enable it from the Modules menu.')));
      }

      if (repo && !repo.isRepo) {
        return h('div', { className: 'av-empty' },
          h('p', null, tr('当前项目不是 Git 仓库，无法比较分支。', 'This project is not a Git repository, so branches cannot be compared.')),
          repoError?.message ? h('code', null, repoError.message) : null);
      }

      return h('div', { className: 'av-impact-panel', ref: panelRef },
        h('div', { className: 'av-impact-toolbar' },
          h('div', { className: 'av-impact-toolbar-head' },
            h('div', null,
              h('div', { className: 'av-kicker' }, 'COMMIT IMPACT'),
              h('h2', null, tr('提交对比影响分析', 'Commit impact analysis')),
              h('p', null, tr('点击 A / B 选择框打开提交图，选择两次 commit 作为基准与目标，根据差异代码生成影响分析报告，提示本次改动可能带来的风险。', 'Click the A / B slots to open the commit graph, choose two commits as base and head, then generate an impact report that highlights the risks of the diff.'))),
            h('button', { className: 'av-btn sm', type: 'button', disabled: job?.status === 'running', onClick: () => fetchOverview({ baseName: baseRef, headName: headRef }) }, tr('刷新提交', 'Refresh commits'))),
          h('div', { className: 'av-impact-controls' },
            h('button', { type: 'button', className: `av-impact-slot${baseRef ? ' filled' : ''}`, disabled: job?.status === 'running', onClick: () => setPickerOpen(true) },
              h('span', { className: 'av-impact-slot-label' }, `A · ${tr('基准 commit', 'Base commit')}`),
              baseRef
                ? h('span', { className: 'av-impact-slot-value' }, h('code', null, baseRef.slice(0, 8)), h('small', null, commitMeta(baseRef)?.subject || ''))
                : h('span', { className: 'av-impact-slot-empty' }, tr('点击选择 commit…', 'Click to choose a commit…'))),
            h('button', { className: 'av-impact-swap', type: 'button', title: tr('交换基准与目标', 'Swap base and head'), disabled: job?.status === 'running' || (!baseRef && !headRef), onClick: swapSelection }, '⇄'),
            h('button', { type: 'button', className: `av-impact-slot${headRef ? ' filled' : ''}`, disabled: job?.status === 'running', onClick: () => setPickerOpen(true) },
              h('span', { className: 'av-impact-slot-label' }, `B · ${tr('目标 commit', 'Head commit')}`),
              headRef
                ? h('span', { className: 'av-impact-slot-value' }, h('code', null, headRef.slice(0, 8)), h('small', null, commitMeta(headRef)?.subject || ''))
                : h('span', { className: 'av-impact-slot-empty' }, tr('点击选择 commit…', 'Click to choose a commit…'))),
            h('button', { className: 'av-btn primary', type: 'button', disabled: busy || !baseRef || !headRef || baseRef === headRef || job?.status === 'running', onClick: analyze },
              job?.status === 'running' ? tr('分析中…', 'Analyzing…') : tr('开始对比', 'Compare')),
            baseRef || headRef ? h('button', { className: 'av-btn sm', type: 'button', disabled: job?.status === 'running', onClick: clearSelection }, tr('清除选择', 'Clear')) : null),
          h('div', { className: 'av-impact-branchmeta' },
            report?.base?.commit ? h('span', null, `${tr('已生成报告', 'Report')} ${String(report.base.commit).slice(0, 8)} → ${String(report.head.commit).slice(0, 8)}`) : null,
            graph.total ? h('span', null, `${tr('全部提交', 'Commits')} ${graph.total}${graph.truncated ? ` · ${tr('仅显示最近', 'showing latest')} ${graph.commits.length}` : ''}`) : null,
            graph.currentBranch ? h('span', null, `${tr('当前分支', 'Current branch')} ${graph.currentBranch}`) : null)),
        graphError ? h('div', { className: 'av-error' }, tr(`读取提交图失败：${graphError.message || graphError.code}`, `Could not read the commit graph: ${graphError.message || graphError.code}`)) : null,
        error ? h('div', { className: 'av-error' }, error) : null,
        notice ? h('div', { className: 'av-sync-note' }, notice) : null,
        job?.status === 'running' ? h('div', { className: 'av-impact-progress' },
          h('div', { className: 'av-impact-progress-head' }, h('b', null, job.stage || tr('分析中', 'Analyzing')), h('em', null, `${job.progress || 0}%`)),
          h('div', { className: 'av-progress' }, h('i', { style: { width: `${Math.max(4, Math.min(100, job.progress || 0))}%` } }))) : null,
        reportLayout,
        pickerOpen ? h('div', {
          className: 'av-import-scrim',
          onMouseDown: (event) => { if (event.target === event.currentTarget) setPickerOpen(false); },
        },
          h('section', { className: 'av-pc-dialog av-impact-picker', role: 'dialog', 'aria-modal': 'true', 'aria-label': tr('选择对比提交', 'Select commits') },
            h('div', { className: 'av-pc-dialog-head' },
              h('div', { className: 'av-kicker' }, 'COMMIT PICKER'),
              h('h2', null, tr('选择两个提交', 'Select two commits')),
              h('p', null, tr('先点击基准 commit（A），再点击目标 commit（B）；再次点击已选的 commit 可以取消。', 'Click the base commit (A), then the head commit (B). Click a selected commit again to clear it.'))),
            h('div', { className: 'av-pc-dialog-body av-impact-picker-body' },
              h('div', { className: 'av-impact-picker-bar' },
                h('div', { className: 'av-impact-picker-selected' },
                  h('span', { className: 'av-impact-picker-chip' },
                    h('em', null, 'A'),
                    baseRef ? h('code', null, baseRef.slice(0, 8)) : h('small', null, tr('未选择', 'not selected'))),
                  h('button', { className: 'av-impact-swap', type: 'button', title: tr('交换 A / B', 'Swap A / B'), disabled: (!baseRef && !headRef) || job?.status === 'running', onClick: swapSelection }, '⇄'),
                  h('span', { className: 'av-impact-picker-chip' },
                    h('em', null, 'B'),
                    headRef ? h('code', null, headRef.slice(0, 8)) : h('small', null, tr('未选择', 'not selected')))),
                h('input', {
                  className: 'av-impact-graph-search',
                  value: graphFilter,
                  placeholder: tr('搜索提交信息 / 作者 / hash / 分支', 'Search message, author, hash or branch'),
                  onChange: (event) => setGraphFilter(event.target.value),
                })),
              h('div', { className: 'av-impact-graph-list' },
                filteredCommits.length
                  ? filteredCommits.map(renderCommitRow)
                  : h('div', { className: 'av-impact-graph-empty' }, graph.commits.length ? tr('没有匹配的提交。', 'No matching commits.') : tr('仓库还没有提交。', 'The repository has no commits yet.'))),
            h('div', { className: 'av-pc-dialog-foot' },
              h('span', null, tr('仅比较已提交的 commit，差异方向为 基准 → 目标。', 'Only committed changes are compared, from base to head.')),
              h('div', null,
                h('button', { className: 'av-btn', type: 'button', onClick: () => setPickerOpen(false) }, tr('取消', 'Cancel')),
                h('button', { className: 'av-btn primary', type: 'button', disabled: busy || !baseRef || !headRef || baseRef === headRef || job?.status === 'running', onClick: analyze },
                  busy ? tr('分析中…', 'Analyzing…') : tr('开始对比', 'Compare'))))))) : null);
    }

    function ProjectDetailView({ project, onChanged, onSubpage, options, platformUrl, modelSelection, modelCatalog, syncEnabled, platformHealth, refreshToken, appConfig = null }) {
      const [detail, setDetail] = useState(null);
      const [version, setVersion] = useState(null);
      const [snapshot, setSnapshot] = useState(null);
      const [tab, setTab] = useState(() => {
        const stored = window.localStorage.getItem('arcvista.projectTab');
        return stored === 'modules' ? 'portrait' : stored || 'overview';
      });
      const [loading, setLoading] = useState(true);
      const [tabsStuck, setTabsStuck] = useState(false);
      const tabsRef = useRef(null);
      const [busy, setBusy] = useState(false);
      const [syncing, setSyncing] = useState(false);
      const [syncMessage, setSyncMessage] = useState('');
      const [graphBusy, setGraphBusy] = useState(false);
      const [graphJob, setGraphJob] = useState(null);
      const [graphArtifact, setGraphArtifact] = useState(null);
      const [graphFile, setGraphFile] = useState(null);
      const [graphifyGraph, setGraphifyGraph] = useState(null);
      const [graphifyReport, setGraphifyReport] = useState('');
      const [graphifyLoading, setGraphifyLoading] = useState(false);
      const [graphifyError, setGraphifyError] = useState('');
      const [graphOpenBusy, setGraphOpenBusy] = useState(false);
      const [graphOpenError, setGraphOpenError] = useState('');
      const [graphClock, setGraphClock] = useState(Date.now());
      const [compareOpen, setCompareOpen] = useState(false);
      const [compareReports, setCompareReports] = useState([]);
      const [compareBusy, setCompareBusy] = useState(false);
      const [compareError, setCompareError] = useState('');
      const [compareFrom, setCompareFrom] = useState('');
      const [compareTo, setCompareTo] = useState('');
      const [reportView, setReportView] = useState(null);
      const [archify, setArchify] = useState(null);
      const [archifyState, setArchifyState] = useState('idle');
      const [archifyBusy, setArchifyBusy] = useState(false);
      const [archifyDialogOpen, setArchifyDialogOpen] = useState(false);
      const [archifyTarget, setArchifyTarget] = useState(null);
      const [archifyFormError, setArchifyFormError] = useState('');
      const [artifactEpoch, setArtifactEpoch] = useState(0);
      const [archifyForm, setArchifyForm] = useState({ provider: '', model: '', reasoningEffort: '', contextMode: 'default', customPrompt: '' });
      const [clock, setClock] = useState(Date.now());
      const [error, setError] = useState('');
      const [config, setConfig] = useState({
        projectType: project.projectType || 'mixed',
        tags: Array.isArray(project.tags) ? project.tags : [],
        enabledModules: Array.isArray(project.enabledModules) && project.enabledModules.length ? project.enabledModules : ['overview', 'portrait', 'codegraph', 'endpoints', 'conventions', 'wiki', 'process', 'impact', 'workflow'],
      });
      useEffect(() => {
        const tabs = tabsRef.current;
        const page = tabs?.closest('.av-page');
        if (!tabs || !page) return undefined;
        const sync = () => {
          const stuck = tabs.getBoundingClientRect().top <= page.getBoundingClientRect().top + 1;
          setTabsStuck((previous) => (previous === stuck ? previous : stuck));
        };
        sync();
        page.addEventListener('scroll', sync, { passive: true });
        window.addEventListener('resize', sync);
        return () => {
          page.removeEventListener('scroll', sync);
          window.removeEventListener('resize', sync);
        };
      }, [reportView]);
      const [moduleOpen, setModuleOpen] = useState(false);
      const [moduleDraft, setModuleDraft] = useState(config.enabledModules);
      const [moduleSaving, setModuleSaving] = useState(false);
      const [moduleError, setModuleError] = useState('');
      const [reanalysis, setReanalysis] = useState([]);
      const [configOpen, setConfigOpen] = useState(false);
      const [configDraftType, setConfigDraftType] = useState(config.projectType);
      const [configDraftTags, setConfigDraftTags] = useState(config.tags);
      const [configTagInput, setConfigTagInput] = useState('');
      const [configSaving, setConfigSaving] = useState(false);
      const [typeConfirmOpen, setTypeConfirmOpen] = useState(false);
      const [configError, setConfigError] = useState('');
      const [workflowData, setWorkflowData] = useState(null);
      const [workflowLoading, setWorkflowLoading] = useState(tab === 'workflow');
      const [workflowError, setWorkflowError] = useState('');
      const [workflowLoaded, setWorkflowLoaded] = useState(false);
      const [workflowTick, setWorkflowTick] = useState(0);
      const [workflowDrawer, setWorkflowDrawer] = useState(null);
      const [workflowImage, setWorkflowImage] = useState(null);
      const [workflowFilter, setWorkflowFilter] = useState('all');
      const [workflowSelectedId, setWorkflowSelectedId] = useState(null);
      const [workflowDetail, setWorkflowDetail] = useState(null);
      const [workflowDetailLoading, setWorkflowDetailLoading] = useState(false);
      const [workflowDetailError, setWorkflowDetailError] = useState('');
      // Bumped for every drawer request and every close, so a late response can
      // never re-open the drawer or overwrite a newer change request.
      const workflowDrawerToken = useRef(0);
      const workflowDrawerCloseRef = useRef(null);
      const workflowDrawerReturnFocus = useRef(null);
      const closeWorkflowDrawer = () => {
        workflowDrawerToken.current += 1;
        setWorkflowDrawer(null);
      };
      useEffect(() => {
        // A different project must never show the previous catalog or keep the
        // previous project's drawer open while the new fetch is in flight.
        workflowDrawerToken.current += 1;
        setWorkflowDrawer(null);
        setWorkflowData(null);
        setWorkflowLoaded(false);
        setWorkflowError('');
        setWorkflowLoading(tab === 'workflow');
        setWorkflowSelectedId(null);
        setWorkflowDetail(null);
        setWorkflowImage(null);
      }, [project.id]);
      useEffect(() => {
        if (!workflowImage) return undefined;
        const onKey = (event) => { if (event.key === 'Escape') setWorkflowImage(null); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
      }, [workflowImage]);

      const loadDetail = async (preferLatest = false) => {
        setLoading(true); setError('');
        try {
          const response = await fetchWithTimeout(`/arcvista/api/projects/${encodeURIComponent(project.id)}`, {}, 15000);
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
        const next = {
          projectType: project.projectType || 'mixed',
          tags: Array.isArray(project.tags) ? project.tags : [],
          enabledModules: Array.isArray(project.enabledModules) && project.enabledModules.length ? project.enabledModules : ['overview', 'portrait', 'codegraph', 'endpoints', 'conventions', 'wiki', 'process', 'impact', 'workflow'],
        };
        setConfig(next);
        setModuleDraft(next.enabledModules);
        setModuleOpen(false);
        setReanalysis([]);
      }, [project.id]);
      useEffect(() => {
        onSubpage?.(reportView ? tr('版本对比', 'Version compare') : null);
        return () => onSubpage?.(null);
      }, [reportView]);
      useEffect(() => { try { window.localStorage.setItem('arcvista.projectTab', tab); } catch { /* ignore */ } }, [tab]);

      const lastRefresh = useRef(0);
      useEffect(() => {
        if (!refreshToken || refreshToken === lastRefresh.current) return;
        lastRefresh.current = refreshToken;
        loadDetail(true);
      }, [refreshToken]);

      useEffect(() => {
        let alive = true;
        fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/codegraph`)
          .then((response) => response.ok ? response.json() : null)
          .then((data) => {
            if (!alive || !data) return;
            if (data.job) setGraphJob(data.job);
            if (data.artifact) setGraphArtifact(data.artifact);
            if (data.graphFile) setGraphFile(data.graphFile);
          })
          .catch(() => {});
        return () => { alive = false; };
      }, [project.id, version, refreshToken]);

      useEffect(() => {
        if (!graphJob || !['queued', 'running'].includes(graphJob.status)) return undefined;
        let alive = true;
        const tick = async () => {
          try {
            const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/codegraph`);
            const data = await response.json().catch(() => null);
            if (!alive || !data) return;
            if (data.job) setGraphJob(data.job);
            if (data.artifact) setGraphArtifact(data.artifact);
            if (data.graphFile) setGraphFile(data.graphFile);
            if (data.job?.status === 'ready') {
              setSyncMessage(`代码图谱已生成${data.job.durationMs ? ` · ${afDuration(data.job.durationMs)}` : ''}`);
              await loadDetail(true);
              onChanged?.();
            } else if (data.job?.status === 'failed') {
              setSyncMessage(data.job.error || '代码图谱构建失败');
              onChanged?.();
            }
          } catch { /* keep polling */ }
        };
        tick();
        const timer = window.setInterval(tick, 1500);
        return () => { alive = false; window.clearInterval(timer); };
      }, [graphJob?.status, project.id]);

      useEffect(() => {
        if (!graphJob || !['queued', 'running'].includes(graphJob.status)) return undefined;
        const timer = window.setInterval(() => setGraphClock(Date.now()), 1000);
        return () => window.clearInterval(timer);
      }, [graphJob?.status]);
      useEffect(() => {
        if (!version) {
          setArchify(null);
          setArchifyState('idle');
          return undefined;
        }
        let alive = true;
        setArchifyState('loading');
        fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/archify?version=${encodeURIComponent(version)}`)
          .then(async (response) => {
            const data = await response.json().catch(() => null);
            if (!response.ok) return { available: false, status: 'missing', version, error: data?.message || data?.error || `HTTP ${response.status}` };
            return data;
          })
          .then((data) => {
            if (!alive) return;
            setArchify(data || { available: false, status: 'missing', version });
            setArchifyState(data?.available ? 'ready' : (data?.status || 'missing'));
          })
          .catch(() => {
            if (alive) {
              setArchify({ available: false, status: 'missing', version, error: '无法读取架构产物' });
              setArchifyState('missing');
            }
          });
        return () => { alive = false; };
      }, [project.id, version, refreshToken]);
      useEffect(() => {
        if (!version) { setSnapshot(null); return undefined; }
        let alive = true;
        fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/snapshots/${encodeURIComponent(version)}`)
          .then((response) => response.ok ? response.json() : Promise.reject(new Error('读取快照失败')))
          .then((data) => { if (alive) setSnapshot(data); })
          .catch(() => { if (alive) setSnapshot(null); });
        return () => { alive = false; };
      }, [project.id, version]);
      useEffect(() => {
        if (tab !== 'workflow') return undefined;
        let alive = true;
        setWorkflowLoading(true);
        setWorkflowError('');
        fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/workflow${workflowTick ? '?refresh=1' : ''}`, { cache: 'no-store' })
          .then(async (response) => {
            const data = await response.json().catch(() => null);
            if (!response.ok) throw new Error(data?.message || data?.error || `HTTP ${response.status}`);
            return data;
          })
          .then((data) => { if (alive) setWorkflowData(data); })
          .catch((failure) => { if (alive) { setWorkflowData(null); setWorkflowError(String(failure?.message || failure)); } })
          .finally(() => { if (alive) { setWorkflowLoading(false); setWorkflowLoaded(true); } });
        return () => { alive = false; };
      }, [tab, project.id, workflowTick, refreshToken]);
      useEffect(() => {
        if (!workflowData?.catalog) return;
        const all = workflowData.catalog.changes || [];
        const scoped = workflowFilter === 'archived'
          ? all.filter((change) => change.status === 'archived')
          : workflowFilter === 'all'
            ? all
            : all.filter((change) => change.status !== 'archived');
        if (!scoped.some((change) => change.id === workflowSelectedId)) {
          setWorkflowSelectedId(scoped[0]?.id || null);
        }
      }, [workflowData, workflowFilter, workflowSelectedId]);
      useEffect(() => {
        if (tab !== 'workflow' || !workflowSelectedId) {
          setWorkflowDetail(null);
          setWorkflowDetailError('');
          return undefined;
        }
        let alive = true;
        setWorkflowDetail(null);
        setWorkflowDetailLoading(true);
        setWorkflowDetailError('');
        fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/workflow/change?id=${encodeURIComponent(workflowSelectedId)}`, { cache: 'no-store' })
          .then(async (response) => {
            const data = await response.json().catch(() => null);
            if (!response.ok) throw new Error(data?.message || data?.error || `HTTP ${response.status}`);
            return data;
          })
          .then((data) => { if (alive) setWorkflowDetail(data); })
          .catch((failure) => { if (alive) { setWorkflowDetail(null); setWorkflowDetailError(String(failure?.message || failure)); } })
          .finally(() => { if (alive) setWorkflowDetailLoading(false); });
        return () => { alive = false; };
      }, [tab, project.id, workflowSelectedId, workflowTick, refreshToken]);
      useEffect(() => {
        if (!workflowDrawer) return undefined;
        const returnFocus = typeof document !== 'undefined' ? document.activeElement : null;
        workflowDrawerReturnFocus.current = returnFocus;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        const onKeyDown = (event) => {
          if (event.key !== 'Escape') return;
          event.stopPropagation();
          closeWorkflowDrawer();
        };
        document.addEventListener('keydown', onKeyDown);
        const focusTimer = window.setTimeout(() => { workflowDrawerCloseRef.current?.focus?.(); }, 0);
        return () => {
          document.removeEventListener('keydown', onKeyDown);
          document.body.style.overflow = previousOverflow;
          window.clearTimeout(focusTimer);
          const target = workflowDrawerReturnFocus.current || returnFocus;
          workflowDrawerReturnFocus.current = null;
          if (target && typeof target.focus === 'function') target.focus();
        };
      }, [workflowDrawer != null]);
      useEffect(() => {
        if (detail?.analysisStatus !== 'running') return undefined;
        let alive = true;
        const tick = async () => {
          try {
            const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}`);
            if (!response.ok || !alive) return;
            const data = await response.json();
            setDetail(data);
            const latest = data.snapshots?.[0]?.version;
            if (latest && data.analysisStatus !== 'running') setVersion(latest);
            else if (latest) setVersion((current) => current || latest);
          } catch { /* keep polling */ }
        };
        const timer = setInterval(tick, 1200);
        tick();
        return () => { alive = false; clearInterval(timer); };
      }, [detail?.analysisStatus, project.id]);

      const analyze = async () => {
        if (detail?.analysisStatus === 'running') { setError(tr('项目正在分析中，请等待当前分析完成。','This project is already being analyzed.')); return; }
        setBusy(true); setError('');
        try {
          const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/analyze?background=1`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ background: true, useModel: Boolean(options?.useModel), commit: false, modelSelection, maxTokens: options?.modelMaxTokens, modelTimeoutMs: options?.modelTimeoutMs }) });
          const data = await response.json();
          if (!response.ok) throw new Error(data.message || data.error || '分析启动失败');
          setDetail((current) => ({ ...(current || project), analysisStatus: 'running', analysisProgress: data.progress || 5, analysisStage: data.stage || '准备扫描', analysisError: null }));
          onChanged?.();
          setTab('overview');
        } catch (failure) { setError(String(failure.message || failure)); }
        finally { setBusy(false); }
      };

      const applyModules = async () => {
        if (moduleSaving) return;
        setModuleSaving(true); setModuleError('');
        try {
          const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/config`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ enabledModules: moduleDraft }),
          });
          const data = await response.json().catch(() => null);
          if (!response.ok) throw new Error(data?.message || data?.error || '保存模块失败');
          setConfig((current) => ({ ...current, enabledModules: data.project.enabledModules }));
          setModuleDraft(data.project.enabledModules);
          setModuleOpen(false);
          if (data.needsReanalysis?.length) setReanalysis(data.needsReanalysis);
          onChanged?.();
        } catch (failure) { setModuleError(String(failure?.message || failure)); }
        finally { setModuleSaving(false); }
      };

      const openConfigDialog = () => {
        setConfigDraftType(config.projectType);
        setConfigDraftTags(config.tags);
        setConfigTagInput('');
        setConfigError('');
        setConfigOpen(true);
      };

      const saveConfig = async (skipTypeConfirm = false) => {
        if (configSaving) return;
        const typeChanged = configDraftType !== config.projectType;
        if (typeChanged && !skipTypeConfirm) { setTypeConfirmOpen(true); return; }
        setTypeConfirmOpen(false);
        setConfigSaving(true); setConfigError('');
        try {
          const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/config`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ projectType: configDraftType, tags: configDraftTags }),
          });
          const data = await response.json().catch(() => null);
          if (!response.ok) throw new Error(data?.message || data?.error || '保存项目信息失败');
          setConfig({ projectType: data.project.projectType, tags: data.project.tags, enabledModules: data.project.enabledModules });
          setModuleDraft(data.project.enabledModules);
          setConfigOpen(false);
          if (data.needsReanalysis?.length) setReanalysis(data.needsReanalysis);
          onChanged?.();
        } catch (failure) { setConfigError(String(failure?.message || failure)); }
        finally { setConfigSaving(false); }
      };

      const toggleConfigTag = (tag) => {
        setConfigDraftTags((current) => current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag]);
      };
      const addConfigTag = () => {
        const value = configTagInput.trim().slice(0, 40);
        if (!value) return;
        setConfigDraftTags((current) => current.some((item) => item.toLowerCase() === value.toLowerCase()) ? current : [...current, value]);
        setConfigTagInput('');
      };

      const syncPlatform = async () => {
        if (!syncEnabled || !version || platformHealth.status !== 'online') return;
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
          setWorkflowTick((value) => value + 1);
          onChanged?.();
        } catch (failure) { setSyncMessage(String(failure.message || failure)); }
        finally { setSyncing(false); }
      };

      const openWorkflowGuide = async () => {
        const token = ++workflowDrawerToken.current;
        setWorkflowDrawer({ mode: 'guide', loading: true, markdown: '', assetsBase: '', updatedAt: workflowData?.guide?.updatedAt || null, error: '' });
        try {
          const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/workflow/guide`, { cache: 'no-store' });
          const data = await response.json().catch(() => null);
          if (token !== workflowDrawerToken.current) return;
          if (!response.ok) throw new Error(data?.message || data?.error || `HTTP ${response.status}`);
          setWorkflowDrawer({ mode: 'guide', loading: false, markdown: data?.markdown || '', assetsBase: data?.assetsBase || '', updatedAt: data?.updatedAt || workflowData?.guide?.updatedAt || null, error: '' });
        } catch (failure) {
          if (token !== workflowDrawerToken.current) return;
          setWorkflowDrawer({ mode: 'guide', loading: false, markdown: '', assetsBase: '', updatedAt: workflowData?.guide?.updatedAt || null, error: String(failure?.message || failure) });
        }
      };

      const selectWorkflowChange = (change) => {
        setWorkflowSelectedId(change.id);
      };

      const openWorkflowArtifact = (artifact) => {
        const detailed = workflowDetail?.artifacts?.find((item) => item.key === artifact.key);
        if (!detailed?.content) return;
        workflowDrawerToken.current += 1;
        setWorkflowDrawer({
          mode: 'artifact',
          title: artifact.label || artifact.path,
          markdown: detailed.content,
          assetsBase: '',
          truncated: Boolean(detailed.truncated),
          error: '',
        });
      };

      const buildCodeGraph = async () => {
        setGraphBusy(true); setSyncMessage('');
        try {
          const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/codegraph`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ modelSelection, maxTokens: options?.modelMaxTokens, modelTimeoutMs: options?.modelTimeoutMs }),
          });
          const data = await response.json().catch(() => null);
          if (!response.ok) throw new Error(data?.message || data?.error || '代码图谱构建失败');
          if (data?.job) setGraphJob(data.job);
          setSyncMessage(data?.started ? '已开始构建代码图谱' : '构建任务已在运行');
        } catch (failure) { setSyncMessage(String(failure.message || failure)); }
        finally { setGraphBusy(false); }
      };

      const openCompare = async () => {
        const current = version || snapshots[0]?.version;
        const previous = snapshots.find((item) => item.version !== current)?.version;
        if (!current || !previous) return;
        setCompareOpen(true); setCompareFrom(previous); setCompareTo(current);
        setCompareError(''); setCompareBusy(false);
        try {
          const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/compare-reports`);
          const data = await response.json().catch(() => null);
          setCompareReports(response.ok ? (data?.items || []) : []);
        } catch { setCompareReports([]); }
      };

      const startCompare = async () => {
        if (!compareFrom || !compareTo || compareFrom === compareTo) {
          setCompareError(tr('请选择两个不同的快照。', 'Choose two different snapshots.'));
          return;
        }
        setCompareBusy(true); setCompareError('');
        try {
          const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/compare-report`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              from: compareFrom,
              to: compareTo,
              maxTokens: options?.modelMaxTokens,
              modelTimeoutMs: options?.modelTimeoutMs,
              modelSelection,
            }),
          });
          const data = await response.json().catch(() => null);
          if (!response.ok || !data?.report) throw new Error(data?.message || data?.error || tr('生成对比报告失败', 'Failed to generate comparison report'));
          setReportView(data);
          setCompareOpen(false);
          setCompareReports((items) => [data, ...items.filter((item) => !(item.from === data.from && item.to === data.to))]);
        } catch (failure) {
          setCompareError(String(failure?.message || failure));
        } finally {
          setCompareBusy(false);
        }
      };

      const viewCompareReport = (item) => {
        setReportView(item);
        setCompareOpen(false);
      };

      const payload = snapshot?.payload || null;
      const snapshots = detail?.snapshots || [];
      const techStack = payload?.frameworks?.length ? payload.frameworks : (project.stack || []);
      const projectDescription = cleanProjectDescription(detail?.description || project.description);
      const platformOnline = platformHealth.status === 'online';
      const requirements = payload?.requirements || [];
      const modules = payload?.modules || [];
      const endpoints = payload?.endpoints || [];
      const risks = payload?.risks || [];
      const map = payload?.map;
      const git = detail?.git?.isRepo ? detail.git : payload?.git;
      const codeGraph = payload?.codeGraph || null;
      const unitNames = new Map((payload?.units || []).map((unit) => [unit.id, unit.name]));
      const hasBackend = Boolean(map?.services?.length || map?.gateway || modules.some((module) => /后端|backend/i.test(`${module.unit || ''} ${module.type || ''}`)));
      const fallbackModules = [
        { id: 'overview', label: '概览', labelEn: 'Overview', description: '健康度与关键指标', descriptionEn: 'Health and key metrics', removable: false },
        { id: 'portrait', label: '系统画像', labelEn: 'Portrait', description: '系统架构与节点下钻', descriptionEn: 'Architecture and drilldown', removable: true },
        { id: 'codegraph', label: '代码图谱', labelEn: 'Code graph', description: 'Graphify 代码关系图', descriptionEn: 'Graphify relationship graph', removable: true },
        { id: 'endpoints', label: '接口清单', labelEn: 'Endpoints', description: '接口、服务与鉴权', descriptionEn: 'Routes, services and auth', removable: true },
        { id: 'conventions', label: '规范', labelEn: 'Conventions', description: '按语言的静态规则', descriptionEn: 'Static rules by language', removable: true },
        { id: 'wiki', label: '业务 Wiki', labelEn: 'Business Wiki', description: '业务 Wiki 条目', descriptionEn: 'Business Wiki entries', removable: true },
        { id: 'process', label: '业务流程', labelEn: 'Business process', description: '业务域与流程图', descriptionEn: 'Business domains and flow graphs', removable: true },
        { id: 'impact', label: '影响分析', labelEn: 'Impact analysis', description: '分支差异影响分析报告', descriptionEn: 'Branch diff impact report', removable: true },
        { id: 'workflow', label: '工作流 (Comet)', labelEn: 'Workflow (Comet)', description: 'Comet / OpenSpec 工作流', descriptionEn: 'Comet / OpenSpec workflows', removable: true },
      ];
      const fallbackTypes = [
        { id: 'mixed', label: '混合型', labelEn: 'Mixed', description: '多渠道前端 + 后端微服务', descriptionEn: 'Multi-channel frontend + backend services' },
        { id: 'backend', label: '纯后端', labelEn: 'Backend', description: '只有服务端代码', descriptionEn: 'Server-side code only' },
        { id: 'frontend', label: '纯前端', labelEn: 'Frontend', description: '只有客户端/页面代码', descriptionEn: 'Client/page code only' },
      ];
      const moduleCatalog = appConfig?.modules?.length ? appConfig.modules : fallbackModules;
      const typeOptions = appConfig?.projectTypes?.length ? appConfig.projectTypes : fallbackTypes;
      const typeLabel = (id) => {
        const type = typeOptions.find((item) => item.id === id);
        return type ? tr(type.label, type.labelEn) : id;
      };
      const defaultModulesFor = (typeId) => {
        const defaults = appConfig?.defaults?.[typeId];
        if (Array.isArray(defaults) && defaults.length) return defaults;
        return typeId === 'frontend'
          ? ['overview', 'portrait', 'codegraph', 'conventions', 'wiki', 'process', 'impact', 'workflow']
          : ['overview', 'portrait', 'codegraph', 'endpoints', 'conventions', 'wiki', 'process', 'impact', 'workflow'];
      };
      const tabs = moduleCatalog
        .filter((module) => module.id === 'overview' || config.enabledModules.includes(module.id))
        .map((module) => [module.id, tr(module.label, module.labelEn)]);
      useEffect(() => {
        if (!tabs.some(([key]) => key === tab)) setTab('overview');
      }, [config.enabledModules, tab]);

      const overview = h('div', { className: 'av-section' },
        h('div', { className: 'av-kv' },
          h('div', null, h('span', null, tr('健康度','Health')), h('b', null, snapshot?.health ?? '—')),
          hasBackend && h('div', null, h('span', null, tr('接口','Endpoints')), h('b', null, endpoints.length || '—')),
          h('div', null, h('span', null, tr('模块','Modules')), h('b', null, modules.length || '—')),
          h('div', null, h('span', null, tr('风险','Risks')), h('b', null, risks.length || snapshot?.riskCount || 0)),
          h('div', null, h('span', null, '能力覆盖'), h('b', null, `${snapshot?.coverage ?? 0}%`)),
          h('div', null, h('span', null, '代码图谱'), h('b', null, map?.codeGraph ? `${map.codeGraph.crossUnitEdges} 条边` : '未接入'))),
        h('div', { className: 'av-section-head' }, tr('在途需求','Active requirements'), h('span', null, `${requirements.length} 个`)),
        h(Table, {
          columns: [
            { key: 'title', label: '需求', width: 'minmax(200px,2fr)', render: (row) => h('b', null, row.title) },
            { key: 'owner', label: tr('负责人','Owner'), width: '90px', render: (row) => row.ownerName || '未指定' },
            { key: 'stage', label: tr('阶段','Stage'), width: '70px' },
            { key: 'progress', label: tr('进度','Progress'), width: '110px', render: (row) => h('div', { className: 'av-progress', title: `${row.progress || 0}%` }, h('i', { style: { width: `${row.progress || 0}%` } })) },
          ],
          rows: requirements,
          empty: '还没有同步 SDD 需求',
        }),
        h('div', { className: 'av-section-head' }, tr('架构风险','Architecture risks'), h('span', null, `${risks.length} 条`)),
        risks.length ? risks.map((risk, index) => h('div', { className: 'av-risk', key: risk.id || index },
          h('span', { style: { color: 'var(--dsw-alias-state-warn-primary)' } }, '▲'),
          h('div', null, h('strong', null, risk.title), h('span', null, risk.detail)),
          h('em', { style: { fontStyle: 'normal', fontSize: 10, color: 'var(--dsw-alias-label-secondary)' } }, risk.severity || ''))) : h('div', { className: 'av-empty' }, '没有发现架构风险'));

      const openArchifyDialog = (target = null) => {
        if (!version) return;
        const nextTarget = target && typeof target === 'object' && target.nodeId
          ? {
            nodeId: String(target.nodeId),
            nodePath: Array.isArray(target.nodePath) ? target.nodePath.map(String) : [],
            label: String(target.label || target.nodeId),
          }
          : null;
        setArchifyTarget(nextTarget);
        setArchifyFormError('');
        const providers = modelCatalog?.providers || [];
        const provider = archifyForm.provider || modelSelection?.provider || modelCatalog?.current?.provider || providers[0]?.id || '';
        const providerInfo = providers.find((item) => item.id === provider);
        const model = archifyForm.model || modelSelection?.model || modelCatalog?.current?.model || providerInfo?.models?.[0]?.id || '';
        setArchifyForm((current) => ({
          ...current,
          provider,
          model,
          reasoningEffort: modelSelection?.reasoningEffort || '',
        }));
        setArchifyDialogOpen(true);
      };
      const startArchitectureGeneration = async () => {
        if (!version || archifyBusy) return;
        const target = archifyTarget;
        setArchifyBusy(true);
        setArchifyFormError('');
        if (!target) setArchifyState('loading');
        try {
          const body = {
            version,
            contextMode: archifyForm.contextMode,
            customPrompt: archifyForm.customPrompt,
            maxTokens: options?.modelMaxTokens,
            modelTimeoutMs: options?.modelTimeoutMs,
          };
          if (target) {
            body.nodeId = target.nodeId;
            body.nodePath = target.nodePath || [];
          }
          if (archifyForm.provider && archifyForm.model) {
            body.modelSelection = {
              provider: archifyForm.provider,
              model: archifyForm.model,
              ...(archifyForm.reasoningEffort ? { reasoningEffort: archifyForm.reasoningEffort } : {}),
            };
          }
          const endpoint = target
            ? `/arcvista/api/projects/${encodeURIComponent(project.id)}/archify/drilldown`
            : `/arcvista/api/projects/${encodeURIComponent(project.id)}/archify`;
          const response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          });
          const data = await response.json().catch(() => null);
          if (!response.ok) throw new Error(data?.message || data?.error || `HTTP ${response.status}`);
          if (target) {
            setArchifyDialogOpen(false);
            setArchifyTarget(null);
            // Remount the portrait view so the drill stack returns to the parent
            // level, where the node badge now shows the new running/ready job.
            setArtifactEpoch((value) => value + 1);
            return;
          }
          const next = data || { available: false, status: 'failed', version, error: '生成失败' };
          if (data?.started && (!next.status || next.status === 'missing')) next.status = 'queued';
          if (!next.available && !next.error) next.error = data?.message || data?.error || null;
          setArchify(next);
          setArchifyState(next.available ? 'ready' : (next.status || 'failed'));
          setArchifyDialogOpen(false);
          setArchifyTarget(null);
        } catch (failure) {
          setArchifyFormError(String(failure?.message || failure));
          if (!target) {
            setArchify({ available: false, status: 'failed', version, error: String(failure?.message || failure) });
            setArchifyState('failed');
          }
        } finally {
          setArchifyBusy(false);
        }
      };
      const archifyForVersion = archify && (!version || archify.version === version) ? archify : null;
      const gitRemote = git?.remote || archifyForVersion?.repository?.url || null;
      const gitBranch = git?.branch || snapshot?.branch || null;
      const gitCommit = git?.commit || snapshot?.commit || null;
      const archifyHostHint = /404|not_found|unavailable/i.test(String(archifyForVersion?.error || ''));
      const archifyStatus = archifyForVersion?.status || archifyState;
      const archifyRunning = archifyStatus === 'queued' || archifyStatus === 'running';
      const archifyStartedMs = archifyForVersion?.startedAt ? new Date(archifyForVersion.startedAt).getTime() : null;
      const archifyElapsed = archifyStartedMs ? Math.max(0, clock - archifyStartedMs) : (archifyForVersion?.elapsedMs || 0);
      const archifyProgress = Number.isFinite(Number(archifyForVersion?.progress))
        ? Math.max(0, Math.min(100, Number(archifyForVersion.progress)))
        : (archifyStatus === 'queued' ? 0 : archifyRunning ? 20 : 100);
      const archifyStages = Array.isArray(archifyForVersion?.stages) ? archifyForVersion.stages : [];
      const archifyModelLabel = archifyForVersion?.model?.model
        ? `${archifyForVersion.model.provider ? `${archifyForVersion.model.provider} / ` : ''}${archifyForVersion.model.model}`
        : tr('跟随 DSH 默认', 'DSH default');
      useEffect(() => {
        if (!archifyRunning) return undefined;
        const timer = window.setInterval(() => setClock(Date.now()), 1000);
        return () => window.clearInterval(timer);
      }, [archifyRunning]);
      useEffect(() => {
        if (!version || !archifyRunning) return undefined;
        let alive = true;
        const tick = async () => {
          try {
            const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/archify?version=${encodeURIComponent(version)}`);
            const data = await response.json().catch(() => null);
            if (!alive || !data) return;
            setArchify(data);
            setArchifyState(data.available ? 'ready' : (data.status || 'missing'));
          } catch { /* keep polling */ }
        };
        const timer = window.setInterval(tick, 2000);
        tick();
        return () => { alive = false; window.clearInterval(timer); };
      }, [project.id, version, archifyRunning]);
      const archifyStageChips = archifyStages.slice(-7).map((stage, index) => h('span', {
        key: `${stage.key || index}-${stage.startedAt || index}`,
        className: `av-af-stage ${stage.status === 'ok' ? 'ok' : stage.status === 'failed' ? 'failed' : 'running'}`,
      }, `${stage.status === 'ok' ? '✓' : stage.status === 'failed' ? '×' : '•'} ${stage.label || stage.key}${stage.durationMs ? ` · ${afDuration(stage.durationMs)}` : ''}`));
      const archifyFailureAdvice = archifyRepairAdvice(archifyForVersion?.error || archify?.error, archifyStatus);
      const portraitStateView = !version
        ? h('div', { className: 'av-af-state' },
          h('b', null, tr('还没有快照', 'No snapshot yet')),
          h('p', null, tr('先完成一次分析；快照写入后架构图会在后台生成。', 'Run an analysis first; the architecture is generated in the background after the snapshot is written.')))
        : archifyState === 'loading'
          ? h('div', { className: 'av-af-state loading' },
            h('span', { className: 'av-analysis-dot' }),
            h('b', null, tr('读取架构任务状态', 'Reading architecture job')),
            h('p', null, tr('任务状态会自动刷新', 'Status refreshes automatically')))
          : archifyRunning
            ? h('div', { className: 'av-af-state running' },
              h('div', { className: 'av-af-progress-head' }, h('b', null, archifyStatus === 'queued' ? tr('排队等待生成', 'Queued') : tr('正在生成系统架构图', 'Generating architecture')), h('em', null, `${archifyProgress}%`)),
              h('div', { className: 'av-progress' }, h('i', { style: { width: `${archifyProgress}%` } })),
              h('div', { className: 'av-af-meta-line' }, `${archifyForVersion?.stageLabel || tr('准备中', 'Preparing')} · ${tr('已用', 'Elapsed')} ${afDuration(archifyElapsed)} · ${archifyModelLabel}${archifyForVersion?.attempts ? ` · ${tr('第', 'Attempt')} ${archifyForVersion.attempts} ${tr('次 Archify 调用', 'Archify call')}` : ''}`),
              archifyStageChips.length ? h('div', { className: 'av-af-stages' }, archifyStageChips) : null,
              archifyStages.length ? h(ArchifyProcess, { stages: archifyStages, defaultOpen: true }) : null,
              h('p', { className: 'av-af-state-note' }, tr('任务在本地 Host 后台运行，离开页面不会中断。生成完成后这里会自动加载。', 'Runs in the local host; leaving this page does not interrupt it. The diagram loads here when ready.')))
            : archifyStatus === 'failed' || archifyStatus === 'interrupted'
              ? h('div', { className: 'av-af-state' },
                h('b', null, archifyStatus === 'interrupted' ? tr('架构任务已中断', 'Architecture job interrupted') : tr('系统架构图生成失败', 'Architecture generation failed')),
                h('p', null, tr('这次分析的其他模块已经写入快照，可以单独重试系统架构图。', 'The rest of this analysis is saved; you can retry the architecture on its own.')),
                archifyForVersion?.error || archify?.error ? h('code', null, String(archifyForVersion?.error || archify?.error)) : null,
                archifyFailureAdvice.length ? h('div', { className: 'av-af-repair' },
                  h('strong', null, tr('修复建议', 'Repair suggestions')),
                  h('ul', null, archifyFailureAdvice.map((item, index) => h('li', { key: index }, item)))) : null,
                archifyStageChips.length ? h('div', { className: 'av-af-stages' }, archifyStageChips) : null,
                archifyStages.length ? h(ArchifyProcess, { stages: archifyStages, defaultOpen: true }) : null,
                h('p', { className: 'av-af-state-note' }, tr('如果刚更新过插件但仍失败，请重启 DSH 以加载新的插件宿主。', 'If this keeps failing after an update, restart DSH so the new plugin host is loaded.')),
                h('button', { className: 'av-btn primary', type: 'button', disabled: archifyBusy, onClick: () => openArchifyDialog(null) }, tr('重新生成', 'Regenerate')))
              : h('div', { className: 'av-af-state' },
                h('b', null, tr('该快照还没有系统架构图', 'No architecture for this snapshot')),
                h('p', null, tr('自动分析会用 Archify + DSH 模型为对应版本生成一次。也可以现在手动生成。', 'Automatic analysis generates one with Archify + the DSH model for this version. You can also generate it now.')),
                archifyForVersion?.error ? h('code', null, String(archifyForVersion.error)) : null,
                archifyHostHint ? h('p', { className: 'av-af-state-note' }, tr('插件宿主尚未加载架构接口，请先重启 DSH 再生成。', 'The plugin host has not loaded the architecture API yet. Restart DSH first.')) : null,
                h('button', { className: 'av-btn primary', type: 'button', disabled: archifyBusy, onClick: () => openArchifyDialog(null) }, tr('生成系统架构图', 'Generate architecture')));
      const archifyModelOptions = [];
      for (const provider of modelCatalog?.providers || []) {
        for (const model of provider.models || []) {
          archifyModelOptions.push({ value: `${provider.id}::${model.id}`, label: `${provider.name || provider.id} / ${model.name || model.id}` });
        }
      }
      const archifyModelValue = archifyForm.provider && archifyForm.model ? `${archifyForm.provider}::${archifyForm.model}` : '';
      const archifyDialog = archifyDialogOpen ? h('div', {
        className: 'av-folder-scrim',
        onClick: (event) => { if (event.target === event.currentTarget) setArchifyDialogOpen(false); },
      }, h('div', { className: 'av-arch-dialog' },
        h('div', { className: 'av-arch-dialog-head' },
          h('div', null,
            h('div', { className: 'av-kicker' }, archifyTarget ? 'ARCHIFY · SUB-ARCHITECTURE' : 'ARCHIFY · MANUAL'),
            h('h2', null, archifyTarget ? `${tr('重新生成子架构', 'Regenerate sub-architecture')} · ${archifyTarget.label}` : tr('单独生成系统架构图', 'Generate architecture')),
            h('p', null, archifyTarget
              ? tr(`当前模块：${archifyTarget.label}；只重新分析该节点，不重新生成总架构。`, `Current module: ${archifyTarget.label}; only this node is re-analyzed, not the whole system.`)
              : tr('选择模型、上下文范围和自定义提示词。', 'Choose the model, context scope and custom prompt.'))),
          h('button', { className: 'av-af-close', type: 'button', onClick: () => setArchifyDialogOpen(false), title: tr('关闭', 'Close') }, '×')),
        h('div', { className: 'av-arch-dialog-body' },
          h('div', { className: 'av-arch-target' },
            h('span', null, tr('当前模块', 'Current module')),
            h('b', null, archifyTarget ? archifyTarget.label : tr('整个系统架构', 'Whole system architecture')),
            archifyTarget ? h('code', null, ['系统架构', ...(archifyTarget.nodePath || []), archifyTarget.label].join(' / ')) : null),
          archifyFormError ? h('div', { className: 'av-arch-error' }, archifyFormError) : null,
          h('label', { className: 'av-arch-field' },
            h('span', null, tr('模型', 'Model')),
            h('select', { className: 'av-select', value: archifyModelValue, onChange: (event) => {
              const [provider, model] = event.target.value.split('::');
              setArchifyForm((current) => ({ ...current, provider: provider || '', model: model || '' }));
            } },
            h('option', { value: '' }, tr('跟随 DSH 默认', 'DSH default')),
            archifyModelOptions.map((option) => h('option', { key: option.value, value: option.value }, option.label)))),
          h('label', { className: 'av-arch-field' },
            h('span', null, tr('上下文', 'Context')),
            h('select', { className: 'av-select', value: archifyForm.contextMode, onChange: (event) => setArchifyForm((current) => ({ ...current, contextMode: event.target.value })) },
              h('option', { value: 'default' }, tr('扫描结构 + 关键配置 + 模块路径', 'Scan facts + configs + module paths')),
              h('option', { value: 'sources' }, tr('再加关键源码片段', 'Also include key source snippets')))),
          h('label', { className: 'av-arch-field' },
            h('span', null, tr('自定义提示词', 'Custom prompt')),
            h('textarea', { className: 'av-arch-textarea', rows: 4, maxLength: 4000, value: archifyForm.customPrompt, onChange: (event) => setArchifyForm((current) => ({ ...current, customPrompt: event.target.value })), placeholder: tr('例如：重点分析网关路由、鉴权、订单链路与数据边界；不要省略 stat 服务。', 'For example: focus on gateway routes, auth, order flow and data boundaries; do not omit the stat service.') }))),
        h('div', { className: 'av-arch-dialog-foot' },
          h('span', null, archifyTarget
            ? tr('只影响当前子架构，不影响总架构。', 'Only affects this sub-architecture, not the whole system.')
            : tr('自动分析使用默认方案；这里只影响本次手动生成。', 'Automatic analysis uses defaults; this only affects this manual run.')),
          h('div', null,
            h('button', { className: 'av-btn', type: 'button', onClick: () => setArchifyDialogOpen(false) }, tr('取消', 'Cancel')),
            h('button', { className: 'av-btn primary', type: 'button', disabled: archifyBusy, onClick: startArchitectureGeneration }, archifyBusy ? tr('启动中…', 'Starting…') : archifyTarget ? tr('重新生成子架构', 'Regenerate sub-architecture') : tr('开始生成', 'Start')))))) : null;
      const portraitView = archifyForVersion?.available
        ? h(ArchifyArtifactView, { artifact: archifyForVersion, projectId: project.id, maxTokens: options?.modelMaxTokens, modelTimeoutMs: options?.modelTimeoutMs, key: `${archifyForVersion.version}:${archifyForVersion.generatedAt}:${artifactEpoch}`, onRegenerate: openArchifyDialog, busy: archifyBusy })
        : h('div', { className: 'av-portrait' }, portraitStateView);
      useEffect(() => {
        if (tab !== 'codegraph' || !graphFile?.exists) {
          setGraphifyGraph(null); setGraphifyReport(''); setGraphifyLoading(false); setGraphifyError('');
          return undefined;
        }
        let alive = true;
        setGraphifyLoading(true); setGraphifyError('');
        const base = `/arcvista/api/projects/${encodeURIComponent(project.id)}/graphify`;
        Promise.all([
          fetch(`${base}/graph?maxNodes=1200`).then(async (response) => ({ ok: response.ok, data: await response.json().catch(() => null) })),
          fetch(`${base}/report`).then(async (response) => ({ ok: response.ok, data: await response.json().catch(() => null) })),
        ]).then(([graphResult, reportResult]) => {
          if (!alive) return;
          if (graphResult.ok && graphResult.data?.nodes) setGraphifyGraph(graphResult.data);
          else setGraphifyError(graphResult.data?.message || tr('读取 Graphify 图谱失败','Could not read the Graphify graph'));
          if (reportResult.ok && reportResult.data?.text) setGraphifyReport(reportResult.data.text);
        }).catch((failure) => {
          if (alive) setGraphifyError(String(failure?.message || failure));
        }).finally(() => {
          if (alive) setGraphifyLoading(false);
        });
        return () => { alive = false; };
      }, [tab, project.id, graphFile?.exists, graphFile?.updatedAt, version]);

      const graphRunning = Boolean(graphJob && ['queued', 'running'].includes(graphJob.status));
      const graphFailed = Boolean(graphJob && ['failed', 'interrupted'].includes(graphJob.status));
      const graphElapsedMs = graphJob?.startedAt
        ? Math.max(0, (graphJob.finishedAt ? new Date(graphJob.finishedAt).getTime() : graphClock) - new Date(graphJob.startedAt).getTime())
        : (graphJob?.elapsedMs || 0);
      const graphFileExists = Boolean(graphFile?.exists);
      const graphFilePath = graphFileExists ? graphFile.path : null;
      const graphOutputDir = `${project.path.replace(/\/$/, '')}/graphify-out/`;
      const graphifyHtmlPath = `${graphOutputDir}graph.html`;
      const graphArtifactReady = Boolean(codeGraph && graphFileExists);
      const graphArtifactMissing = Boolean(codeGraph) && graphFile != null && !graphFileExists;
      const graphArtifactForVersion = graphArtifact && (!version || graphArtifact.version === version) ? graphArtifact : null;
      const graphInsight = graphRunning || !graphFileExists ? null : (graphArtifactForVersion?.insight || (graphJob?.status === 'ready' ? graphJob?.insight : null));
      const graphDuration = graphJob?.status === 'ready' ? graphJob.durationMs : (graphArtifactForVersion?.durationMs ?? null);
      const graphPercent = Math.max(0, Math.min(100, Number(graphJob?.progress) || 0));
      const openGraphifyInBrowser = async () => {
        setGraphOpenBusy(true); setGraphOpenError('');
        try {
          const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/graphify/open`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: '{}',
          });
          const data = await response.json().catch(() => null);
          if (!response.ok) {
            if (response.status === 404 && data?.error === 'graphify_html_missing') throw new Error(tr('graphify-out/graph.html 尚未生成。','graphify-out/graph.html is not available yet.'));
            if (response.status === 404) throw new Error(tr('打开 graph.html 的 Host 接口尚未加载，请重启 DSH 后再试。','The host endpoint for graph.html is not loaded yet; restart DSH and try again.'));
            throw new Error(data?.message || data?.error || tr('打开 graph.html 失败','Failed to open graph.html'));
          }
        } catch (failure) {
          setGraphOpenError(String(failure?.message || failure));
        } finally {
          setGraphOpenBusy(false);
        }
      };

      const graphJobVisible = Boolean(graphJob && graphJob.status !== 'ready' && (graphRunning || graphFailed || !version || !graphJob.version || graphJob.version === version));
      const graphJobCard = graphJobVisible ? h('div', { className: `av-codegraph-job ${graphJob.status === 'interrupted' ? 'failed' : graphJob.status}` },
        h('div', { className: 'av-codegraph-job-head' },
          h('div', null,
            h('span', { className: 'av-kicker' }, 'GRAPHIFY · LLM'),
            h('b', null, graphRunning ? tr('正在构建代码图谱', 'Building the code graph') : graphFailed ? tr('代码图谱构建失败', 'Code graph build failed') : tr('代码图谱构建完成', 'Code graph build finished'))),
          h('em', null, graphRunning ? `${graphPercent}% · ${afDuration(graphElapsedMs)}` : afDuration(graphJob.durationMs || 0))),
        graphRunning ? h('div', { className: 'av-progress' }, h('i', { style: { width: `${graphPercent}%` } })) : null,
        h('p', { className: 'av-codegraph-job-stage' }, `${graphJob.stageLabel || ''}${graphJob.plan?.reason ? ` · ${graphJob.plan.reason}` : ''}`),
        (graphJob.stages || []).length ? h('div', { className: 'av-codegraph-stages' }, graphJob.stages.map((stage) => h('span', {
          key: stage.key,
          className: `av-codegraph-stage ${stage.status}`,
        }, `${stage.status === 'ok' ? '✓' : stage.status === 'failed' ? '×' : '•'} ${stage.label}${stage.durationMs ? ` · ${afDuration(stage.durationMs)}` : ''}`))) : null,
        (graphJob.attempts || []).length ? h('p', { className: 'av-codegraph-job-note' }, `${tr('尝试', 'Attempts')} ${graphJob.attempts.length} · ${graphJob.attempts.map((attempt) => `${attempt.flags.join(' ')}${attempt.status === 'failed' ? ` (${tr('失败','failed')})` : ''}`).join(' | ')}`) : null,
        graphJob.runtime?.version ? h('p', { className: 'av-codegraph-job-note' }, `Graphify ${graphJob.runtime.version} · ${graphJob.runtime.source || ''}`) : null,
        graphJob.error ? h('code', { className: 'av-codegraph-error' }, graphJob.error) : null,
        graphFailed ? h('button', { className: 'av-btn sm', type: 'button', disabled: graphBusy, onClick: buildCodeGraph }, tr('重试构建', 'Retry')) : null) : null;
      const graphInsightView = graphInsight ? h('div', { className: 'av-codegraph-insight' },
        h('div', { className: 'av-codegraph-insight-head' },
          h('b', null, tr('模型解读', 'Model reading')),
          graphInsight.meta?.model ? h('em', null, graphInsight.meta.model) : null),
        graphInsight.summary ? h('p', null, graphInsight.summary) : null,
        (graphInsight.hubs || []).length ? h('div', { className: 'av-codegraph-insight-group' }, h('span', null, tr('核心枢纽', 'Hubs')),
          (graphInsight.hubs || []).map((hub) => h('div', { key: hub.name }, h('b', null, hub.name), hub.why ? h('em', null, hub.why) : null))) : null,
        (graphInsight.risks || []).length ? h('div', { className: 'av-codegraph-insight-group' }, h('span', null, tr('依赖风险', 'Risks')),
          (graphInsight.risks || []).map((risk) => h('div', { key: risk }, h('em', null, risk)))) : null,
        (graphInsight.reading || []).length ? h('div', { className: 'av-codegraph-insight-group' }, h('span', null, tr('建议先读', 'Read first')),
          (graphInsight.reading || []).map((item) => h('div', { key: item }, h('em', null, item)))) : null) : null;

      const graphifyMeta = codeGraph ? h('div', { className: 'av-graphify-meta' },
        h('span', null, tr('项目产物','Project artifacts'), h('code', { title: graphifyHtmlPath }, graphifyHtmlPath),
          h('button', { className: 'av-graphify-open', type: 'button', disabled: graphOpenBusy, onClick: openGraphifyInBrowser, title: tr('用浏览器打开 graph.html','Open graph.html in browser'), 'aria-label': tr('用浏览器打开 graph.html','Open graph.html in browser') }, h(ChromeMark, { size: 12 }))),
        h('span', null, tr('索引时间','Indexed'), h('b', null, codeGraph.indexedAt ? new Date(codeGraph.indexedAt).toLocaleString('zh-CN') : '—')),
        !graphRunning && graphDuration ? h('span', null, tr('构建耗时','Duration'), h('b', null, afDuration(graphDuration))) : null,
        !graphRunning && graphArtifactForVersion?.completedAt ? h('span', null, tr('构建时间','Built'), h('b', null, new Date(graphArtifactForVersion.completedAt).toLocaleString('zh-CN'))) : null,
        codeGraph.stats?.nodes ? h('span', null, tr('全量图','Full graph'), h('b', null, `${Number(codeGraph.stats.nodes).toLocaleString()} ${tr('节点','nodes')} · ${Number(codeGraph.stats.edges || 0).toLocaleString()} ${tr('边','edges')}`)) : null,
        graphOpenError ? h('span', { className: 'av-graphify-open-error' }, graphOpenError) : null) : null;
      const graphifyNote = codeGraph ? h('p', { className: 'av-graphify-note' }, tr('Graphify 在项目内生成 graphify-out/：graph.html、GRAPH_REPORT.md、graph.json、cache/；ArcVista 另存 .arcvista/codegraph/graphify.json 供快照使用，不修改源码。', 'Graphify writes graphify-out/ with graph.html, GRAPH_REPORT.md, graph.json and cache/; ArcVista also stores .arcvista/codegraph/graphify.json for snapshots. Source is untouched.')) : null;
      const codeGraphView = h('div', { className: 'av-section' },
        graphJobCard,
        graphArtifactReady ? h(React.Fragment, null,
          graphifyLoading ? h('div', { className: 'av-graphify-loading' }, tr('读取 graphify-out 图谱与分析报告…','Loading graphify-out graph and report…'))
            : graphifyGraph ? h(React.Fragment, null, h(GraphifyGraphView, { graph: graphifyGraph, onRebuild: buildCodeGraph, rebuilding: graphBusy || graphRunning }), graphifyMeta, graphifyNote)
            : h(React.Fragment, null,
              h('div', { className: 'av-codegraph-meta' },
                h('span', null, tr('索引时间','Indexed'), h('b', null, codeGraph.indexedAt ? new Date(codeGraph.indexedAt).toLocaleString('zh-CN') : '—')),
                !graphRunning && graphDuration ? h('span', null, tr('构建耗时','Duration'), h('b', null, afDuration(graphDuration))) : null,
                !graphRunning && graphArtifactForVersion?.completedAt ? h('span', null, tr('构建时间','Built'), h('b', null, new Date(graphArtifactForVersion.completedAt).toLocaleString('zh-CN'))) : null,
                h('span', null, tr('调用','Calls'), h('b', null, String(codeGraph.calls || 0))),
                h('span', null, tr('导入','Imports'), h('b', null, String(codeGraph.imports || 0))),
                h('span', null, tr('跨单元','Cross-unit'), h('b', null, String((codeGraph.edges || []).length))),
                codeGraph.stats?.nodes ? h('span', null, tr('全量图','Full graph'), h('b', null, `${Number(codeGraph.stats.nodes).toLocaleString()} ${tr('节点','nodes')} · ${Number(codeGraph.stats.edges || 0).toLocaleString()} ${tr('边','edges')}`)) : null,
                h('button', { className: 'av-btn sm', type: 'button', disabled: graphBusy || graphRunning || !version, onClick: buildCodeGraph }, graphRunning ? tr('构建中…','Building…') : tr('重新构建','Rebuild'))),
              graphifyError ? h('div', { className: 'av-graphify-error' }, graphifyError) : null,
              h(CodeGraphCanvas, { units: payload?.units || [], edges: codeGraph.edges || [], names: unitNames })),
          graphifyReport ? h('section', { className: 'av-graphify-report' },
            h('div', { className: 'av-graphify-report-head' },
              h('div', null, h('span', { className: 'av-kicker' }, 'GRAPHIFY · REPORT'), h('b', null, tr('代码图谱分析报告','Code graph report'))),
              h('span', null, tr('来自 graphify-out/GRAPH_REPORT.md','From graphify-out/GRAPH_REPORT.md'))),
            h('div', { className: 'av-graphify-report-body' }, h(MarkdownLite, { text: graphifyReport }))) : null,
          !graphifyGraph && (codeGraph.edges || []).length ? h(Table, {
            columns: [
              { key: 'from', label: tr('来源单元','From'), width: 'minmax(160px,1fr)', render: (row) => h('b', null, unitNames.get(row.from) || row.from) },
              { key: 'to', label: tr('目标单元','To'), width: 'minmax(160px,1fr)', render: (row) => h('span', null, unitNames.get(row.to) || row.to) },
              { key: 'kind', label: tr('类型','Kind'), width: '80px', render: (row) => h('span', null, row.kind === 'imports' ? tr('导入','Imports') : tr('调用','Calls')) },
              { key: 'calls', label: tr('调用数','Calls'), width: '75px', render: (row) => String(row.calls || 0) },
              { key: 'imports', label: tr('导入数','Imports'), width: '75px', render: (row) => String(row.imports || 0) },
              { key: 'weight', label: tr('权重','Weight'), width: '70px', render: (row) => String(row.weight || 0) },
            ],
            rows: (codeGraph.edges || []).slice(0, 120).map((edge, index) => ({ ...edge, id: `${edge.from}-${edge.to}-${index}` })),
            empty: tr('没有跨单元关系','No cross-unit relationships'),
          }) : (!graphifyGraph && codeGraph ? h('div', { className: 'av-empty' }, tr('索引存在，但没有跨单元调用或导入关系。','Index exists, but there are no cross-unit calls or imports.')) : null))
          : h('div', { className: 'av-codegraph-empty' },
            h('p', null, graphRunning
              ? tr('Graphify 正在索引，完成后会自动写入新快照。','Graphify is indexing; a new snapshot is written when it finishes.')
              : graphArtifactMissing
                ? tr('这个快照记录了代码图谱，但项目内没有找到 Graphify 产物；请重新构建。','This snapshot records a code graph, but the Graphify artifact is missing. Rebuild it.')
                : graphFileExists
                  ? tr('Graphify 产物已存在，但当前快照没有写入代码图谱。重新构建会重新扫描并写入快照。','The Graphify artifact exists, but this snapshot has not written it. Rebuilding re-analyzes and writes the snapshot.')
                  : version ? tr('这个快照还没有 Graphify 代码图谱。构建后会重新分析一次，并把跨单元调用/导入写入快照。','This snapshot has no Graphify code graph yet. Building it re-analyzes once and writes cross-unit calls/imports.') : tr('先完成一次分析，再构建代码图谱。','Run an analysis first, then build the code graph.')),
            graphRunning ? null : h('button', { className: 'av-btn primary', type: 'button', disabled: graphBusy || !version, onClick: buildCodeGraph }, (graphArtifactMissing || graphFileExists) ? tr('重新构建','Rebuild') : tr('构建代码图谱','Build code graph'))),
        graphifyGraph ? null : graphInsightView);
      const endpointsView = h(EndpointsPanel, { endpoints, version });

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

      const workflowCatalog = workflowData?.catalog || null;
      const workflowChanges = workflowCatalog?.changes || [];
      const workflowMetrics = workflowCatalog?.metrics || {};
      const workflowLabels = { native: 'Native', classic: 'Classic', openspec: 'OpenSpec', custom: tr('自定义', 'Custom') };
      const workflowPhaseLabels = { shape: tr('需求', 'Shape'), open: tr('需求', 'Open'), design: tr('设计', 'Design'), build: tr('开发', 'Build'), verify: tr('验收', 'Verify'), archive: tr('归档', 'Archive'), unknown: tr('未知', 'Unknown') };
      const workflowDate = (value) => {
        if (!value) return '—';
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('zh-CN');
      };
      const workflowTime = (value) => {
        if (!value) return '—';
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('zh-CN');
      };
      const workflowLabel = (change) => workflowLabels[change?.workflow] || change?.workflow || '—';
      const workflowText = (value) => value && typeof value === 'object' ? (value.text ?? '') : (value ?? '');
      const workflowStage = (change) => change?.stageLabel || workflowPhaseLabels[change?.phase] || change?.phase || '—';
      const workflowProgress = (change) => {
        if (!change) return 0;
        if (change.status === 'archived') return 100;
        const value = Number(change.progress);
        return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
      };
      const workflowAcceptance = (change) => change?.acceptance || { total: 0, passed: 0, failed: 0, blocked: 0, pending: 0 };
      const workflowResultLabel = (result) => ({ passed: tr('通过', 'Passed'), pass: tr('通过', 'Passed'), ok: tr('通过', 'Passed'), done: tr('通过', 'Passed'), failed: tr('失败', 'Failed'), fail: tr('失败', 'Failed'), blocked: tr('阻塞', 'Blocked'), pending: tr('待定', 'Pending') }[result] || result || tr('待定', 'Pending'));
      const workflowResultClass = (result) => {
        const value = String(result || 'pending');
        if (['passed', 'pass', 'ok', 'done'].includes(value)) return 'passed';
        if (['failed', 'fail'].includes(value)) return 'failed';
        if (value === 'blocked') return 'blocked';
        return 'pending';
      };
      const workflowSelected = workflowChanges.find((change) => change.id === workflowSelectedId) || null;
      const workflowCurrent = workflowDetail?.change || workflowSelected || null;
      const workflowDetailAcceptance = workflowDetail?.acceptance || [];
      const workflowDetailArtifacts = workflowDetail?.artifacts || workflowSelected?.artifacts || [];
      const workflowDetailSpecs = workflowDetail?.specs || workflowSelected?.specs || [];
      const workflowDetailBlockers = workflowDetail?.blockers || workflowSelected?.blockers || [];
      const workflowDetailWarnings = workflowDetail?.warnings || workflowSelected?.warnings || [];
      const workflowVerification = workflowDetail?.verification || workflowSelected?.verification || {};
      const workflowStageList = workflowCurrent?.workflow === 'native'
        ? [{ key: 'shape', label: tr('需求', 'Shape') }, { key: 'build', label: tr('开发', 'Build') }, { key: 'verify', label: tr('验收', 'Verify') }, { key: 'archive', label: tr('归档', 'Archive') }]
        : [{ key: 'open', label: tr('需求', 'Open') }, { key: 'design', label: tr('设计', 'Design') }, { key: 'build', label: tr('开发', 'Build') }, { key: 'verify', label: tr('验收', 'Verify') }, { key: 'archive', label: tr('归档', 'Archive') }];
      const workflowPhaseIndex = Math.max(0, workflowStageList.findIndex((stage) => stage.key === (workflowCurrent?.phase === 'shape' ? 'shape' : workflowCurrent?.phase)));
      const workflowStageProgress = workflowCurrent?.status === 'archived' ? 100 : workflowStageList.length > 1 ? Math.round((workflowPhaseIndex / (workflowStageList.length - 1)) * 100) : 0;
      const workflowStepLeft = workflowStageList.length ? 100 / (workflowStageList.length * 2) : 0;
      const workflowStepFill = Math.max(0, (100 - workflowStepLeft * 2) * workflowStageProgress / 100);
      const workflowHistory = workflowDetail?.history || workflowSelected?.history || [];
      const workflowLastHistory = workflowHistory[workflowHistory.length - 1] || null;
      const workflowLoopStatus = workflowCurrent?.status === 'archived' ? tr('已完成', 'Completed') : tr('进行中', 'In progress');
      const workflowLoopNote = workflowCurrent?.workflow === 'native'
        ? `Build ↔ Verify Loop · ${workflowLoopStatus}`
        : `${workflowStageList.map((stage) => stage.label).join(' → ')} · ${workflowLoopStatus}`;
      const workflowVerifierChecks = (workflowVerification.checks || []).length
        ? workflowVerification.checks
        : (workflowVerification.reportedChecks || []);
      const workflowActive = workflowChanges.filter((change) => change.status === 'active');
      const workflowArchived = workflowChanges.filter((change) => change.status === 'archived');
      const workflowInvalid = workflowChanges.filter((change) => change.status === 'invalid');
      const workflowNonArchived = workflowChanges.filter((change) => change.status !== 'archived');
      const workflowScoped = workflowFilter === 'archived'
        ? workflowArchived
        : workflowFilter === 'all'
          ? workflowChanges
          : workflowNonArchived;
      const workflowPending = workflowNonArchived.reduce((sum, change) => sum + (workflowAcceptance(change).pending || 0), 0);
      const workflowExecuting = workflowActive.filter((change) => ['build', 'verify'].includes(change.phase)).length;
      const workflowFailed = workflowInvalid.length + workflowActive.filter((change) => (change.blockers || []).length || change.blockedReason).length;
      const workflowSpecCounts = { create: 0, modify: 0, remove: 0, other: 0 };
      for (const spec of workflowDetailSpecs) {
        if (spec.operation === 'create') workflowSpecCounts.create += 1;
        else if (spec.operation === 'modify') workflowSpecCounts.modify += 1;
        else if (spec.operation === 'remove') workflowSpecCounts.remove += 1;
        else workflowSpecCounts.other += 1;
      }
      const workflowAcceptanceTotal = workflowAcceptance(workflowCurrent).total || 0;
      const workflowAcceptancePassed = workflowAcceptance(workflowCurrent).passed || 0;
      const workflowAcceptancePercent = workflowAcceptanceTotal ? Math.round((workflowAcceptancePassed / workflowAcceptanceTotal) * 100) : 0;
      const workflowGit = git?.isRepo ? git : null;
      const workflowVerificationResult = workflowVerification.verdict || workflowVerification.result || 'pending';
      const workflowArtifactRows = (workflowDetailArtifacts.length ? workflowDetailArtifacts : workflowSelected?.artifacts || []).filter((artifact) => artifact.exists);
      const workflowCard = (label, value, note, chip, tone, glyph) => h('div', { className: `av-wf-stat ${tone || ''}` },
        h('div', { className: 'av-wf-stat-top' }, h('span', null, label), h('i', null, glyph)),
        h('b', null, value),
        h('div', { className: 'av-wf-stat-foot' }, h('em', null, chip), h('small', null, note)));
      const workflowFilterCounts = { active: workflowNonArchived.length, archived: workflowArchived.length, all: workflowChanges.length };
      const workflowFilterTabs = [['all', tr('全部', 'All')], ['active', tr('活跃', 'Active')], ['archived', tr('已归档', 'Archived')]].map(([key, label]) => h('button', {
        key,
        type: 'button',
        className: `av-wf-filter-tab ${workflowFilter === key ? 'on' : ''}`,
        onClick: () => setWorkflowFilter(key),
      }, label, h('span', null, workflowFilterCounts[key])));
      const workflowItem = (change) => h('button', {
        key: change.id,
        type: 'button',
        className: `av-wf-item ${workflowSelectedId === change.id ? 'on' : ''} ${change.status === 'invalid' ? 'invalid' : ''}`,
        onClick: () => selectWorkflowChange(change),
      },
      h('div', { className: 'av-wf-item-top' },
        h('b', null, change.title || change.name),
        h('span', { className: `av-tag ${change.status === 'archived' ? '' : change.status === 'invalid' ? 'warn' : 'ok'}` }, change.status === 'archived' ? tr('已归档', 'Archived') : change.status === 'invalid' ? tr('需检查', 'Check') : tr('活跃', 'Active'))),
      h('div', { className: 'av-wf-item-meta' }, `${workflowLabel(change)} · ${workflowStage(change)}`, h('em', null, change.status === 'archived' ? workflowDate(change.completedAt) : workflowDate(change.updatedAt))),
      h('div', { className: 'av-wf-item-bar' }, h('i', { style: { width: `${workflowProgress(change)}%` } })),
      h('div', { className: 'av-wf-item-foot' }, h('span', null, `${workflowAcceptance(change).passed}/${workflowAcceptance(change).total} ${tr('验收', 'acceptance')}`), h('strong', null, `${workflowProgress(change)}%`)));
      const workflowEmpty = !workflowChanges.length;
      const workflowArtifactsPanel = h('section', { className: 'av-wf-rail-card' },
        h('div', { className: 'av-wf-rail-head' }, h('b', null, tr('关键产物', 'Key artifacts')), h('span', null, `${workflowArtifactRows.length} ${tr('项', 'items')}`)),
        h('div', { className: 'av-wf-artifact-list' }, workflowArtifactRows.length ? workflowArtifactRows.map((artifact) => {
          const detailed = workflowDetail?.artifacts?.find((item) => item.key === artifact.key);
          const previewable = Boolean(detailed?.content);
          return h('button', { key: artifact.key, className: `av-wf-artifact-row ${previewable ? '' : 'disabled'}`, type: 'button', disabled: !previewable, onClick: () => openWorkflowArtifact(artifact), title: previewable ? tr('预览产物', 'Preview artifact') : artifact.path },
            h('span', { className: 'av-wf-artifact-dot' }),
            h('b', null, artifact.label || artifact.key),
            h('em', null, artifact.key === 'state' ? tr('工作流状态', 'Workflow state') : artifact.path.split('/').pop() || artifact.type || 'markdown'),
            h('i', null, previewable ? '›' : '—'));
        }) : h('p', { className: 'av-wf-card-empty' }, tr('当前变更没有关键产物。', 'No key artifacts.'))));
      const workflowLoopPanel = h('section', { className: 'av-wf-rail-card' },
        h('div', { className: 'av-wf-rail-head' }, h('b', null, tr('循环与恢复', 'Loop & recovery')), h('span', null, workflowCurrent?.status === 'archived' ? tr('归档只读', 'Archive') : tr('当前状态', 'Current'))),
        h('div', { className: 'av-wf-kv' },
          h('span', null, tr('当前阶段', 'Stage')), h('b', null, workflowStage(workflowCurrent)),
          h('span', null, tr('验收进度', 'Acceptance')), h('b', null, `${workflowAcceptance(workflowCurrent).passed}/${workflowAcceptance(workflowCurrent).total}`),
          h('span', null, tr('创建时间', 'Created')), h('b', null, workflowTime(workflowCurrent?.createdAt)),
          h('span', null, tr('最近更新', 'Updated')), h('b', null, workflowTime(workflowCurrent?.updatedAt)),
          h('span', null, tr('预计结束', 'Expected')), h('b', null, workflowTime(workflowCurrent?.estimatedFinishAt || workflowCurrent?.targetAt))),
        h('p', { className: 'av-wf-card-note' }, tr('归档只读；工作流状态和验收结果由 Comet Runtime 维护。', 'Archive is read-only; workflow state and acceptance are maintained by Comet Runtime.')));
      const workflowScopePanel = h('section', { className: 'av-wf-rail-card' },
        h('div', { className: 'av-wf-rail-head' }, h('b', null, tr('变更范围', 'Scope')), h('span', null, `${workflowDetailSpecs.length} ${tr('个 capability', 'capabilities')}`)),
        h('div', { className: 'av-wf-scope-stats' },
          h('div', null, h('b', null, String(workflowSpecCounts.create + workflowSpecCounts.other)), h('span', null, tr('新增', 'Added'))),
          h('div', null, h('b', null, String(workflowSpecCounts.modify)), h('span', null, tr('修改', 'Modified'))),
          h('div', null, h('b', null, String(workflowSpecCounts.remove)), h('span', null, tr('删除', 'Removed')))),
        h('div', { className: 'av-wf-capabilities' }, workflowDetailSpecs.length ? workflowDetailSpecs.map((spec) => h('span', { key: spec.capability }, spec.capability, h('em', null, spec.operation === 'create' ? tr('新增', 'New') : spec.operation === 'modify' ? tr('修改', 'Modify') : spec.operation === 'remove' ? tr('删除', 'Remove') : tr('关联', 'Linked')))) : h('p', { className: 'av-wf-card-empty' }, tr('没有关联规格。', 'No linked specs.'))));
      const workflowBlockersPanel = h('section', { className: 'av-wf-rail-card' },
        h('div', { className: 'av-wf-rail-head' }, h('b', null, tr('阻塞项', 'Blockers')), h('span', { className: workflowDetailBlockers.length ? 'warn' : 'ok' }, workflowDetailBlockers.length ? `${workflowDetailBlockers.length} ${tr('项', 'items')}` : tr('无', 'None'))),
        workflowDetailBlockers.length ? workflowDetailBlockers.map((blocker, index) => h('p', { key: index, className: 'av-wf-rail-note' }, workflowText(blocker.reason) || blocker.owner || tr('阻塞项', 'Blocked item'))) : h('p', { className: 'av-wf-rail-empty' }, tr('当前没有阻止工作流推进的事项。', 'Nothing blocks this workflow.')));
      const workflowTaskPanel = h('section', { className: 'av-wf-rail-card' },
        h('div', { className: 'av-wf-rail-head' }, h('b', null, tr('任务状态', 'Task status')), h('span', null, workflowCurrent?.status === 'archived' ? tr('归档只读', 'Archive') : tr('业务检查点', 'Checkpoint'))),
        h('div', { className: 'av-wf-kv' },
          h('span', null, tr('任务来源', 'Source')), h('b', null, workflowCurrent?.status === 'archived' ? tr('归档只读', 'Archive') : tr('工作流产物', 'Workflow artifact')),
          h('span', null, tr('执行阶段', 'Stage')), h('b', null, workflowStage(workflowCurrent) || '—'),
          h('span', null, tr('执行者', 'Executor')), h('b', null, workflowCurrent?.owner || tr('当前无执行者', 'No executor')),
          h('span', null, tr('验收结果', 'Acceptance')), h('b', null, workflowResultLabel(workflowVerificationResult))));
      const workflowHistoryPanel = h('section', { className: 'av-wf-rail-card' },
        h('div', { className: 'av-wf-rail-head' }, h('b', null, tr('执行历史', 'History')), h('span', null, `${workflowHistory.length} ${tr('轮', 'rounds')}`)),
        workflowHistory.length ? h('div', { className: 'av-wf-history' }, workflowHistory.slice().reverse().map((entry, index) => h('article', { key: index, className: `av-wf-history-item ${workflowResultClass(entry.outcome)}` },
          h('div', { className: 'av-wf-history-top' },
            h('b', null, `#${entry.goalCycle ?? '—'}.${entry.iteration ?? '—'}`),
            h('span', null, tr(`第 ${entry.iteration ?? '—'} 轮 · 第 ${entry.attempt ?? '—'} 次`, `Round ${entry.iteration ?? '—'} · Attempt ${entry.attempt ?? '—'}`)),
            h('em', null, workflowResultLabel(entry.outcome))),
          entry.summary ? h('p', null, workflowText(entry.summary)) : null,
          h('small', null, workflowTime(entry.completedAt))))) : h('p', { className: 'av-wf-rail-empty' }, tr('暂无执行记录。', 'No execution history yet.')));
      const workflowGitPanel = h('section', { className: 'av-wf-rail-card' },
        h('div', { className: 'av-wf-rail-head' }, h('b', null, 'Git'), h('span', { className: workflowGit?.dirty ? 'warn' : 'ok' }, workflowGit?.dirty ? tr('有未提交', 'Dirty') : tr('干净', 'Clean'))),
        h('div', { className: 'av-wf-kv' },
          h('span', null, tr('分支', 'Branch')), h('b', null, workflowGit?.branch || '—'),
          h('span', null, 'HEAD'), h('b', { title: workflowGit?.commit || '' }, workflowGit?.commit ? workflowGit.commit.slice(0, 8) : '—'),
          h('span', null, tr('未提交', 'Dirty')), h('b', null, workflowGit?.dirty ? tr('是', 'Yes') : tr('否', 'No'))));
      const workflowDetailView = !workflowCurrent
        ? h('div', { className: 'av-wf-state empty' }, h('b', null, tr('选择一个变更', 'Select a change')), h('p', null, tr('从左侧 Changes Explorer 选择变更查看生命周期、产物和验收。', 'Pick a change from Changes Explorer to inspect lifecycle, artifacts and acceptance.')))
        : workflowDetailLoading && !workflowDetail
          ? h('div', { className: 'av-wf-state' }, h('span', { className: 'av-analysis-dot' }), h('b', null, tr('读取变更详情', 'Reading change detail')))
          : workflowDetailError
            ? h('div', { className: 'av-wf-state error' }, h('b', null, tr('读取变更失败', 'Could not read change')), h('p', null, workflowDetailError), h('button', { className: 'av-btn', type: 'button', onClick: () => setWorkflowTick((value) => value + 1) }, tr('重试', 'Retry')))
            : h(React.Fragment, null,
              h('div', { className: 'av-wf-detail-head' },
                h('div', { className: 'av-wf-title-block' },
                  h('h3', null, workflowCurrent.title || workflowCurrent.name),
                  h('div', { className: 'av-wf-head-meta' }, `${workflowCurrent.workflow || 'native'} · ${workflowCurrent.status === 'archived' ? `${tr('归档于', 'Archived')} ${workflowDate(workflowCurrent.completedAt)}` : `${tr('创建于', 'Created')} ${workflowDate(workflowCurrent.createdAt)}`} · ${tr('当前格式', 'Current format')}`)),
                h('span', { className: `av-wf-header-status ${workflowCurrent.status === 'archived' ? 'archive' : workflowCurrent.status === 'invalid' ? 'check' : 'active'}` }, workflowCurrent.status === 'archived' ? 'Archive' : workflowCurrent.status === 'invalid' ? tr('需检查', 'Check') : workflowPhaseLabels[workflowCurrent.phase] || workflowCurrent.phase)),
              h('section', { className: 'av-wf-card av-wf-lifecycle' },
                h('div', { className: 'av-wf-card-head' }, h('b', null, tr('生命周期阶段', 'Lifecycle')), h('span', { className: workflowCurrent.status === 'archived' ? 'av-wf-archive-pill' : 'av-wf-stage-pill' }, workflowCurrent.status === 'archived' ? tr('已归档', 'Archived') : `${workflowStage(workflowCurrent)} · ${workflowProgress(workflowCurrent)}%`)),
                h('div', { className: 'av-wf-stepper', style: { '--wf-step-left': `${workflowStepLeft}%` } },
                  h('span', { className: 'av-wf-stepper-fill', style: { width: `${workflowStepFill}%` } }),
                  workflowStageList.map((stage, index) => {
                    const done = workflowCurrent.status === 'archived' || index < workflowPhaseIndex;
                    const active = workflowCurrent.status !== 'archived' && index === workflowPhaseIndex;
                    return h('div', { key: stage.key, className: `av-wf-step ${done ? 'done' : ''} ${active ? 'active' : ''}` },
                      h('i', null, done ? '✓' : String(index + 1)),
                      h('b', null, stage.label));
                  })),
                h('p', { className: 'av-wf-loop-note' }, workflowLoopNote)),
              h('section', { className: 'av-wf-card av-wf-accept-card' },
                h('div', { className: 'av-wf-card-head' }, h('b', null, tr('验收状态', 'Acceptance')), h('span', { className: `av-wf-accept-pill ${workflowAcceptancePercent === 100 ? 'done' : ''}` }, `${workflowAcceptancePercent}% ${workflowAcceptancePercent === 100 ? tr('已处理', 'Handled') : tr('进行中', 'In progress')}`)),
                h('div', { className: 'av-wf-accept-bar' }, h('i', { style: { width: `${workflowAcceptancePercent}%` } })),
                h('div', { className: 'av-wf-accept-stats' },
                  h('div', null, h('b', null, String(workflowAcceptance(workflowCurrent).passed || 0)), h('span', null, tr('通过', 'Passed'))),
                  h('div', null, h('b', null, String(workflowAcceptance(workflowCurrent).failed || 0)), h('span', null, tr('失败', 'Failed'))),
                  h('div', null, h('b', null, String(workflowAcceptance(workflowCurrent).blocked || 0)), h('span', null, tr('阻塞', 'Blocked'))),
                  h('div', null, h('b', null, String(workflowAcceptance(workflowCurrent).pending || 0)), h('span', null, tr('待验证', 'Pending')))),
                workflowDetailAcceptance.length ? h('div', { className: 'av-wf-accept-list' }, workflowDetailAcceptance.map((item) => h('article', { key: item.id, className: `av-wf-accept-item ${workflowResultClass(item.result)}` },
                  h('div', { className: 'av-wf-accept-head' }, h('b', null, item.id), h('span', null, item.source || 'brief.md'), h('em', null, workflowResultLabel(item.result))),
                  h('p', null, workflowText(item.text) || '—'),
                  workflowText(item.reason) ? h('small', null, workflowText(item.reason)) : null))) : h('p', { className: 'av-wf-card-empty' }, tr('尚未提交验收项。', 'No acceptance items yet.'))),
              h('section', { className: 'av-wf-card av-wf-checks-card' },
                h('div', { className: 'av-wf-card-head' }, h('b', null, tr('检查结果', 'Checks')), h('span', { className: `av-tag ${workflowResultClass(workflowVerificationResult) === 'passed' ? 'ok' : workflowResultClass(workflowVerificationResult) === 'failed' ? 'risk' : 'warn'}` }, workflowResultLabel(workflowVerificationResult))),
                workflowVerifierChecks.length ? h('div', { className: 'av-wf-check-list' }, workflowVerifierChecks.map((check, index) => {
                  const result = check.result || check.status;
                  return h('div', { key: check.id || index, className: `av-wf-check-row ${workflowResultClass(result)}` },
                    h('i', null, workflowResultClass(result) === 'passed' ? '✓' : workflowResultClass(result) === 'failed' ? '×' : '•'),
                    h('div', { className: 'av-wf-check-main' }, h('b', null, workflowText(check.name) || check.id || tr('检查项', 'Check')), check.note ? h('small', null, workflowText(check.note)) : null),
                    h('em', null, workflowResultLabel(result)),
                    h('code', null, `${check.exitCode == null ? '' : `exit ${check.exitCode} · `}${check.durationMs == null ? '' : `${check.durationMs} ms`}`.trim() || '—'));
                })) : h('div', { className: 'av-wf-kv' },
                  h('span', null, tr('验收结论', 'Verdict')), h('b', null, workflowResultLabel(workflowVerificationResult)),
                  h('span', null, tr('保证方式', 'Assurance')), h('b', null, workflowVerification.assurance || '—'),
                  h('span', null, tr('完成时间', 'Completed')), h('b', null, workflowTime(workflowVerification.completedAt)),
                  h('span', null, tr('摘要', 'Summary')), h('b', null, workflowText(workflowVerification.summary) || '—')),
                workflowVerification.markdown ? h('div', { className: 'av-wf-verification-report' },
                  h('div', { className: 'av-wf-report-label' }, h('span', null, tr('完整验收报告', 'Full verification report')), h('em', null, `${workflowVerification.markdown.length} ${tr('字符', 'chars')}`)),
                  h(MarkdownLite, { text: workflowVerification.markdown, assetsBase: '', onImage: (src, alt) => setWorkflowImage({ src, alt }) })) : null),
              workflowDetailWarnings.length ? h('section', { className: 'av-wf-card' },
                h('div', { className: 'av-wf-card-head' }, h('b', null, tr('读取提示', 'Warnings')), h('span', null, `${workflowDetailWarnings.length}`)),
                workflowDetailWarnings.map((warning, index) => h('p', { key: index, className: 'av-wf-warning' }, warning))) : null);
      const workflowExplorer = h('aside', { className: 'av-wf-explorer' },
        h('div', { className: 'av-wf-explorer-head' }, h('b', null, 'Changes Explorer'), h('span', null, workflowFilterCounts.all)),
        h('div', { className: 'av-wf-filter' }, workflowFilterTabs),
        h('div', { className: 'av-wf-list' }, workflowScoped.length ? workflowScoped.map(workflowItem) : h('div', { className: 'av-wf-list-empty' }, tr('这个分组没有变更。', 'No changes in this filter.'))));
      const workflowRail = h('aside', { className: 'av-wf-rail' }, workflowArtifactsPanel, workflowLoopPanel, workflowScopePanel, workflowBlockersPanel, workflowTaskPanel, workflowHistoryPanel, workflowGitPanel);
      const workflowShell = h('div', { className: 'av-wf-shell' },
        h('div', { className: 'av-wf-top' },
          h('div', null,
            h('h2', null, tr('SDD 工作流', 'SDD workflow')),
            h('p', null, tr('把需求、规格、验收和归档放在同一条可追溯链路上。ArcVista 只读取项目产物，不启动 Comet Dashboard。', 'Requirements, specs, acceptance and archive on one traceable path. ArcVista reads project artifacts in place.'))),
          h('div', { className: 'av-wf-actions' },
            h('button', { className: 'av-btn', type: 'button', onClick: openWorkflowGuide }, tr('说明', 'Guide')),
            syncEnabled && platformOnline && h('button', { className: 'av-btn', type: 'button', disabled: syncing || busy || !version, onClick: syncPlatform, title: !version ? tr('先完成一次分析再同步', 'Analyze once before syncing') : tr('把当前工作流同步到平台', 'Sync workflow to platform') }, syncing ? tr('同步中…', 'Syncing…') : tr('同步到平台', 'Sync to platform')))),
        workflowLoading && !workflowData ? h('div', { className: 'av-wf-state' }, h('span', { className: 'av-analysis-dot' }), h('b', null, tr('读取工作流产物', 'Reading workflow artifacts')), h('p', null, tr('正在扫描 Comet / OpenSpec 目录。', 'Scanning Comet and OpenSpec directories.')))
          : workflowError ? h('div', { className: 'av-wf-state error' }, h('b', null, tr('读取工作流失败', 'Could not read the workflow')), h('p', null, workflowError), h('button', { className: 'av-btn', type: 'button', onClick: () => setWorkflowTick((value) => value + 1) }, tr('重试', 'Retry')))
            : workflowEmpty ? h('div', { className: 'av-wf-state empty' },
              h('b', null, tr('这个项目还没有工作流产物', 'No workflow artifacts yet')),
              h('p', null, tr('初始化 Comet 或 OpenSpec 后，change、验收和结项会出现在这里。先看说明了解 Native / Classic / 自定义工作流。', 'After initializing Comet or OpenSpec, changes, acceptance and completions appear here. Read the guide to choose a workflow.')),
              h('button', { className: 'av-btn primary', type: 'button', onClick: openWorkflowGuide }, tr('打开说明', 'Open guide')))
            : h(React.Fragment, null,
              h('div', { className: 'av-wf-stats' },
                workflowCard(tr('活跃变更', 'Active changes'), workflowActive.length, tr('当前工作流', 'Current workflow'), workflowActive.length ? tr('活跃', 'Active') : tr('清零', 'Clear'), 'teal', '◈'),
                workflowCard(tr('已归档变更', 'Archived changes'), workflowArchived.length, tr('历史变更已归档', 'Archived history'), workflowArchived.length ? tr('已完成', 'Done') : tr('暂无', 'None'), 'slate', '✓'),
                workflowCard(tr('正在执行', 'Executing'), workflowExecuting, tr('开发 / 验收阶段', 'Build / Verify phase'), workflowExecuting ? tr('执行中', 'Running') : tr('空闲', 'Idle'), 'amber', '◉'),
                workflowCard(tr('失败或阻塞', 'Failed or blocked'), workflowFailed, tr('需检查的变更', 'Changes needing attention'), workflowFailed ? tr('需关注', 'Attention') : tr('健康', 'Healthy'), workflowFailed ? 'danger' : 'sage', '⚠'),
                workflowCard(tr('待验收项', 'Pending acceptance'), workflowPending, tr('全部活跃变更', 'All non-archived changes'), workflowPending ? tr('待处理', 'Pending') : tr('已处理', 'Handled'), 'violet', '◇')),
              h('div', { className: 'av-wf-grid' }, workflowExplorer, h('main', { className: 'av-wf-detail' }, workflowDetailView), workflowRail)));
      const workflowDrawerEl = workflowDrawer ? h('div', {
        className: 'av-wf-drawer-scrim',
        onClick: (event) => { if (event.target === event.currentTarget) closeWorkflowDrawer(); },
      }, h('aside', { className: 'av-wf-drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': workflowDrawer.mode === 'guide' ? tr('SDD 与 Comet 工作流指南', 'SDD and Comet guide') : (workflowDrawer.title || tr('产物预览', 'Artifact preview')), onClick: (event) => event.stopPropagation() },
        h('div', { className: 'av-wf-drawer-head' },
          h('div', null,
            h('div', { className: 'av-wf-drawer-kicker' }, workflowDrawer.mode === 'guide' ? 'GUIDE · SDD' : 'ARTIFACT · PREVIEW'),
            h('h2', null, workflowDrawer.mode === 'guide' ? tr('SDD 与 Comet 工作流指南', 'SDD & Comet guide') : (workflowDrawer.title || tr('产物预览', 'Artifact preview'))),
            workflowDrawer.mode === 'guide' && workflowDrawer.updatedAt ? h('p', { className: 'av-wf-drawer-sub' }, `${tr('更新于', 'Updated')} ${workflowTime(workflowDrawer.updatedAt)}`) : null),
          h('button', { className: 'av-wf-drawer-close', type: 'button', ref: workflowDrawerCloseRef, onClick: closeWorkflowDrawer, 'aria-label': tr('关闭', 'Close') }, '×')),
        h('div', { className: 'av-wf-drawer-body' },
          workflowDrawer.loading ? h('div', { className: 'av-wf-state' }, h('span', { className: 'av-analysis-dot' }), h('b', null, tr('读取中…', 'Loading…')))
            : workflowDrawer.error ? h('div', { className: 'av-wf-state error' }, h('b', null, tr('读取失败', 'Could not load')), h('p', null, workflowDrawer.error), workflowDrawer.mode === 'guide' ? h('button', { className: 'av-btn', type: 'button', onClick: openWorkflowGuide }, tr('重试', 'Retry')) : null)
              : workflowDrawer.markdown ? h(React.Fragment, null,
                workflowDrawer.truncated ? h('p', { className: 'av-wf-warning' }, tr('内容超过 256KB，已截断预览。', 'Preview truncated at 256KB.')) : null,
                h(MarkdownLite, { text: workflowDrawer.markdown, assetsBase: workflowDrawer.assetsBase || '', onImage: (src, alt) => setWorkflowImage({ src, alt }) }))
                : h('div', { className: 'av-wf-state empty' }, h('p', null, tr('没有可预览内容。', 'No preview available.')))))) : null;
      const workflowLightboxEl = workflowImage ? h('div', { className: 'av-wf-lightbox', role: 'dialog', 'aria-modal': 'true', 'aria-label': workflowImage.alt || tr('图片预览', 'Image preview'), onClick: () => setWorkflowImage(null) },
        h('img', { src: workflowImage.src, alt: workflowImage.alt || '', onClick: (event) => event.stopPropagation() }),
        h('button', { className: 'av-wf-lightbox-close', type: 'button', onClick: () => setWorkflowImage(null), 'aria-label': tr('关闭', 'Close') }, '×')) : null;

      const reportDate = reportView?.generatedAt ? new Date(reportView.generatedAt).toLocaleString('zh-CN') : '';
      const report = reportView?.report || null;
      const verdictClass = report?.verdict === '改善' ? 'good' : report?.verdict === '退化' ? 'bad' : report?.verdict === '需关注' ? 'warn' : '';
      const reportPage = reportView && report ? h('div', { className: 'av-compare-report' },
        h('div', { className: 'av-report-head' },
          h('div', null,
            h('div', { className: 'av-kicker' }, 'COMPARE REPORT'),
            h('h2', null, report.title || `${reportView.from} → ${reportView.to}`),
            h('p', null, `${reportView.from} → ${reportView.to}${reportDate ? ` · ${reportDate}` : ''}${reportView.model ? ` · ${reportView.model.provider}/${reportView.model.model}` : ''}${reportView.durationMs ? ` · ${afDuration(reportView.durationMs)}` : ''}${reportView.cached ? ` · ${tr('缓存','Cached')}` : ''}`)),
          h('div', { className: 'av-report-actions' },
            h('button', { className: 'av-btn', type: 'button', onClick: () => setReportView(null) }, `← ${tr('返回项目','Back to project')}`),
            h('button', { className: 'av-btn', type: 'button', onClick: () => { setReportView(null); openCompare(); } }, tr('查看其他版本','Other versions')))),
        h('div', { className: 'av-report-summary' },
          h('span', { className: `av-report-verdict ${verdictClass}` }, report.verdict || '需关注'),
          h('p', null, report.summary || tr('报告没有摘要。','No summary.'))),
        report.highlights?.length ? h('section', { className: 'av-report-section' },
          h('h3', null, tr('关键变化','Highlights')),
          h('ul', null, report.highlights.map((item, index) => h('li', { key: index }, item)))) : null,
        report.changes?.length ? h('section', { className: 'av-report-section' },
          h('h3', null, tr('变化明细','Changes')),
          h('div', { className: 'av-report-changes' }, report.changes.map((item, index) => h('article', { key: index, className: `av-report-change ${item.impact}` },
            h('span', null, item.area),
            h('b', null, item.title),
            item.detail ? h('p', null, item.detail) : null)))) : null,
        h('div', { className: 'av-report-columns' },
          report.risks?.length ? h('section', { className: 'av-report-section' },
            h('h3', null, tr('需要关注','Risks')),
            h('ul', null, report.risks.map((item, index) => h('li', { key: index }, item)))) : null,
          report.recommendation ? h('section', { className: 'av-report-section' },
            h('h3', null, tr('建议','Recommendation')),
            h('p', null, report.recommendation)) : null)) : null;

      const compareDialog = compareOpen ? h('div', {
        className: 'av-folder-scrim',
        onClick: (event) => { if (event.target === event.currentTarget) setCompareOpen(false); },
      }, h('div', { className: 'av-compare-dialog', onClick: (event) => event.stopPropagation() },
        h('div', { className: 'av-compare-dialog-head' },
          h('div', null, h('div', { className: 'av-kicker' }, 'SNAPSHOT DIFF'), h('h2', null, tr('版本对比','Compare versions')), h('p', null, tr('选择两个快照，由 DSH 模型生成变化报告；生成后会缓存，下次可直接查看。','Pick two snapshots; the DSH model writes a report and caches it for next time.'))),
          h('button', { className: 'av-import-close', type: 'button', onClick: () => setCompareOpen(false), title: tr('关闭','Close') }, '×')),
        h('div', { className: 'av-compare-picks' },
          h('label', null, h('span', null, tr('基准版本','From')), h(SnapshotSelect, { snapshots, value: compareFrom, onChange: setCompareFrom })),
          h('i', null, '→'),
          h('label', null, h('span', null, tr('目标版本','To')), h(SnapshotSelect, { snapshots, value: compareTo, onChange: setCompareTo }))),
        h('div', { className: 'av-compare-history' },
          h('div', { className: 'av-compare-history-head' }, h('b', null, tr('已有报告','Saved reports')), h('span', null, `${compareReports.length} ${tr('份','reports')}`)),
          compareReports.length ? compareReports.map((item) => h('button', { key: `${item.from}-${item.to}`, className: 'av-compare-history-item', type: 'button', onClick: () => viewCompareReport(item) },
            h('span', null, `${item.from} → ${item.to}`),
            h('em', null, item.generatedAt ? new Date(item.generatedAt).toLocaleString('zh-CN') : ''),
            h('i', null, tr('查看','Open')))) : h('p', null, tr('还没有保存的对比报告。','No saved reports yet.'))),
        compareError ? h('div', { className: 'av-error' }, compareError) : null,
        h('div', { className: 'av-compare-dialog-foot' },
          h('span', null, tr('报告由当前 DSH 模型生成，不上传源码。','Generated by the current DSH model; source stays local.')),
          h('div', null,
            h('button', { className: 'av-btn', type: 'button', onClick: () => setCompareOpen(false) }, tr('取消','Cancel')),
            h('button', { className: 'av-btn primary', type: 'button', disabled: compareBusy || compareFrom === compareTo, onClick: startCompare }, compareBusy ? tr('生成报告中…','Generating…') : tr('开始对比','Start compare')))))) : null;

      const configDialog = configOpen && h('div', {
        className: 'av-folder-scrim',
        onMouseDown: (event) => { if (event.target === event.currentTarget && !configSaving) setConfigOpen(false); },
      }, h('section', { className: 'av-config-dialog', role: 'dialog', 'aria-label': tr('编辑项目信息', 'Edit project info') },
        h('div', { className: 'av-config-head' },
          h('div', null, h('div', { className: 'av-kicker' }, 'PROJECT CONFIG'), h('h2', null, tr('编辑项目信息', 'Edit project info'))),
          h('button', { className: 'av-import-close', type: 'button', disabled: configSaving, onClick: () => setConfigOpen(false), title: tr('关闭', 'Close') }, '×')),
        h('div', { className: 'av-config-body' },
          h('div', { className: 'av-import-field' },
            h('span', null, tr('项目类型', 'Project type')),
            h('div', { className: 'av-type-grid' }, typeOptions.map((type) => h('button', {
              key: type.id,
              type: 'button',
              className: `av-type-card ${configDraftType === type.id ? 'on' : ''}`,
              onClick: () => setConfigDraftType(type.id),
            }, h('b', null, tr(type.label, type.labelEn)), h('small', null, tr(type.description || '', type.descriptionEn || '')))))),
          h('div', { className: 'av-import-field' },
            h('span', null, tr('技术标签', 'Technology tags')),
            h('div', { className: 'av-tag-picker' },
              (appConfig?.tags || []).map((tag) => h('button', {
                key: tag,
                type: 'button',
                className: `av-tag-chip ${configDraftTags.includes(tag) ? 'on' : ''}`,
                onClick: () => toggleConfigTag(tag),
              }, tag)),
              configDraftTags.filter((tag) => !(appConfig?.tags || []).includes(tag)).map((tag) => h('button', {
                key: tag,
                type: 'button',
                className: 'av-tag-chip on custom',
                onClick: () => toggleConfigTag(tag),
              }, tag)),
              h('div', { className: 'av-tag-add' },
                h('input', {
                  type: 'text',
                  value: configTagInput,
                  placeholder: tr('自定义标签', 'Custom tag'),
                  onChange: (event) => setConfigTagInput(event.target.value),
                  onKeyDown: (event) => { if (event.key === 'Enter') { event.preventDefault(); addConfigTag(); } },
                }),
                h('button', { className: 'av-btn sm', type: 'button', onClick: addConfigTag }, tr('添加', 'Add'))))),
          configError && h('div', { className: 'av-error' }, configError)),
        h('div', { className: 'av-config-foot' },
          h('span', null, tr('修改类型会按新类型重置模块配置', 'Changing the type resets the module configuration')),
          h('div', null,
            h('button', { className: 'av-btn', type: 'button', disabled: configSaving, onClick: () => setConfigOpen(false) }, tr('取消', 'Cancel')),
            h('button', { className: 'av-btn primary', type: 'button', disabled: configSaving, onClick: saveConfig }, configSaving ? tr('保存中…', 'Saving…') : tr('保存', 'Save'))))));

      const typeConfirmDialog = typeConfirmOpen ? h(ConfirmDialog, {
        open: true,
        title: tr('修改项目类型？', 'Change project type?'),
        message: tr('将按新类型重置模块配置，当前项目里手动增删的模块会被覆盖。是否继续？', 'Changing the type resets the module configuration and overwrites manual module changes. Continue?'),
        confirmLabel: tr('继续', 'Continue'),
        busy: configSaving,
        onConfirm: () => { setTypeConfirmOpen(false); saveConfig(true); },
        onCancel: () => { if (!configSaving) setTypeConfirmOpen(false); },
      }) : null;

      return h('div', null,
        h('div', { className: 'av-project-head' },
          h('div', null,
            h('div', { className: 'av-kicker' }, project.kind || 'PROJECT'),
            h('h1', null, project.name),
            h('p', null, `${project.path} · ${project.lastSyncedAt ? `已同步 ${new Date(project.lastSyncedAt).toLocaleString('zh-CN')}` : '未同步平台'} · ${snapshot?.createdAt ? new Date(snapshot.createdAt).toLocaleString('zh-CN') : '尚未分析'}`),
            projectDescription && h('p', { className: 'av-project-description' }, projectDescription),
            h('div', { className: 'av-chips' },
              h('span', { className: 'av-chip av-type-chip' }, typeLabel(config.projectType)),
              (config.tags.length ? config.tags : techStack || []).slice(0, 8).map((tech) => h('span', { className: 'av-chip', key: tech }, tech)),
              h('button', { className: 'av-chip av-chip-edit', type: 'button', onClick: openConfigDialog }, tr('编辑项目信息', 'Edit project info'))),
            (git?.isRepo || gitRemote) ? h('div', { className: 'av-project-git' },
              h('span', { className: 'av-tag' }, 'GIT'),
              gitRemote
                ? (/^https?:\/\//i.test(gitRemote)
                  ? h('a', { href: gitRemote, target: '_blank', rel: 'noreferrer', title: gitRemote }, gitRemote)
                  : h('code', { title: gitRemote }, gitRemote))
                : h('code', null, tr('本地仓库','Local repository')),
              h('em', null, [gitBranch, gitCommit].filter(Boolean).join('@'))) : null),
          h('div', { className: 'av-actions av-head-actions' },
            snapshots.length > 0 && h(SnapshotSelect, { snapshots, value: version || snapshots[0]?.version, onChange: setVersion }),
            h('button', { className: 'av-btn', type: 'button', disabled: !version || snapshots.length < 2, onClick: openCompare }, tr('版本对比','Compare')),
            h('button', { className: 'av-btn primary', type: 'button', disabled: busy || syncing || !version || detail?.analysisStatus === 'running', onClick: analyze, title: detail?.analysisStatus === 'running' ? tr('项目正在分析中','Analysis is running') : '' }, busy || detail?.analysisStatus === 'running' ? tr('分析中…','Analyzing…') : tr('重新分析','Re-analyze')),
            syncEnabled && platformOnline && h('button', { className: 'av-btn', type: 'button', disabled: busy || syncing || !version, onClick: syncPlatform, title: tr('同步当前快照到平台','Sync the current snapshot') }, syncing ? tr('同步中…','Syncing…') : tr('同步到平台','Sync to platform')))),
        reportView ? reportPage : h(React.Fragment, null,
        error && h('div', { className: 'av-error', style: { marginTop: 12 } }, error),
        detail?.analysisStatus === 'running' && h('div', { className: 'av-analysis-banner' },
          h('div', { className: 'av-analysis-row' }, h('span', { className: 'av-analysis-dot' }), h('b', null, detail.analysisStage || '正在分析'), h('em', null, `${detail.analysisProgress || 0}%`)),
          h('div', { className: 'av-progress' }, h('i', { style: { width: `${detail.analysisProgress || 0}%` } })),
          h('small', null, '任务在本地 Host 运行；离开此页面不会中断。')),
        detail?.analysisStatus === 'error' && h('div', { className: 'av-error', style: { marginTop: 12 } }, `分析失败：${detail.analysisError || '未知错误'}`),
        archifyRunning && h('div', { className: 'av-arch-banner' },
          h('span', { className: 'av-analysis-dot' }),
          h('b', null, tr('系统架构图生成中', 'Architecture generation running')),
          h('em', null, `${archifyProgress}% · ${afDuration(archifyElapsed)}${archifyForVersion?.stageLabel ? ` · ${archifyForVersion.stageLabel}` : ''}`),
          h('button', { className: 'av-btn sm', type: 'button', onClick: () => setTab('portrait') }, tr('查看', 'Open'))),
        syncMessage && h('div', { className: 'av-sync-note' }, syncMessage),
        h('div', { className: `av-tabs${tabsStuck ? ' is-stuck' : ''}`, ref: tabsRef },
          tabs.map(([key, label]) => h('button', { type: 'button', className: `av-tab ${tab === key ? 'on' : ''}`, key, onClick: () => setTab(key) }, label)),
          h('div', { className: 'av-tabs-actions' },
            h('button', {
              className: 'av-btn sm av-modules-btn',
              type: 'button',
              disabled: moduleSaving || detail?.analysisStatus === 'running',
              onClick: () => { setModuleDraft(config.enabledModules); setModuleError(''); setModuleOpen((open) => !open); },
            }, `${tr('模块', 'Modules')} ${config.enabledModules.length}`),
            moduleOpen && h('div', { className: 'av-module-pop' },
              h('div', { className: 'av-module-pop-head' },
                h('b', null, tr('模块管理', 'Manage modules')),
                h('span', null, tr('取消勾选会隐藏页签并跳过对应分析。', 'Unchecked modules are hidden and their analysis is skipped.'))),
              h('div', { className: 'av-module-list' }, moduleCatalog.map((module) => {
                const locked = module.removable === false;
                const checked = locked || moduleDraft.includes(module.id);
                return h('label', { key: module.id, className: `av-module-row ${locked ? 'locked' : ''}` },
                  h('input', {
                    type: 'checkbox',
                    checked,
                    disabled: locked,
                    onChange: () => setModuleDraft((current) => checked ? current.filter((id) => id !== module.id) : [...current, module.id]),
                  }),
                  h('span', null, h('b', null, tr(module.label, module.labelEn)), h('small', null, tr(module.description || '', module.descriptionEn || ''))));
              })),
              moduleError && h('div', { className: 'av-module-error' }, moduleError),
              h('div', { className: 'av-module-foot' },
                h('button', { className: 'av-btn sm', type: 'button', onClick: () => setModuleDraft(defaultModulesFor(config.projectType)) }, tr('恢复默认', 'Restore defaults')),
                h('span', null, ''),
                h('button', { className: 'av-btn sm', type: 'button', onClick: () => setModuleOpen(false) }, tr('取消', 'Cancel')),
                h('button', { className: 'av-btn sm primary', type: 'button', disabled: moduleSaving, onClick: applyModules }, moduleSaving ? tr('保存中…', 'Saving…') : tr('应用', 'Apply')))))),
        reanalysis.length > 0 && h('div', { className: 'av-sync-note av-reanalysis' },
          tr(`已启用 ${reanalysis.length} 个模块，需要重新分析补齐数据。`, `${reanalysis.length} module(s) enabled; re-analyze to fill their data.`),
          h('button', { className: 'av-btn sm', type: 'button', onClick: () => { setReanalysis([]); analyze(); } }, tr('立即分析', 'Analyze now')),
          h('button', { className: 'av-btn sm', type: 'button', onClick: () => setReanalysis([]) }, tr('稍后', 'Later'))),
        tab === 'impact' ? h(ImpactPanel, { project, modelSelection }) : tab === 'workflow' ? workflowShell : loading ? h('div', { className: 'av-loading' }, '读取快照…') : detail?.analysisStatus === 'running' && !payload ? h('div', { className: 'av-analysis-empty' }, h('div', { className: 'av-analysis-dot' }), h('b', null, detail.analysisStage || '正在分析'), h('p', null, '正在扫描目录、生成系统画像。完成后会自动出现快照。')) : !payload ? h('div', { className: 'av-empty' }, tr('还没有快照。点击「重新分析」生成第一份系统画像。','No snapshot yet. Re-analyze to generate the first system portrait.')) : tab === 'overview' ? overview : tab === 'portrait' ? portraitView : tab === 'codegraph' ? codeGraphView : tab === 'endpoints' ? endpointsView : tab === 'conventions' ? conventionsView : tab === 'wiki' ? wikiView : tab === 'process' ? h(ProcessPanel, { project, modelSelection, options }) : workflowShell), compareDialog, archifyDialog, configDialog, typeConfirmDialog, workflowDrawerEl, workflowLightboxEl);
    }

    const PageStyle = () => h('style', { key: 'av-css' }, css);

    function ArcVistaMain() {
      const [projects, setProjects] = useState([]);
      const [loading, setLoading] = useState(true);
      const [error, setError] = useState('');
      const [path, setPath] = useState('');
      const [busy, setBusy] = useState('');
      const initialViewRef = useRef(readLastView());
      const [selected, setSelected] = useState(null);
      const [subpage, setSubpage] = useState(null);
      const [settingsOpen, setSettingsOpen] = useState(initialViewRef.current.page === 'settings');
      const [pluginsOpen, setPluginsOpen] = useState(initialViewRef.current.page === 'plugins');
      const viewRestoredRef = useRef(initialViewRef.current.page !== 'detail');
      const [refreshToken, setRefreshToken] = useState(0);
      const [pluginVersion, setPluginVersion] = useState('1.0.4');
      const [subplugins, setSubplugins] = useState([]);
      const [subpluginsLoaded, setSubpluginsLoaded] = useState(false);
      const [subpluginPlatform, setSubpluginPlatform] = useState({ url: '', online: false, error: null });
      const [subpluginJob, setSubpluginJob] = useState(null);
      const [uninstalling, setUninstalling] = useState('');
      const [uninstallTarget, setUninstallTarget] = useState(null);
      const [subpluginError, setSubpluginError] = useState('');
      const [frontendCheck, setFrontendCheck] = useState({ status: 'idle', message: '' });
      const [subpluginsOnboarded, setSubpluginsOnboarded] = useState(() => window.localStorage.getItem('arcvista.subpluginsOnboarded') === '1');
      const [copiedPlugin, setCopiedPlugin] = useState('');
      const [folderBusy, setFolderBusy] = useState(false);
      const [folderOpen, setFolderOpen] = useState(false);
      const [folderData, setFolderData] = useState(null);
      const [folderLoading, setFolderLoading] = useState(false);
      const [folderError, setFolderError] = useState('');
      const [settingsSaved, setSettingsSaved] = useState(false);
      const [themeMode, setThemeMode] = useState(() => window.localStorage.getItem('arcvista.themeMode') || window.localStorage.getItem('arcvista.theme') || 'night');
      const [systemDark, setSystemDark] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ?? true);
      const theme = themeMode === 'system' ? (systemDark ? 'night' : 'day') : themeMode;
      const [lang, setLang] = useState(() => window.localStorage.getItem('arcvista.lang') || 'zh');
      activeLang = lang;
      const [syncEnabled, setSyncEnabled] = useState(() => window.localStorage.getItem('arcvista.syncEnabled') === '1');
      const [platformHealth, setPlatformHealth] = useState({ status: 'idle' });
      const [modelCatalog, setModelCatalog] = useState({ available: false, current: null, providers: [] });
      const [modelCheck, setModelCheck] = useState({ status: 'idle', message: '' });
      const [modelSelection, setModelSelection] = useState(() => {
        try { return JSON.parse(window.localStorage.getItem('arcvista.modelSelection') || 'null'); } catch { return null; }
      });
      const [query, setQuery] = useState('');
      const [addOpen, setAddOpen] = useState(false);
      const [removeTarget, setRemoveTarget] = useState(null);
      const [removeDirs, setRemoveDirs] = useState({ '.arcvista': true, '.comet': false, 'graphify-out': false });
      const [removeError, setRemoveError] = useState('');
      const [addDetection, setAddDetection] = useState(null);
      const [addError, setAddError] = useState('');
      const [draftName, setDraftName] = useState('');
      const [draftDescription, setDraftDescription] = useState('');
      const [draftType, setDraftType] = useState('mixed');
      const [draftTags, setDraftTags] = useState([]);
      const [draftTagInput, setDraftTagInput] = useState('');
      const [appConfig, setAppConfig] = useState(null);
      const configTouched = useRef(false);
      const modelSuggested = useRef(false);
      const [descriptionBusy, setDescriptionBusy] = useState(false);
      const [descriptionNote, setDescriptionNote] = useState('');
      const descriptionRequest = useRef(0);
      const descriptionTouched = useRef(false);
      const [nativeBusy, setNativeBusy] = useState(false);
      const [options, setOptions] = useState(() => ({
        useModel: window.localStorage.getItem('arcvista.useModel') !== '0',
        commit: false,
        modelMaxTokens: (() => {
          const stored = Number(window.localStorage.getItem('arcvista.modelMaxTokens')) || Number(window.localStorage.getItem('arcvista.architectureMaxTokens'));
          return stored && stored !== 32768 ? stored : 262144;
        })(),
        modelTimeoutMs: (() => {
          const stored = Number(window.localStorage.getItem('arcvista.modelTimeoutMs')) || Number(window.localStorage.getItem('arcvista.architectureTimeoutMs'));
          return stored && stored !== 300000 ? stored : 900000;
        })(),
      }));
      const [platformUrl, setPlatformUrl] = useState(() => { const stored = window.localStorage.getItem('arcvista.platformUrl'); return stored === 'http://127.0.0.1:8787' ? 'http://localhost:8787' : stored || 'http://localhost:8787'; });
      const [webUrl, setWebUrl] = useState(() => { const stored = window.localStorage.getItem('arcvista.webUrl'); return stored === 'http://127.0.0.1:5173' ? 'http://localhost:5173' : stored || 'http://localhost:5173'; });
      const syncReady = syncEnabled && /^https?:\/\//i.test(platformUrl.trim());

      useEffect(() => {
        const onHome = () => { pendingHome = false; viewRestoredRef.current = true; setSelected(null); setSubpage(null); setSettingsOpen(false); setPluginsOpen(false); setAddOpen(false); setFolderOpen(false); };
        homeListeners.add(onHome);
        if (pendingHome) onHome();
        return () => homeListeners.delete(onHome);
      }, []);
      useEffect(() => {
        if (!viewRestoredRef.current && !loading && projects.length) {
          const wanted = initialViewRef.current;
          if (wanted.page === 'detail') {
            const project = projects.find((item) => item.id === wanted.projectId);
            if (project) setSelected(project);
          }
          viewRestoredRef.current = true;
        } else if (!viewRestoredRef.current && !loading && !projects.length) {
          viewRestoredRef.current = true;
        }
      }, [projects, loading]);
      useEffect(() => {
        if (!viewRestoredRef.current) return;
        const view = selected ? { page: 'detail', projectId: selected.id } : pluginsOpen ? { page: 'plugins' } : settingsOpen ? { page: 'settings' } : { page: 'overview' };
        try { window.localStorage.setItem('arcvista.lastView', JSON.stringify(view)); } catch { /* ignore */ }
      }, [selected?.id, pluginsOpen, settingsOpen]);
      useEffect(() => {
        fetch('/arcvista/health').then((response) => response.ok ? response.json() : null).then((data) => { if (data?.version) setPluginVersion(data.version); }).catch(() => {});
      }, []);
      const openInBrowser = async () => {
        try {
          const response = await fetch('/arcvista/api/open-web', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              ...(selected ? { projectId: selected.id } : {}),
              tab: window.localStorage.getItem('arcvista.projectTab') || undefined,
              theme: themeMode,
            }),
          });
          const data = await response.json().catch(() => null);
          if (!response.ok && data?.url) window.open(data.url, '_blank', 'noopener,noreferrer');
        } catch {
          // The host logs the failure; keep the topbar action non-blocking.
        }
      };
      const checkModel = async () => {
        setModelCheck({ status: 'checking', message: '' });
        try {
          const response = await fetch('/arcvista/api/models/check', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ modelSelection }),
          });
          const data = await response.json().catch(() => null);
          if (!response.ok || !data?.ok) throw new Error(data?.message || data?.error || '模型检测失败');
          const label = [data.provider, data.model].filter(Boolean).join(' / ');
          setModelCheck({ status: 'ok', message: `${label}${data.latencyMs ? ` · ${data.latencyMs}ms` : ''}` });
        } catch (failure) {
          setModelCheck({ status: 'error', message: String(failure?.message || failure) });
        }
      };
      const refreshCurrent = () => {
        setRefreshToken((token) => token + 1);
        if (!selected && !settingsOpen && !pluginsOpen) load();
      };

      const probePlatform = async (target = platformUrl) => {
        if (!target || !/^https?:\/\//i.test(target.trim())) {
          setPlatformHealth({ status: 'invalid', checkedAt: new Date().toISOString() });
          return;
        }
        setPlatformHealth((current) => ({ ...current, status: current.status === 'idle' ? 'checking' : current.status, checking: true }));
        try {
          const response = await fetch(`/arcvista/api/platform/health?url=${encodeURIComponent(target.trim())}`);
          const data = await response.json();
          setPlatformHealth({
            status: data.ok ? 'online' : 'offline',
            latencyMs: data.latencyMs,
            version: data.version,
            httpStatus: data.httpStatus,
            checkedAt: data.checkedAt || new Date().toISOString(),
            error: data.error || null,
            checking: false,
          });
        } catch (failure) {
          setPlatformHealth({ status: 'offline', checkedAt: new Date().toISOString(), error: String(failure.message || failure), checking: false });
        }
      };

      const load = async (silent = false) => {
        if (!silent) setLoading(true);
        setError('');
        try {
          const response = await fetch('/arcvista/api/projects');
          const data = await response.json();
          if (!response.ok) throw new Error(data.message || data.error || '读取项目失败');
          setProjects(data.items || []);
        } catch (failure) { setError(String(failure.message || failure)); }
        finally { if (!silent) setLoading(false); }
      };
      useEffect(() => { load(); }, []);
      const anyAnalyzing = projects.some((project) => project.analysisStatus === 'running');
      useEffect(() => {
        if (!anyAnalyzing) return undefined;
        const timer = window.setInterval(() => { load(true); }, 2500);
        return () => window.clearInterval(timer);
      }, [anyAnalyzing]);
      const loadSubplugins = async () => {
        try {
          const response = await fetch(`/arcvista/api/subplugins?packageUrl=${encodeURIComponent(webUrl.trim())}`);
          const data = await response.json().catch(() => null);
          if (!response.ok) throw new Error(data?.message || data?.error || '读取子插件失败');
          setSubplugins(data?.items || []);
          setSubpluginPlatform(data?.platform || { url: webUrl, online: false, error: null });
        } catch (failure) {
          setSubpluginError(String(failure?.message || failure));
        } finally {
          setSubpluginsLoaded(true);
        }
      };
      const checkFrontend = async () => {
        setFrontendCheck({ status: 'checking', message: '' });
        try {
          const response = await fetch(`/arcvista/api/subplugins?packageUrl=${encodeURIComponent(webUrl.trim())}`);
          const data = await response.json().catch(() => null);
          if (!response.ok) throw new Error(data?.message || data?.error || '检测失败');
          if (!data?.platform?.online) throw new Error(data?.platform?.error || data?.error || '清单不可用');
          setSubplugins(data.items || []);
          setSubpluginPlatform(data.platform);
          const count = (data.items || []).filter((plugin) => plugin.downloadable).length;
          setFrontendCheck({ status: 'ok', message: `清单可用 · ${count} 个组件` });
        } catch (failure) {
          setFrontendCheck({ status: 'error', message: String(failure?.message || failure) });
        }
      };
      useEffect(() => { loadSubplugins(); }, [refreshToken, webUrl]);
      useEffect(() => {
        if (!subpluginsLoaded || subpluginsOnboarded) return;
        if (!subplugins.some((plugin) => !plugin.installed)) return;
        setSelected(null); setSettingsOpen(false); setPluginsOpen(true);
      }, [subpluginsLoaded, subpluginsOnboarded, subplugins]);
      useEffect(() => { window.localStorage.setItem('arcvista.platformUrl', platformUrl); }, [platformUrl]);
      useEffect(() => { window.localStorage.setItem('arcvista.webUrl', webUrl); }, [webUrl]);
      useEffect(() => { window.localStorage.setItem('arcvista.themeMode', themeMode); }, [themeMode]);
      useEffect(() => { window.localStorage.setItem('arcvista.lang', lang); }, [lang]);
      useEffect(() => { window.localStorage.setItem('arcvista.syncEnabled', syncEnabled ? '1' : '0'); }, [syncEnabled]);
      useEffect(() => {
        if (!syncReady) { setPlatformHealth({ status: 'idle' }); return undefined; }
        let alive = true;
        const tick = () => { if (alive) probePlatform(platformUrl); };
        tick();
        const timer = setInterval(tick, 10_000);
        return () => { alive = false; clearInterval(timer); };
      }, [syncReady, platformUrl]);

      useEffect(() => { try { window.localStorage.setItem('arcvista.modelSelection', JSON.stringify(modelSelection)); } catch { /* ignore */ } }, [modelSelection]);
      useEffect(() => {
        const query = window.matchMedia?.('(prefers-color-scheme: dark)');
        if (!query) return undefined;
        const onChange = (event) => setSystemDark(event.matches);
        query.addEventListener?.('change', onChange);
        return () => query.removeEventListener?.('change', onChange);
      }, []);
      useEffect(() => {
        fetch('/arcvista/api/models').then((response) => response.ok ? response.json() : null).then((data) => {
          if (!data) return;
          setModelCatalog(data);
          if (!modelSelection && data.current?.provider && data.current?.model) setModelSelection({ provider: data.current.provider, model: data.current.model, reasoningEffort: data.current.reasoningEffort });
        }).catch(() => {});
      }, [refreshToken]);
      useEffect(() => {
        fetch('/arcvista/api/config').then((response) => response.ok ? response.json() : null)
          .then((data) => { if (data?.projectTypes) setAppConfig(data); })
          .catch(() => {});
      }, []);
      useEffect(() => {
        window.localStorage.setItem('arcvista.useModel', options.useModel ? '1' : '0');
        window.localStorage.setItem('arcvista.commit', options.commit ? '1' : '0');
        window.localStorage.setItem('arcvista.modelMaxTokens', String(options.modelMaxTokens || 262144));
        window.localStorage.setItem('arcvista.modelTimeoutMs', String(options.modelTimeoutMs || 900000));
      }, [options]);

      const loadFolder = async (dir) => {
        setFolderLoading(true); setFolderError('');
        try {
          const response = await fetch(`/arcvista/api/directory${dir ? `?path=${encodeURIComponent(dir)}` : ''}`);
          const data = await response.json();
          if (response.status === 409 && data.error === 'native_picker') {
            const picked = await fetch('/arcvista/api/directory?pick=1');
            const selected = await picked.json();
            if (!picked.ok) throw new Error(selected.message || selected.error || '目录选择失败');
            if (selected.path) { setFolderOpen(false); const detected = await fetch(`/arcvista/api/directory?path=${encodeURIComponent(selected.path)}`).then((response) => response.ok ? response.json() : null).catch(() => null); applySelection(selected.path, detected?.detection || null); }
            return;
          }
          if (!response.ok) throw new Error(data.message || data.error || '读取目录失败');
          setFolderData(data);
          setFolderOpen(true);
        } catch (failure) { setFolderError(String(failure.message || failure)); setFolderOpen(true); }
        finally { setFolderLoading(false); setFolderBusy(false); }
      };
      const chooseFolder = () => { setFolderBusy(true); loadFolder(); };
      const openAddProject = () => {
        descriptionRequest.current += 1;
        setAddOpen(true);
        setPath('');
        setAddDetection(null);
        setDraftName('');
        setDraftDescription('');
        setDraftType('mixed');
        setDraftTags([]);
        setDraftTagInput('');
        configTouched.current = false;
        modelSuggested.current = false;
        setDescriptionBusy(false);
        setDescriptionNote('');
        descriptionTouched.current = false;
        setAddError('');
      };
      const applySelection = (selectedPath, detection) => {
        const requestId = ++descriptionRequest.current;
        descriptionTouched.current = false;
        setPath(selectedPath);
        setAddDetection(detection || null);
        setDraftName(detection?.name || selectedPath.split(/[\\/]/).filter(Boolean).pop() || '');
        setDraftDescription(detection?.description || '');
        if (!configTouched.current) {
          setDraftType(typeFromDetection(detection));
          setDraftTags((detection?.stack || []).filter((tag) => !appConfig?.tags?.length || appConfig.tags.includes(tag)));
          modelSuggested.current = false;
        }
        setDescriptionNote('');
        setDescriptionBusy(true);
        fetch('/arcvista/api/directory/describe', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ path: selectedPath, name: detection?.name }),
        })
          .then(async (response) => {
            const data = await response.json().catch(() => null);
            if (requestId !== descriptionRequest.current) return;
            if (!response.ok) {
              setDescriptionNote(data?.message || tr('README 模型解析不可用，保留清单/README 摘要。','README model parsing unavailable; keeping the manifest/README summary.'));
              return;
            }
            if (!configTouched.current) {
              if (data?.projectType) setDraftType(data.projectType);
              if (Array.isArray(data?.tags)) setDraftTags(data.tags);
              modelSuggested.current = Boolean(data?.available && data?.source === 'readme-llm');
            }
            if (data?.description && !descriptionTouched.current) {
              setDraftDescription(data.description);
              setDescriptionNote(`README · ${data.model?.model || 'DSH 模型'}`);
            }
          })
          .catch(() => {
            if (requestId === descriptionRequest.current) setDescriptionNote(tr('README 模型解析不可用，保留清单/README 摘要。','README model parsing unavailable; keeping the manifest/README summary.'));
          })
          .finally(() => {
            if (requestId === descriptionRequest.current) setDescriptionBusy(false);
          });
      };
      const pickSystemFolder = async () => {
        setNativeBusy(true); setAddError('');
        try {
          const response = await fetch(`/arcvista/api/directory/native${activeLang === 'en' ? '?lang=en' : ''}`);
          const data = await response.json();
          if (!response.ok) {
            if (data.error === 'picker_cancelled') return;
            throw new Error(data.message || data.error || '系统文件夹选择器不可用');
          }
          const detected = await fetch(`/arcvista/api/directory?path=${encodeURIComponent(data.path)}`).then((response) => response.ok ? response.json() : null).catch(() => null);
          applySelection(data.path, detected?.detection || null);
        } catch (failure) { setAddError(String(failure.message || failure)); }
        finally { setNativeBusy(false); }
      };

      const selectFolder = () => {
        const chosen = folderData?.path;
        if (!chosen) return;
        applySelection(chosen, folderData?.detection || null);
        setFolderOpen(false);
      };

      const analyzeProject = async (project) => {
        if (project.analysisStatus === 'running') { setError(tr('项目正在分析中，请等待当前分析完成。','This project is already being analyzed.')); return; }
        setBusy(project.id); setError('');
        try {
          const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/analyze?background=1`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ background: true, useModel: Boolean(options.useModel), commit: false, modelSelection, maxTokens: options.modelMaxTokens, modelTimeoutMs: options.modelTimeoutMs }),
          });
          const data = await response.json();
          if (!response.ok) throw new Error(data.message || data.error || '分析启动失败');
          setProjects((items) => items.map((item) => item.id === project.id
            ? { ...item, analysisStatus: 'running', analysisProgress: data.progress || 5, analysisStage: data.stage || '准备扫描' }
            : item));
        } catch (failure) { setError(String(failure.message || failure)); }
        finally { setBusy(''); }
      };

      const openRemoveProject = (project) => {
        if (project.analysisStatus === 'running') { setError(tr('项目正在分析中，完成或中断后才能移除。','Wait for the current analysis to finish before removing this project.')); return; }
        setRemoveTarget(project);
        setRemoveDirs({ '.arcvista': true, '.comet': false, 'graphify-out': false });
        setRemoveError('');
      };
      const removeProject = async (project, dirs = []) => {
        setBusy(project.id); setRemoveError(''); setError('');
        try {
          const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}`, {
            method: 'DELETE',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ remove: dirs }),
          });
          const data = await response.json().catch(() => null);
          if (!response.ok) throw new Error(data?.message || data?.error || '移除失败');
          if (selected?.id === project.id) setSelected(null);
          setRemoveTarget(null);
          await load();
        } catch (failure) {
          const message = String(failure.message || failure);
          setRemoveError(message);
          setError(message);
        } finally { setBusy(''); }
      };

      const importProject = async (targetPath = path, metadata = {}) => {
        const selectedPath = String(targetPath || '').trim();
        if (!selectedPath) return;
        setBusy('import'); setError('');
        try {
          const response = await fetch('/arcvista/api/projects', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              path: selectedPath,
              name: metadata.name || draftName.trim() || undefined,
              description: metadata.description ?? draftDescription.trim(),
              projectType: metadata.projectType || draftType,
              tags: metadata.tags || draftTags,
              configSource: metadata.configSource || (configTouched.current ? 'manual' : modelSuggested.current ? 'model' : 'default'),
            }),
          });
          const data = await response.json();
          if (!response.ok) throw new Error(data.message || data.error || '导入失败');
          setBusy('analyze');
          const analyzed = await fetch(`/arcvista/api/projects/${encodeURIComponent(data.project.id)}/analyze?background=1`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ background: true, useModel: Boolean(options.useModel), commit: false, modelSelection, maxTokens: options.modelMaxTokens, modelTimeoutMs: options.modelTimeoutMs }) });
          const result = await analyzed.json();
          if (!analyzed.ok) throw new Error(result.message || result.error || '分析启动失败');
          setPath('');
          await load();
          setSelected({ ...data.project, analysisStatus: 'running', analysisProgress: result.progress || 5, analysisStage: result.stage || '准备扫描' });
        } catch (failure) { setError(String(failure.message || failure)); }
        finally { setBusy(''); }
      };

      const startScan = () => {
        if (!path.trim()) { setAddError(tr('请先选择一个项目目录','Choose a project directory first')); return; }
        if (!draftName.trim()) { setAddError(tr('请填写项目名称','Enter a project name')); return; }
        setAddOpen(false);
        importProject(path, { name: draftName.trim(), description: draftDescription.trim(), projectType: draftType, tags: draftTags });
      };

      const toggleDraftTag = (tag) => {
        configTouched.current = true;
        setDraftTags((current) => current.includes(tag) ? current.filter((item) => item !== tag) : [...current, tag]);
      };
      const addDraftTag = () => {
        const value = draftTagInput.trim().slice(0, 40);
        if (!value) return;
        configTouched.current = true;
        setDraftTags((current) => current.some((item) => item.toLowerCase() === value.toLowerCase()) ? current : [...current, value]);
        setDraftTagInput('');
      };

      const stats = useMemo(() => ({
        total: projects.length,
        snapshots: projects.reduce((sum, project) => sum + (project.snapshotCount || 0), 0),
        endpoints: projects.reduce((sum, project) => sum + (project.latestSnapshot?.endpointCount || 0), 0),
        risks: projects.reduce((sum, project) => sum + (project.latestSnapshot?.riskCount || 0), 0),
      }), [projects]);
      const visibleProjects = projects.filter((project) => {
        const text = `${project.name} ${project.path} ${project.kind || ''}`.toLowerCase();
        return !query.trim() || text.includes(query.trim().toLowerCase());
      });
      const lastSyncAt = projects.map((project) => project.lastSyncedAt).filter(Boolean).sort().pop();
      const attention = projects.filter((project) => project.status === 'risk' || project.status === 'warn' || !project.latestSnapshot);
      const activity = projects.filter((project) => project.lastAnalyzedAt || project.latestSnapshot?.createdAt).sort((a, b) => String(b.lastAnalyzedAt || b.latestSnapshot?.createdAt).localeCompare(String(a.lastAnalyzedAt || a.latestSnapshot?.createdAt))).slice(0, 5);

      const folderModal = folderOpen && h('div', { className: 'av-folder-scrim', onMouseDown: (event) => { if (event.target === event.currentTarget) setFolderOpen(false); } },
        h('section', { className: 'av-folder', role: 'dialog', 'aria-label': '选择项目文件夹' },
          h('div', { className: 'av-folder-head' }, h('div', null, h('div', { className: 'av-kicker' }, 'SELECT DIRECTORY'), h('h2', null, '选择项目文件夹')), h('button', { className: 'av-btn sm', type: 'button', onClick: () => setFolderOpen(false) }, '关闭')),
          h('div', { className: 'av-folder-path' }, folderData?.path || '读取目录…'),
          folderData?.detection && h('div', { className: 'av-detect' },
            folderData.detection.manifests?.length
              ? [h('b', { key: 'ok' }, '已识别根目录'), h('span', { key: 'files' }, folderData.detection.manifests.join(' · ')), h('span', { key: 'name' }, `${folderData.detection.name || '未命名'} · ${folderData.detection.kind}`)]
              : h('span', null, '当前目录没有 package.json / pom.xml / go.mod 等根级清单，仍可作为普通目录导入。')),
          folderError && h('div', { className: 'av-error' }, folderError),
          h('div', { className: 'av-folder-crumbs' }, (folderData?.crumbs || []).map((crumb) => h('button', { key: crumb.path, type: 'button', onClick: () => loadFolder(crumb.path) }, crumb.name))),
          h('div', { className: 'av-folder-list' },
            folderLoading ? h('div', { className: 'av-loading' }, '读取目录…') : (folderData?.entries || []).map((entry) => h('button', { key: entry.path, type: 'button', className: `av-folder-entry ${entry.hidden ? 'hidden' : ''}`, onClick: () => loadFolder(entry.path) }, '▸ ', entry.name))),
          h('div', { className: 'av-folder-foot' }, h('span', null, '选择当前目录作为项目根目录'), h('button', { className: 'av-btn primary', type: 'button', disabled: !folderData?.path, onClick: selectFolder }, tr('选择此文件夹','Use this folder')))));

      const importSteps = [
        ['01', tr('选择来源','Select source'), tr('本地目录 / Git / 批量','Local / Git / Batch')],
        ['02', tr('扫描结构','Scan structure'), tr('只读，不上传','Read-only, no upload')],
        ['03', tr('模型分析','Model analysis'), 'deepseek-flash'],
        ['04', tr('确认产物','Confirm artifacts'), tr('写入 .arcvista/','Write .arcvista/')],
      ];
      const activeStep = path ? 2 : 1;
      const addDialog = addOpen && h('div', { className: 'av-import-scrim', onMouseDown: (event) => { if (event.target === event.currentTarget) setAddOpen(false); } },
        h('section', { className: 'av-import-modal', role: 'dialog', 'aria-label': '添加项目' },
          h('aside', { className: 'av-import-rail' },
            h('div', { className: 'av-import-brand' }, h('span', { className: 'av-import-mark' }, h(ArcVistaIcon, { size: 26 })), h('div', null, h('b', null, 'ArcVista'), h('small', null, 'IMPORT'))),
            h('ol', { className: 'av-import-steps' }, importSteps.map(([number, title, description]) => h('li', { key: number, className: Number(number) === activeStep ? 'on' : '' },
              h('span', { className: 'av-import-number' }, number), h('div', null, h('b', null, title), h('small', null, description))))),
            h('div', { className: 'av-import-privacy' }, h('b', null, `▢ ${tr('只读扫描','Read-only scan')}`), h('p', null, tr('源码不会离开这台机器，也不会上传到模型之外的任何服务。','Source never leaves this machine and is never sent to any service other than the model.')))),
          h('main', { className: 'av-import-main' },
            h('button', { className: 'av-import-close', type: 'button', onClick: () => setAddOpen(false), 'aria-label': '关闭' }, '×'),
            h('div', { className: 'av-kicker' }, 'IMPORT / 01'),
            h('h1', null, tr('把项目放上观测台','Put a project on the observatory')),
            h('p', { className: 'av-import-lead' }, tr('选择本地目录。ArcVista 会先做只读扫描，再由 DSH 的模型判断项目类型与边界。','Choose a local directory. ArcVista scans it read-only, then uses the DSH model to infer type and boundaries.')),
            h('div', { className: 'av-import-tabs' },
              h('button', { className: 'on', type: 'button' }, tr('本地目录','Local directory')),
              h('button', { type: 'button', disabled: true, title: tr('Git 导入将在后续开放','Git import coming soon') }, tr('Git 地址','Git URL')),
              h('button', { type: 'button', disabled: true, title: tr('批量导入将在后续开放','Batch import coming soon') }, tr('批量导入','Batch import'))),
            h('button', { className: `av-import-drop ${path ? 'is-selected' : ''}`, type: 'button', onClick: pickSystemFolder },
              h('span', { className: 'av-import-folder-icon' }, h('svg', { width: 32, height: 32, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinejoin: 'round' }, h('path', { d: 'M3 6.5h6l2 2h10v9.5H3z' }), h('path', { d: 'M3 8.5h18' }))),
              h('b', null, nativeBusy ? tr('正在打开系统文件夹…','Opening system folder…') : path ? tr('已选择项目目录','Project directory selected') : tr('选择一个项目目录','Choose a project directory')),
              h('small', null, path || tr('支持 Monorepo 与多仓库目录；自动忽略 node_modules、dist、构建产物。','Supports monorepos and multi-repo directories; ignores node_modules, dist and build output.')),
              addDetection?.manifests?.length ? h('em', null, `${tr('已识别','Detected')} ${addDetection.manifests.join(' · ')} · ${addDetection.name || tr('未命名','Untitled')} · ${addDetection.kind}`) : null),
            addError && h('div', { className: 'av-error', style: { marginTop: 10 } }, addError, h('button', { className: 'av-btn sm', type: 'button', style: { marginLeft: 10 }, onClick: chooseFolder }, '改用目录选择器')),
            h('div', { className: 'av-import-meta' },
              h('label', null, h('span', null, tr('项目名称', 'Project name')), h('input', { type: 'text', value: draftName, onChange: (event) => setDraftName(event.target.value), placeholder: tr('从清单解析，可修改', 'Parsed from manifest; editable') })),
              h('label', null, h('span', null, tr('项目描述', 'Project description'), descriptionBusy ? h('em', { className: 'av-desc-busy' }, tr('模型解析中…','Parsing…')) : null), h('textarea', { rows: 3, value: draftDescription, onChange: (event) => { descriptionTouched.current = true; setDraftDescription(event.target.value); }, placeholder: tr('默认从 README.md 经 DSH 模型解析，可修改', 'Generated from README.md by the DSH model; editable') }))),
            h('div', { className: 'av-import-config' },
              h('div', { className: 'av-import-field' },
                h('span', null, tr('项目类型', 'Project type')),
                h('div', { className: 'av-type-grid' }, (appConfig?.projectTypes || [
                  { id: 'mixed', label: tr('混合型', 'Mixed'), description: tr('多渠道前端 + 后端微服务', 'Multi-channel frontend + backend services') },
                  { id: 'backend', label: tr('纯后端', 'Backend'), description: tr('只有服务端代码', 'Server-side code only') },
                  { id: 'frontend', label: tr('纯前端', 'Frontend'), description: tr('只有客户端/页面代码', 'Client/page code only') },
                ]).map((type) => h('button', {
                  key: type.id,
                  type: 'button',
                  className: `av-type-card ${draftType === type.id ? 'on' : ''}`,
                  onClick: () => { configTouched.current = true; setDraftType(type.id); },
                }, h('b', null, type.label), h('small', null, type.description))))),
              h('div', { className: 'av-import-field' },
                h('span', null, tr('技术标签', 'Technology tags')),
                h('div', { className: 'av-tag-picker' },
                  (appConfig?.tags || []).map((tag) => h('button', {
                    key: tag,
                    type: 'button',
                    className: `av-tag-chip ${draftTags.includes(tag) ? 'on' : ''}`,
                    onClick: () => toggleDraftTag(tag),
                  }, tag)),
                  draftTags.filter((tag) => !(appConfig?.tags || []).includes(tag)).map((tag) => h('button', {
                    key: tag,
                    type: 'button',
                    className: 'av-tag-chip on custom',
                    onClick: () => toggleDraftTag(tag),
                  }, tag)),
                  h('div', { className: 'av-tag-add' },
                    h('input', {
                      type: 'text',
                      value: draftTagInput,
                      placeholder: tr('自定义标签', 'Custom tag'),
                      onChange: (event) => setDraftTagInput(event.target.value),
                      onKeyDown: (event) => { if (event.key === 'Enter') { event.preventDefault(); addDraftTag(); } },
                    }),
                    h('button', { className: 'av-btn sm', type: 'button', onClick: addDraftTag }, tr('添加', 'Add')))))),
            descriptionNote && h('div', { className: 'av-desc-note' }, descriptionNote),
            h('div', { className: 'av-import-foot' }, h('span', null, tr('只读扫描 · 不上传代码','Read-only scan · no code upload')), h('div', null,
              h('button', { className: 'av-btn', type: 'button', onClick: () => setAddOpen(false) }, tr('取消','Cancel')),
              h('button', { className: 'av-btn primary', type: 'button', disabled: !path || !draftName.trim() || Boolean(busy) || descriptionBusy, onClick: startScan }, busy ? tr('扫描中…','Scanning…') : descriptionBusy ? tr('解析描述中…','Parsing description…') : tr('开始扫描 →','Start scan →')))))));

      const removeSelectedDirs = Object.keys(removeDirs).filter((dir) => removeDirs[dir]);
      const removeCopy = removeTarget
        ? removeSelectedDirs.length
          ? tr(`从 ArcVista 移除「${removeTarget.name}」？会删除勾选的 ${removeSelectedDirs.length} 项产物，但不会删除本地源码。`, `Remove “${removeTarget.name}” from ArcVista? The ${removeSelectedDirs.length} selected artifact items will be deleted; local source stays.`)
          : tr(`从 ArcVista 移除「${removeTarget.name}」？不会删除任何产物，只移除注册记录。`, `Remove “${removeTarget.name}” from ArcVista? No artifacts will be deleted; only the registration is removed.`)
        : '';
      const removeDialog = removeTarget && h('div', {
        className: 'av-folder-scrim',
        onMouseDown: (event) => { if (event.target === event.currentTarget && busy !== removeTarget.id) { setRemoveTarget(null); setRemoveError(''); } },
      },
        h('section', { className: 'av-remove-dialog', role: 'dialog', 'aria-label': tr('移除项目', 'Remove project') },
          h('div', { className: 'av-remove-head' },
            h('div', null,
              h('div', { className: 'av-kicker' }, 'REMOVE PROJECT'),
              h('h2', null, tr('移除项目', 'Remove project'))),
            h('button', { className: 'av-af-close', type: 'button', disabled: busy === removeTarget.id, onClick: () => { setRemoveTarget(null); setRemoveError(''); }, title: tr('关闭', 'Close') }, '×')),
          h('p', { className: 'av-remove-copy' }, removeCopy),
          h('div', { className: 'av-remove-options' },
            [['.arcvista', tr('分析快照、Wiki、架构与代码图谱产物', 'Snapshots, Wiki, architecture and code graph')],
             ['.comet', tr('Comet 工作流状态与变更产物', 'Comet workflow state and change artifacts')],
             ['graphify-out', tr('Graphify CLI 输出目录', 'Graphify CLI output directory')]].map(([dir, description]) => h('label', { className: 'av-remove-option', key: dir },
              h('input', {
                type: 'checkbox',
                checked: Boolean(removeDirs[dir]),
                onChange: (event) => setRemoveDirs((current) => ({ ...current, [dir]: event.target.checked })),
              }),
              h('span', null, h('code', null, dir), h('small', null, description))))),
          removeError && h('div', { className: 'av-error', style: { margin: '0 18px 12px' } }, removeError),
          h('div', { className: 'av-remove-foot' },
            h('span', null, tr('源码与 .git 不会被删除', 'Source and .git are never deleted')),
            h('div', { className: 'av-remove-actions' },
              h('button', { className: 'av-btn', type: 'button', disabled: busy === removeTarget.id, onClick: () => { setRemoveTarget(null); setRemoveError(''); } }, tr('取消', 'Cancel')),
              h('button', { className: 'av-btn danger', type: 'button', disabled: busy === removeTarget.id, onClick: () => removeProject(removeTarget, removeSelectedDirs) }, busy === removeTarget.id ? tr('移除中…', 'Removing…') : tr('确认移除', 'Remove')))))); 
      const pageClass = `av-page av-ios ${theme === 'day' ? 'av-theme-day' : theme === 'ink' ? 'av-theme-ink' : ''}`;
      const settingRow = (title, description, control) => h('div', { className: 'av-setting-row' },
        h('div', { className: 'av-sr-main' }, h('b', null, title), h('span', null, description)), control);
      const toggle = (on, onClick) => h('button', { type: 'button', className: `av-switch ${on ? 'on' : ''}`, role: 'switch', 'aria-checked': on, onClick }, h('i'));
      const panel = (title, tag, body) => h('section', { className: 'av-panel' },
        h('div', { className: 'av-panel-head' }, h('div', { className: 'av-panel-title' }, title), h('span', { className: 'av-tag' }, tag)),
        h('div', { className: 'av-panel-body' }, body));
      const providers = modelCatalog.providers || [];
      const selectedProvider = modelSelection?.provider || modelCatalog.current?.provider || providers[0]?.id || '';
      const providerInfo = providers.find((provider) => provider.id === selectedProvider);
      const selectedModel = modelSelection?.model || modelCatalog.current?.model || providerInfo?.models?.[0]?.id || '';
      const modelLabel = modelSelection?.model || modelCatalog.current?.model || tr('跟随 DSH 默认', 'DSH default');
      const chooseProvider = (providerId) => {
        const provider = providers.find((item) => item.id === providerId);
        const first = provider?.models?.[0];
        setModelSelection(first ? { provider: providerId, model: first.id, reasoningEffort: first.reasoning?.defaultEffort } : null);
      };
      const chooseModel = (modelId) => setModelSelection({ provider: selectedProvider, model: modelId, reasoningEffort: modelSelection?.reasoningEffort });
      const themeOptions = [
        ['night', tr('夜航', 'Night')],
        ['day', tr('日间', 'Day')],
        ['ink', tr('墨蓝', 'Ink')],
        ['system', tr('跟随系统', 'System')],
      ];
      const languageOptions = [['zh', '中文'], ['en', 'English']];
      const syncPanel = panel(tr('远程同步', 'Remote sync'), syncReady ? 'ON' : 'OFF', [
        settingRow(tr('启用远程同步', 'Enable remote sync'), tr('关闭时，系统详情页不显示同步按钮。', 'When off, the sync action is hidden in project detail.'), toggle(syncEnabled, () => setSyncEnabled(!syncEnabled))),
        settingRow(tr('服务器地址', 'Server URL'), tr('插件把脱敏后的项目元数据推送到这个平台后端。', 'Project metadata is pushed to this platform backend.'), h('input', { className: 'av-api-input', type: 'url', value: platformUrl, onChange: (event) => setPlatformUrl(event.target.value), placeholder: 'http://localhost:8787' })),
        settingRow(tr('健康探测', 'Health probe'), tr('每 10 秒请求平台 /api/health，检测服务是否在线。', 'Requests platform /api/health every 10 seconds.'), h('div', { className: 'av-health' },
          h('span', { className: `av-health-dot ${platformHealth.status}` }, platformHealth.status === 'online' ? tr('服务正常', 'Online') : platformHealth.status === 'offline' ? tr('连接失败', 'Offline') : platformHealth.status === 'checking' ? tr('检测中', 'Checking') : tr('未开启', 'Idle')),
          platformHealth.latencyMs != null && h('em', null, `${platformHealth.latencyMs}ms`),
          h('button', { className: 'av-btn sm', type: 'button', disabled: !syncReady, onClick: () => probePlatform(platformUrl) }, tr('立即检测', 'Test')))),
        settingRow(tr('前端地址', 'Web URL'), tr('platform/web 的部署地址；子插件安装包从这里的 /plugins/ 下载。', 'The platform/web deployment URL; subplugin packages download from its /plugins/ path.'), h('div', { className: 'av-url-row' }, h('input', { className: 'av-api-input', type: 'url', value: webUrl, onChange: (event) => { setWebUrl(event.target.value); setFrontendCheck({ status: 'idle', message: '' }); }, placeholder: 'http://localhost:5173' }), h('button', { className: 'av-btn sm', type: 'button', disabled: frontendCheck.status === 'checking', onClick: checkFrontend }, frontendCheck.status === 'checking' ? tr('检测中…','Checking…') : tr('检测','Check')), h('span', { className: `av-url-status ${frontendCheck.status}` }, frontendCheck.message))),
        settingRow(tr('同步范围', 'Sync scope'), tr('项目摘要、快照、SDD 需求与插件状态；不含源码。', 'Project summary, snapshots, SDD requirements and plugin state; never source code.'), h('span', { className: 'av-sr-val' }, tr('仅元数据', 'Metadata only'))),
        syncEnabled && !syncReady && h('div', { className: 'av-settings-warning' }, tr('请填写以 http:// 或 https:// 开头的服务器地址。', 'Enter a server URL starting with http:// or https://.')),
      ]);
      const modelPanel = panel(tr('分析与模型', 'Analysis & model'), 'DSH NATIVE', [
        settingRow(tr('DSH 模型', 'DSH model'), tr('架构图、摘要与 Wiki 使用这个模型；不会改写 DSH 全局默认。', 'Used for architecture, summaries and Wiki; does not change the global DSH default.'), h('div', { className: 'av-model-picker' },
          h('select', { className: 'av-select', value: selectedProvider, onChange: (event) => chooseProvider(event.target.value) }, providers.length ? providers.map((provider) => h('option', { key: provider.id, value: provider.id }, provider.name || provider.id)) : h('option', { value: '' }, tr('没有可用模型', 'No models'))),
          h('select', { className: 'av-select', value: selectedModel, onChange: (event) => chooseModel(event.target.value) }, (providerInfo?.models || []).map((model) => h('option', { key: model.id, value: model.id }, model.name || model.id))))),
        settingRow(tr('使用模型增强摘要与 Wiki', 'Enrich summaries and Wiki with model'), tr('架构图始终使用模型；这个开关只控制摘要与 Wiki 是否再调用模型。', 'Architecture always uses the model; this only toggles summary/Wiki enrichment.'), toggle(options.useModel, () => setOptions((current) => ({ ...current, useModel: !current.useModel })))),
        settingRow(tr('当前模型', 'Current model'), tr('来自 DSH 模型服务；分析结果会记录 provider / model。', 'Resolved from the DSH model service; snapshots record provider/model.'), h('span', { className: 'av-sr-val' }, modelLabel)),
        settingRow(tr('模型输出上限', 'Model output limit'), tr('所有分析业务（摘要、Wiki、架构、下钻）单次模型调用的 maxTokens，默认 256k；DSH 提供商仍可能有更小的硬上限。修改后立即用于下一次任务。', 'maxTokens for every analysis model call (summary, Wiki, architecture, drilldown); default 256k, and the provider may still impose a lower hard cap. Applies to the next run immediately.'), h('select', {
          className: 'av-select',
          value: String(options.modelMaxTokens || 262144),
          onChange: (event) => setOptions((current) => ({ ...current, modelMaxTokens: Number(event.target.value) || 262144 })),
        }, [[8192, '8k'], [16384, '16k'], [32768, '32k'], [65536, '64k'], [131072, '128k'], [262144, '256k'], [393216, '384k']].map(([value, label]) => h('option', { key: value, value: String(value) }, `${label} tokens`)))),
        settingRow(tr('模型调用超时', 'Model call timeout'), tr('摘要/Wiki/README 的单次等待上限；系统画像把该值作为模型分析与自动修复的总预算，默认 15 分钟。超时直接报错，不降级。', 'Per-call limit for summaries/Wiki/README; architecture uses it as the total budget for model analysis and automatic repair. Timeout fails directly without fallback.'), h('select', {
          className: 'av-select',
          value: String(options.modelTimeoutMs || 900000),
          onChange: (event) => setOptions((current) => ({ ...current, modelTimeoutMs: Number(event.target.value) || 900000 })),
        }, [60000, 120000, 180000, 300000, 600000, 900000, 1800000, 3600000].map((value) => h('option', { key: value, value: String(value) }, `${value / 60000} min`)))),
        settingRow(tr('分析范围', 'Analysis scope'), tr('默认只读；忽略 node_modules、dist、lockfile。', 'Read-only; ignores node_modules, dist and lockfiles.'), h('span', { className: 'av-sr-val' }, tr('只读 · 忽略构建产物', 'Read-only · ignore build output'))),
        settingRow(tr('产物目录', 'Output directory'), tr('每个项目根目录下的 .arcvista/，随 Git 提交。', 'Written to .arcvista/ in each project root, committed with Git.'), h('span', { className: 'av-sr-val' }, '.arcvista/')),
      ]);
      const interfacePanel = panel(tr('界面', 'Interface'), 'LOCAL', [
        settingRow(tr('主题', 'Theme'), tr('三套表面与跟随系统。', 'Three surfaces plus system mode.'), h('div', { className: 'av-segment' }, themeOptions.map(([value, label]) => h('button', { key: value, type: 'button', className: themeMode === value ? 'on' : '', onClick: () => setThemeMode(value) }, label)))),
        settingRow(tr('语言', 'Language'), tr('界面语言；生成物保持当前语言。', 'Interface language; generated artifacts keep their own language.'), h('div', { className: 'av-segment' }, languageOptions.map(([value, label]) => h('button', { key: value, type: 'button', className: lang === value ? 'on' : '', onClick: () => setLang(value) }, label)))),
        settingRow(tr('默认落点', 'Landing page'), tr('打开 ArcVista 时先看到的页面。', 'First page shown when ArcVista opens.'), h('span', { className: 'av-sr-val' }, tr('所有项目', 'Projects'))),
      ]);
      const privacyPanel = panel(tr('隐私', 'Privacy'), 'LOCAL FIRST', [
        settingRow(tr('远程同步', 'Remote sync'), tr('只推送白名单元数据，源码不出本机。', 'Only allowlisted metadata; source never leaves this machine.'), h('span', { className: 'av-sr-val' }, syncReady ? tr('已开启', 'On') : tr('已关闭', 'Off'))),
        settingRow(tr('模型调用', 'Model calls'), tr('代码片段只在本次请求内使用，不训练、不落盘。', 'Code snippets are used per request; not trained or stored.'), h('span', { className: 'av-sr-val' }, 'DSH')),
        settingRow(tr('日志', 'Logs'), tr('保留 7 天，可随时清空。', 'Retained for 7 days; clear at any time.'), h('span', { className: 'av-sr-val' }, tr('7 天', '7 days'))),
      ]);
      const projectConfigPanel = panel(tr('项目类型与模块', 'Project types & modules'), 'READ ONLY', [
        appConfig?.modules?.length && appConfig?.projectTypes?.length
          ? h('div', { className: 'av-config-table-wrap' },
            h('table', { className: 'av-config-table' },
              h('thead', null, h('tr', null,
                h('th', { scope: 'col' }, tr('项目类型', 'Project type')),
                appConfig.modules.map((module) => h('th', { key: module.id, scope: 'col' }, tr(module.label, module.labelEn))))),
              h('tbody', null, appConfig.projectTypes.map((type) => h('tr', { key: type.id },
                h('td', null, h('b', null, tr(type.label, type.labelEn))),
                appConfig.modules.map((module) => {
                  const on = Array.isArray(type.moduleIds) && type.moduleIds.includes(module.id);
                  return h('td', { key: module.id, className: on ? 'on' : 'off' },
                    h('span', {
                      className: 'av-config-dot',
                      role: 'img',
                      'aria-label': tr(on ? '已启用' : '未启用', on ? 'Enabled' : 'Not enabled'),
                    }));
                })))),
              h('caption', null, tr('固定映射，项目内可在此基础上增删；概览固定启用。', 'Fixed mapping; projects can add or remove modules, and Overview stays enabled.'))))
          : h('div', { className: 'av-empty' }, tr('读取配置…', 'Loading config…')),
        appConfig?.tags?.length ? h('div', { className: 'av-tag-picker av-config-tags' },
          appConfig.tags.map((tag) => h('span', { key: tag, className: 'av-tag-chip' }, tag))) : null,
      ]);
      const aboutPanel = h('section', { className: 'av-panel' }, h('div', { className: 'av-panel-body av-about' },
        h('div', { className: 'av-tag', style: { color: 'var(--av-rust)' } }, 'ARCVISTA 1.0.4'),
        h('p', null, tr('本地优先的系统观测台。插件在 DSH 内运行，平台汇集元数据。', 'A local-first system observatory. The plugin runs in DSH; the platform gathers metadata.')),
        h('div', { className: 'av-stat-row' }, h('span', null, tr('数据目录', 'Data dir')), h('b', null, '~/.dsh/arcvista')),
        h('div', { className: 'av-stat-row' }, h('span', null, tr('快照', 'Snapshots')), h('b', null, String(stats.snapshots)))));
      const doctorPanel = panel(tr('诊断', 'Diagnostics'), 'DOCTOR', h('pre', { className: 'av-code-block' }, 'arcvista doctor\n✓ DSH host\n✓ .arcvista writable\n✓ git hooks\n✓ platform token'));
      const copyPluginPath = async (plugin) => {
        if (!plugin.directory) return;
        try {
          await navigator.clipboard.writeText(plugin.directory);
          setCopiedPlugin(plugin.id);
          setTimeout(() => setCopiedPlugin(''), 1800);
        } catch {
          setAddError(tr('复制失败，请手动选择目录','Copy failed; select the path manually'));
        }
      };
      const installSubplugins = async (ids) => {
        const targets = [...new Set(ids)].filter(Boolean);
        if (!targets.length || subpluginJob?.status === 'running') return;
        setSubpluginError(''); setPluginsOpen(true);
        try {
          const response = await fetch('/arcvista/api/subplugins/install', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ids: targets, packageUrl: webUrl.trim() }),
          });
          const data = await response.json().catch(() => null);
          if (!response.ok) throw new Error(data?.message || data?.error || '安装启动失败');
          let current = data.job;
          setSubpluginJob(current);
          while (current?.status === 'running') {
            await new Promise((resolve) => setTimeout(resolve, 900));
            const polled = await fetch(`/arcvista/api/subplugins/install/${encodeURIComponent(current.id)}`);
            const payload = await polled.json().catch(() => null);
            if (!polled.ok) throw new Error(payload?.message || payload?.error || '读取安装进度失败');
            current = payload.job;
            setSubpluginJob(current);
          }
          await loadSubplugins();
          if (current?.status === 'done' || (current && Object.values(current.items || {}).every((item) => item.status === 'done'))) {
            window.localStorage.setItem('arcvista.subpluginsOnboarded', '1');
            setSubpluginsOnboarded(true);
          }
        } catch (failure) {
          setSubpluginError(String(failure?.message || failure));
          setSubpluginJob(null);
        }
      };
      const dismissSubplugins = () => {
        window.localStorage.setItem('arcvista.subpluginsOnboarded', '1');
        setSubpluginsOnboarded(true);
        setPluginsOpen(false);
      };
      const requestUninstall = (plugin) => {
        setSubpluginError('');
        setUninstallTarget(plugin);
      };
      const confirmUninstall = async () => {
        const plugin = uninstallTarget;
        if (!plugin || uninstalling) return;
        setUninstalling(plugin.id); setSubpluginError('');
        try {
          const response = await fetch('/arcvista/api/subplugins/uninstall', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ ids: [plugin.id] }),
          });
          const data = await response.json().catch(() => null);
          if (!response.ok) throw new Error(data?.message || data?.error || '卸载失败');
          const result = data?.items?.find((item) => item.id === plugin.id);
          if (result && result.ok === false) throw new Error(result.error || '卸载失败');
          await loadSubplugins();
          if (result?.restartRequired) setSubpluginError(tr('已卸载；重启 DSH 后完全生效。','Uninstalled; restart DSH for it to take full effect.'));
        } catch (failure) {
          setSubpluginError(String(failure?.message || failure));
        } finally {
          setUninstalling('');
          setUninstallTarget(null);
        }
      };
      const uninstallDialog = uninstallTarget ? h(ConfirmDialog, {
        open: true,
        title: uninstallTarget.source === 'legacy'
          ? tr(`隐藏 ${uninstallTarget.name}？`, `Hide ${uninstallTarget.name}?`)
          : tr(`卸载 ${uninstallTarget.name}？`, `Uninstall ${uninstallTarget.name}?`),
        message: uninstallTarget.source === 'legacy'
          ? tr('会隐藏旧内置版本，不会删除源码；之后可从平台重新安装。', 'The legacy asset will be hidden and its source kept; you can reinstall from the platform.')
          : tr(`会移除本地安装目录${uninstallTarget.kind === 'dsh-bundle' ? '和 DSH profile 中的 bundle' : ''}，之后可从平台重新安装。`, `Its local install directory${uninstallTarget.kind === 'dsh-bundle' ? ' and the profile bundle' : ''} will be removed; you can reinstall from the platform.`),
        confirmLabel: uninstallTarget.source === 'legacy' ? tr('隐藏', 'Hide') : tr('卸载', 'Uninstall'),
        danger: uninstallTarget.source !== 'legacy',
        busy: uninstalling === uninstallTarget.id,
        onConfirm: confirmUninstall,
        onCancel: () => { if (!uninstalling) setUninstallTarget(null); },
      }) : null;
      const missingPlugins = subplugins.filter((plugin) => !plugin.installed);
      const installRunning = subpluginJob?.status === 'running';
      const canInstall = Boolean(subpluginPlatform?.online) && !installRunning;
      const installLabel = (plugin) => {
        const job = subpluginJob?.items?.[plugin.id];
        if (job?.status === 'downloading' || job?.status === 'verifying' || job?.status === 'extracting' || job?.status === 'installing') return job.stage || tr('安装中…','Installing…');
        if (job?.status === 'done') return tr('已安装','Installed');
        if (job?.status === 'error') return tr('重试','Retry');
        if (plugin.updateAvailable) return tr('更新','Update');
        return tr('安装','Install');
      };
      const pluginCards = subplugins.length ? subplugins.map((plugin) => {
        const job = subpluginJob?.items?.[plugin.id];
        const active = job && ['downloading', 'verifying', 'extracting', 'installing'].includes(job.status);
        const failed = job?.status === 'error';
        const installedTag = plugin.installed
          ? h('span', { className: 'av-tag ok' }, plugin.updateAvailable ? tr('可更新','Update') : tr('已安装','Installed'))
          : plugin.downloadable ? h('span', { className: 'av-tag' }, tr('未安装','Not installed')) : h('span', { className: 'av-tag risk' }, tr('不可下载','Unavailable'));
        const copyMark = copiedPlugin === plugin.id
          ? h('svg', { width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, 'aria-hidden': true }, h('path', { d: 'm3 8.5 3 3 7-7' }))
          : h('svg', { width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, 'aria-hidden': true }, h('rect', { x: 5, y: 5, width: 8, height: 8, rx: 1 }), h('path', { d: 'M3 11V3h8' }));
        const sourceLabel = plugin.source === 'legacy' ? tr('旧版内置','Legacy') : plugin.source === 'hidden' ? tr('已隐藏','Hidden') : plugin.installed ? tr('平台安装','Managed') : tr('未安装','Not installed');
        return h('section', { className: 'av-plugin-card', key: plugin.id },
          h('div', { className: 'av-plugin-head' }, h('div', null, h('div', { className: 'av-plugin-kicker' }, plugin.id.toUpperCase()), h('h2', null, plugin.name)), installedTag),
          h('div', { className: 'av-plugin-version' },
            h('span', null, `v${plugin.version}`),
            h('span', { className: 'av-plugin-kind' }, plugin.kind === 'dsh-bundle' ? 'DSH bundle' : tr('本地资源','Local asset')),
            plugin.availableVersion && plugin.availableVersion !== plugin.version ? h('em', null, `${tr('平台版本','Platform')} v${plugin.availableVersion}`) : null),
          h('p', null, plugin.description),
          job && job.status !== 'done' ? h('div', { className: 'av-plugin-job' },
            h('div', { className: 'av-plugin-job-row' }, h('span', null, job.stage || job.status), h('em', null, `${Math.round(Number(job.progress) || 0)}%`)),
            h('div', { className: 'av-progress' }, h('i', { style: { width: `${Math.round(Number(job.progress) || 0)}%` } })),
            job.error ? h('small', { className: 'av-plugin-error' }, job.error) : null) : null,
          plugin.installed && plugin.directory
            ? h('div', { className: 'av-plugin-path' },
              h('code', { title: plugin.directory }, plugin.directory),
              h('button', { className: 'av-copy-btn', type: 'button', onClick: () => copyPluginPath(plugin), title: copiedPlugin === plugin.id ? tr('已复制','Copied') : tr('复制路径','Copy path'), 'aria-label': tr('复制路径','Copy path') }, copyMark))
            : h('div', { className: 'av-plugin-path' }, h('code', null, plugin.downloadable ? tr('从平台下载安装包','Download from the platform') : tr('平台未提供安装包','No platform package'))),
          failed ? h('div', { className: 'av-plugin-error' }, job.error || tr('安装失败，可重试','Install failed; retry')) : null,
          h('div', { className: 'av-plugin-foot' },
            h('span', { className: 'av-plugin-source' }, sourceLabel),
            plugin.children?.length ? h('span', { className: 'av-plugin-children' }, plugin.children.map((child) => h('em', { key: child }, child))) : null,
            h('span', { className: 'av-plugin-actions' },
              plugin.installed
                ? h('button', {
                  className: 'av-btn sm danger',
                  type: 'button',
                  disabled: Boolean(uninstalling) || installRunning,
                  onClick: () => requestUninstall(plugin),
                }, uninstalling === plugin.id ? tr('卸载中…','Removing…') : tr('卸载','Uninstall'))
                : null,
              (!plugin.installed || plugin.updateAvailable || failed) ? h('button', {
                className: 'av-btn sm primary',
                type: 'button',
                disabled: active || (!plugin.installed && (!canInstall || !plugin.downloadable)),
                onClick: () => installSubplugins([plugin.id]),
                title: subpluginPlatform?.error || '',
              }, active ? tr('安装中…','Installing…') : installLabel(plugin)) : null)));
      }) : h('div', { className: 'av-empty' }, tr('读取子插件状态…','Loading subplugins…'));
      const pluginsView = h('div', { className: pageClass }, h(PageStyle), h('div', { className: 'av-wrap' },
        h(TopBar, { projectName: tr('插件', 'Plugins'), query, onQuery: setQuery, onAdd: openAddProject, onRefresh: refreshCurrent, onOpenBrowser: openInBrowser, onSettings: () => { setSettingsOpen(true); setPluginsOpen(false); }, onPlugins: () => {}, syncAt: lastSyncAt, theme, syncEnabled: syncReady, health: platformHealth, modelCheck, onCheckModel: checkModel }),
        h('div', { className: 'av-kicker' }, 'ECOSYSTEM · RUNTIMES'),
        h('div', { className: 'av-heading' }, h('div', null, h('h1', null, tr('ArcVista 生态圈', 'The ArcVista ecosystem')), h('p', null, tr('核心包保持轻量；工作流、规格、图表与 Graphify 引擎从当前平台按需下载安装。', 'The core stays small; workflows, specs, diagrams and the Graphify engine are downloaded from the platform on demand.'))),
          h('div', { className: 'av-plugin-head-actions' },
            missingPlugins.length ? h('button', { className: 'av-btn primary', type: 'button', disabled: !canInstall, onClick: () => installSubplugins(missingPlugins.map((plugin) => plugin.id)) }, installRunning ? tr('安装中…','Installing…') : tr(`安装全部推荐（${missingPlugins.length}）`,`Install recommended (${missingPlugins.length})`)) : null,
            !subpluginsOnboarded ? h('button', { className: 'av-btn', type: 'button', onClick: dismissSubplugins }, tr('跳过后再说','Skip for now')) : null)),
        (!subpluginPlatform?.online || subpluginError) ? h('div', { className: 'av-plugin-onboard' },
          h('b', null, subpluginPlatform?.online
            ? tr('安装服务异常','Install service unavailable')
            : platformHealth?.status === 'online'
              ? tr('后端在线，但前端安装包地址不可用','Backend is online, but the platform-web package URL is unavailable')
              : tr('前端地址暂不可用，无法下载子插件','The package URL is unavailable; subplugins cannot be downloaded')),
          h('span', null, subpluginError || subpluginPlatform?.error || tr('请在设置中配置前端地址，并确认 platform/web 已部署 plugins/ 目录。','Configure the Web URL and make sure platform/web deploys plugins/.')),
          h('div', { className: 'av-plugin-onboard-actions' }, h('button', { className: 'av-btn sm', type: 'button', disabled: frontendCheck.status === 'checking', onClick: checkFrontend }, frontendCheck.status === 'checking' ? tr('检测中…','Checking…') : tr('检测前端','Check frontend')), h('button', { className: 'av-btn sm', type: 'button', onClick: () => { setSettingsOpen(true); setPluginsOpen(false); } }, tr('去设置','Settings')), frontendCheck.message ? h('span', { className: `av-url-status ${frontendCheck.status}` }, frontendCheck.message) : null)) : null,
        h('div', { className: 'av-plugin-grid' }, pluginCards), uninstallDialog));

      const settingsView = h('div', { className: pageClass }, h(PageStyle), h('div', { className: 'av-wrap' },
        h(TopBar, { projectName: tr('设置', 'Settings'), query, onQuery: setQuery, onAdd: openAddProject, onRefresh: refreshCurrent, onOpenBrowser: openInBrowser, onSettings: () => setSettingsOpen(false), onPlugins: () => { setPluginsOpen(true); setSettingsOpen(false); }, syncAt: lastSyncAt, theme, syncEnabled: syncReady, health: platformHealth, modelCheck, onCheckModel: checkModel }),
        h('div', { className: 'av-kicker' }, 'SETTINGS · LOCAL'),
        h('div', { className: `av-heading av-settings-head ${settingsSaved ? 'saved' : ''}` },
          h('div', null, h('h1', null, tr('设置，都在这台机器上。', 'Settings, all on this machine.')), h('p', null, tr('模型走 DSH 当前选择；分析产物跟着项目 Git；平台只接收同步的元数据，源码不出本机。', 'The model follows your DSH selection; artifacts follow project Git; the platform only receives synced metadata.'))),
          h('div', { className: 'av-settings-actions' },
            h('button', { className: 'av-btn primary', type: 'button', onClick: () => { setSettingsSaved(true); setTimeout(() => setSettingsSaved(false), 2200); } }, settingsSaved ? tr('已保存', 'Saved') : tr('保存设置', 'Save settings')))),
        h('div', { className: 'av-settings-grid' },
          h('div', { className: 'av-settings-col' }, syncPanel, modelPanel, projectConfigPanel, interfacePanel, privacyPanel),
          h('aside', { className: 'av-settings-rail' }, aboutPanel, doctorPanel)), addDialog, folderModal));

      if (pluginsOpen) return pluginsView;
      if (settingsOpen) return settingsView;
      if (selected) return h('div', { className: pageClass }, h(PageStyle), h('div', { className: 'av-wrap' }, h(TopBar, { projectName: selected.name, subpage, query, onQuery: setQuery, onAdd: openAddProject, onRefresh: refreshCurrent, onOpenBrowser: openInBrowser, onSettings: () => { setSettingsOpen(true); setPluginsOpen(false); }, onPlugins: () => { setPluginsOpen(true); setSettingsOpen(false); }, syncAt: selected.lastSyncedAt || lastSyncAt, theme, syncEnabled: syncReady, health: platformHealth, modelCheck, onCheckModel: checkModel }), h(ProjectDetailView, { project: selected, onChanged: load, onSubpage: setSubpage, options, platformUrl, modelSelection, modelCatalog, syncEnabled: syncReady, platformHealth, refreshToken, appConfig })), addDialog, folderModal);

      const projectList = loading
        ? h('div', { className: 'av-loading' }, '读取项目…')
        : visibleProjects.length
          ? h('div', { className: 'av-overview' },
            h('div', { className: 'av-list av-matrix' },
              h('div', { className: 'av-row head' },
                h('span', null, '项目'), h('span', null, tr('状态','Status')), h('span', null, '类型'), h('span', null, '覆盖'), h('span', null, tr('风险','Risks')), h('span', null, tr('接口','Endpoints')), h('span', null, tr('快照','Snapshots')), h('span', null, tr('操作','Actions'))),
              visibleProjects.map((project) => {
                const snap = project.latestSnapshot || {};
                const coverage = Number(snap.coverage || 0);
                const bars = Array.from({ length: 10 }, (_, index) => h('i', { key: index, className: index < Math.round(coverage / 10) ? (coverage < 50 ? 'hot' : 'on') : '' }));
                const analyzing = project.analysisStatus === 'running';
                const progress = Number.isFinite(Number(project.analysisProgress)) ? Math.max(0, Math.min(100, Number(project.analysisProgress))) : null;
                const statusCell = h('span', {
                  className: 'av-status-cell',
                  title: analyzing
                    ? `${project.analysisStage || tr('分析中','Analyzing')}${progress === null ? '' : ` · ${progress}%`}`
                    : project.analysisStatus === 'error' ? project.analysisError || tr('分析失败','Analysis failed') : '',
                },
                  analyzing
                    ? h(React.Fragment, null, h('span', { className: 'av-tag warn' }, tr('分析中','Analyzing')), progress === null ? null : h('em', null, `${progress}%`))
                    : statusTag(project),
                  !analyzing && project.analysisStatus === 'error' ? h('em', { className: 'av-status-hint' }, tr('可重试','Retry')) : null);
                return h('div', { className: 'av-row', key: project.id },
                  h('span', { className: 'av-sys-ident' }, h('i', { className: `av-status-dot ${project.status || ''}` }), h('div', null, h('b', null, project.name), h('small', null, project.path))),
                  statusCell,
                  h('span', { className: 'av-meta' }, project.kind || '待识别'),
                  h('span', { className: 'av-cov' }, h('span', { className: 'av-cov-bars' }, bars), h('em', null, `${coverage}%`)),
                  h('span', { className: 'av-risk-n' }, String(snap.riskCount ?? '—')),
                  h('span', { className: 'av-meta' }, String(snap.endpointCount ?? '—')),
                  h('span', { className: 'av-meta' }, project.latestVersion || '—'),
                  h('span', { className: 'av-actions' },
                    h('button', { className: 'av-btn sm', type: 'button', onClick: () => setSelected(project) }, tr('查看','Open')),
                    h('button', { className: 'av-btn sm primary', type: 'button', disabled: busy === project.id || analyzing, title: analyzing ? tr('正在分析中，不能重复分析','Analysis is running') : '', onClick: () => analyzeProject(project) }, analyzing ? tr('分析中','Analyzing') : busy === project.id ? '…' : tr('分析','Analyze')),
                    h('button', { className: 'av-btn sm danger', type: 'button', disabled: busy === project.id || analyzing, title: analyzing ? tr('正在分析中，不能移除','Analysis is running') : '', onClick: () => openRemoveProject(project) }, tr('移除','Remove'))));
              })),
            h('aside', { className: 'av-rail' },
              h('section', { className: 'av-rail-panel' },
                h('div', { className: 'av-rail-head' }, tr('需要关注','Needs attention'), h('span', null, `${attention.length}`)),
                attention.length ? attention.slice(0, 4).map((project) => h('div', { className: 'av-attn', key: project.id }, h('strong', null, project.name), h('span', null, project.latestSnapshot ? `${project.latestSnapshot.riskCount} 项风险 · 覆盖 ${project.latestSnapshot.coverage}%` : '尚未分析'))) : h('div', { className: 'av-rail-empty' }, tr('当前没有需要关注的系统','Nothing needs attention right now'))),
              h('section', { className: 'av-rail-panel' },
                h('div', { className: 'av-rail-head' }, tr('最近活动','Recent activity'), h('span', null, 'LOCAL')),
                activity.length ? activity.map((project, index) => h('div', { className: 'av-act', key: `${project.id}-${index}` }, h('span', null, new Date(project.lastAnalyzedAt || project.latestSnapshot?.createdAt).toLocaleDateString('zh-CN')), h('b', null, project.name), h('em', null, '分析完成'))) : h('div', { className: 'av-rail-empty' }, tr('还没有本地分析记录','No local analysis yet')))))
          : h('div', { className: 'av-empty' }, query ? tr('没有匹配的项目，换个关键词。','No matching projects. Try another keyword.') : tr('还没有项目。选择文件夹开始。','No projects yet. Choose a folder to begin.'));

      return h('div', { className: pageClass }, h(PageStyle), h('div', { className: 'av-wrap' },
        h(TopBar, { projectName: 'LOCAL', query, onQuery: setQuery, onAdd: openAddProject, onRefresh: refreshCurrent, onOpenBrowser: openInBrowser, onSettings: () => { setSettingsOpen(true); setPluginsOpen(false); }, onPlugins: () => { setPluginsOpen(true); setSettingsOpen(false); }, syncAt: lastSyncAt, theme, syncEnabled: syncReady, health: platformHealth, modelCheck, onCheckModel: checkModel }),
        h('section', { className: 'av-ios-hero' },
          h('div', { className: 'av-ios-hero-top' }, h('span', { className: 'av-ios-eyebrow' }, '✦ ARC VISTA · WORKSPACE'), h('span', { className: 'av-ios-glass-pill' }, `${stats.total} Projects · ${stats.snapshots} Snapshots`)),
          h('h2', null, tr('所有项目，一眼看清', 'Every project, at a glance')),
          h('p', { className: 'av-ios-hero-summary' }, tr('项目与源码留在本机；选一个项目进入系统画像、接口、规范、业务 Wiki、业务流程与影响分析。每次分析都是一份不可变快照，可随时回看、对比。', 'Projects and source stay on this machine. Open a project for its portrait, API, conventions, Wiki, processes and impact analysis. Every analysis is an immutable snapshot that can be revisited and compared.')),
          h('div', { className: 'av-ios-hero-bottom' },
            h('div', { className: 'av-ios-hero-stats' }, h('span', null, `● ${tr('已接入','Connected')} ${stats.total} ${tr('个项目','projects')}`), h('span', null, `● ${stats.snapshots} ${tr('个快照','snapshots')}`), h('span', null, `● ${stats.endpoints} ${tr('个接口','endpoints')}`), h('span', null, `● ${stats.risks} ${tr('项风险待跟进','risks to follow up')}`)),
            h('button', { className: 'av-ios-hero-cta', type: 'button', onClick: openAddProject }, `＋ ${tr('添加项目','Add project')} →`))),
        h('div', { className: 'av-ios-home-head' },
          h('div', null, h('h1', null, tr('所有项目', 'All projects')), h('p', null, tr('本地项目只读扫描 · 结果写入 .arcvista 快照 · 代码不出本机', 'Read-only local scan · Results stored in .arcvista snapshots · Source never leaves this machine'))),
          h('span', { className: 'av-ios-status' }, `${stats.total} ${tr('个项目已接入','connected')}`)),
        h('div', { className: 'av-stats' },
          h('div', { className: 'av-stat' }, h('span', null, tr('已接入','Connected')), h('b', null, stats.total)),
          h('div', { className: 'av-stat' }, h('span', null, tr('快照','Snapshots')), h('b', null, stats.snapshots)),
          h('div', { className: 'av-stat' }, h('span', null, tr('接口','Endpoints')), h('b', null, stats.endpoints)),
          h('div', { className: 'av-stat' }, h('span', null, tr('架构风险','Risks')), h('b', null, stats.risks))),
        error && h('div', { className: 'av-error' }, error),
        h('div', { className: 'av-section-title' }, h('h2', null, tr('系统矩阵','System matrix')), h('span', null, 'LOCAL WORKSPACES')),
        projectList,
        h('div', { className: 'av-info-grid' },
          h('section', { className: 'av-info-card' }, h('div', { className: 'av-tag' }, 'LOCAL FIRST'), h('h3', null, tr('源码不离开本机','Source never leaves the machine')), h('p', null, tr('插件只读扫描目录，分析结果写入项目 .arcvista/ 快照；平台只接收脱敏后的元数据。','The plugin only scans the directory and writes .arcvista/ snapshots; the platform receives metadata only.'))),
          h('section', { className: 'av-info-card' }, h('div', { className: 'av-tag' }, 'IMMUTABLE SNAPSHOTS'), h('h3', null, tr('每次分析都是一份快照','Every analysis is a snapshot')), h('p', null, tr('版本可切换、可对比；新分析不会覆盖旧结果，团队可以回看任意一次系统状态。','Snapshots can be switched and compared; a new analysis never overwrites an old one.'))),
          h('section', { className: 'av-info-card' }, h('div', { className: 'av-tag' }, 'PLATFORM SYNC'), h('h3', null, tr('元数据同步到管理端','Metadata syncs to the admin platform')), h('p', null, tr('管理员在平台查看所有系统的健康度、风险、SDD 需求与交付进度。','Admins see every system health, risks, SDD requirements and delivery progress on the platform.')))),
        h('div', { className: 'av-foot' }, `ArcVista v${pluginVersion}`), addDialog, folderModal, removeDialog));
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const style = document.createElement('style');
        style.textContent = css;
        document.head.appendChild(style);
        ctx.effect(() => () => { style.remove(); });
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: 'arcvista', order: 20, label: 'ArcVista' }, ArcVistaIcon));
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'arcvista' }, ArcVistaMain));
      },
    };
  },
});