/* ArcVista v2 · system workspace: portrait, drilldown, modules, API, conventions, wiki, workflow, capabilities */
(function () {
  const DATA = window.DATA;
  const AV = window.AV;

  const TAB_LABELS = [
    { id: "portrait", label: "系统画像" },
    { id: "api", label: "接口清单" },
    { id: "conventions", label: "规范" },
    { id: "wiki", label: "业务 Wiki" },
    { id: "workflow", label: "工作流" }
  ];

  /* =====================================================================
     Header
     ===================================================================== */
  AV.views.workspace = function () {
    const st = AV.state;
    const s = AV.sys(st.systemId);
    const ws = AV.currentWorkspace();
    if (!s || !ws) {
      return '<div class="empty"><div class="glyph">' + AV.icon("folder") + '</div><h3>还没有选择项目</h3><p>从所有项目看板打开一个已生成快照的项目。</p><button class="btn primary" data-action="go" data-route="overview">返回所有项目</button></div>';
    }
    const snapshots = AV.snapshotList(ws);
    const latest = snapshots[0];
    const snap = AV.currentSnapshot(ws);
    const isHistory = snap && snap.id !== latest.id;
    const owner = AV.person(s.owner);
    const wfOn = AV.wfEnabled(s.id);
    const pluginOn = ws.capabilities.filter((c) => c.state === "on" || (c.plugin === "comet" && wfOn)).length;
    const counts = {
      api: ws.endpoints.length,
      conventions: ws.conventions.languages.length,
      wiki: ws.wiki.articles.length,
      workflow: wfOn ? ws.workflow.specs.length : null
    };

    const tabs = TAB_LABELS.map((t) =>
      '<button class="wtab ' + (st.tab === t.id ? "on" : "") + '" data-action="select-tab" data-tab="' + t.id + '">' + t.label +
        (counts[t.id] != null ? '<span class="n">' + counts[t.id] + "</span>" : "") +
        (t.id === "workflow" && !wfOn ? '<span class="dot-sm"></span>' : "") +
      "</button>"
    ).join("");

    const chipWorkflow = wfOn
      ? '<span class="chip sage">' + AV.icon("comet") + "Comet " + AV.esc(ws.workflow.version || "0.4.2") + "</span>"
      : '<span class="chip amber">未接工作流</span>';

    const versionOptions = snapshots.map((v) =>
      '<option value="' + AV.esc(v.id) + '"' + (v.id === snap.id ? " selected" : "") + ">" + AV.esc(v.id) + " · " + AV.esc(v.at) + "</option>"
    ).join("");

    return '' +
    '<div class="ws-head reveal">' +
      '<div class="ws-main"><div style="min-width:0">' +
        '<div class="eyebrow">' + AV.esc(s.kindEn) + ' <span class="idx">/ ' + AV.esc(ws.profile.confidence) + "% CONFIDENCE</span></div>" +
        '<div class="ws-title-row"><h1 class="ws-title">' + AV.esc(s.name).replace(" ", " <span class=\"cn\">") + (s.name.indexOf(" ") > -1 ? "</span>" : "") + '</h1><span class="badge">' + AV.esc(s.kind) + "</span>" + (isHistory ? '<span class="chip amber">历史快照</span>' : "") + "</div>" +
        '<div class="ws-chips">' + s.stack.map((t) => '<span class="chip">' + AV.esc(t) + "</span>").join("") + chipWorkflow + '<span class="chip">' + AV.esc(ws.profile.units.length) + " 个分析单元</span></div>" +
        '<div class="ws-meta">' +
          '<span class="m">' + AV.icon("folder") + "<b>" + AV.esc(s.path) + "</b></span>" +
          '<span class="m">' + AV.avatar(s.owner, "sm") + "负责人 <b>" + AV.esc(owner.name) + "</b></span>" +
          '<span class="m">' + AV.icon("clock") + "分析于 <b>" + AV.esc(snap.at) + "</b></span>" +
          '<span class="m">' + AV.icon("git") + "commit <b>" + AV.esc(snap.commit) + "</b></span>" +
          '<span class="m link" data-action="go" data-route="market" title="管理插件">' + AV.icon("plug") + "插件 <b>" + pluginOn + " / " + ws.capabilities.length + "</b></span>" +
        "</div>" +
      "</div>" +
      '<div class="ws-actions">' +
        '<div class="version-control"><span class="vc-label">版本</span><span class="vc-select"><select id="snapshot-select" class="version-select" aria-label="切换快照版本">' + versionOptions + "</select>" + AV.icon("chevronDown") + "</span>" +
          '<button class="btn xs" data-action="compare-versions">' + AV.icon("git") + "对比</button></div>" +
        '<button class="btn" data-action="reanalyze">' + AV.icon("refresh") + "重新分析</button>" +
        '<button class="btn" data-action="go" data-route="sync">' + AV.icon("compass") + "同步</button>" +
        '<button class="icon-btn" data-action="toast-more" aria-label="更多">' + AV.icon("more") + "</button>" +
      "</div>" +
      "</div>" +
      '<div class="snapshot-bar ' + (isHistory ? "is-history" : "") + '">' + AV.icon("git") +
        "<b>.arcvista/snapshots/" + AV.esc(snap.file || "2026-11-25T06-32.json") + "</b><span>· " + snap.files + " 个产物 · " + AV.esc(snap.model) + " · " + AV.esc(snap.duration) + "</span>" +
        '<span class="spacer"></span>' +
        '<code>' + AV.esc(snap.commit) + "</code>" +
        (snap.commit && snap.commit !== "—"
          ? '<span class="ok">' + AV.icon("check") + "已随项目 Git 提交</span>"
          : '<span class="ok" style="color:var(--amber)">' + AV.icon("alert") + "未纳入 Git</span>") +
        (isHistory
          ? `<span class="history-note">${AV.icon("clock")}历史快照 · 只读</span><button class="btn xs" data-action="back-to-latest">回到最新 ${AV.esc(latest.id)}</button>`
          : '<button class="btn xs" data-action="toast-artifacts">查看产物</button>') +
      "</div>" +
    "</div>" +
    '<nav class="wtabs reveal" style="--i:1">' + tabs + "</nav>" +
    '<div class="ws-content reveal" style="--i:2">' + tabContent(st.tab, s, ws) + "</div>";
  };

  function tabContent(tab, s, ws) {
    switch (tab) {
      case "api": return tabApi(s, ws);
      case "conventions": return tabConventions(s, ws);
      case "wiki": return tabWiki(s, ws);
      case "workflow": return tabWorkflow(s, ws);
      default: return tabPortrait(s, ws);
    }
  }

  /* =====================================================================
     Portrait
     ===================================================================== */
  function tabPortrait(s, ws) {
    return '<div class="profile-strip">' +
      '<div class="ps-badge">' + AV.icon("sparkle") + "模型摘要</div>" +
      '<p>' + AV.esc(ws.profile.summary) + "</p>" +
      '<div class="ps-signals">' + ws.profile.signals.map((x) => '<span class="chip">' + AV.esc(x) + "</span>").join("") + "</div>" +
    "</div>" +
    pluginStrip(s, ws) +
    '<div class="portrait-grid">' +
      '<section class="panel map-panel">' + mapPanel(ws) + "</section>" +
      '<aside class="portrait-rail">' + healthPanel(ws) + dddPanel(ws) + "</aside>" +
    "</div>" +
    '<div class="two-col">' + guardsPanel(ws) + driftPanel(ws) + "</div>" +
    tabModules(s, ws);
  }

  function mapPanel(ws) {
    const drill = AV.state.drill;
    if (drill) {
      const svc = ws.services[drill];
      if (svc) {
        const moduleCount = Object.values(svc.internal).reduce((a, x) => a + x.length, 0);
        return `<div class="panel-head"><div class="panel-title">${AV.icon("layers")}模块下钻<span class="sub">/ ${AV.esc(svc.label)} · ${AV.esc(svc.name)}</span></div><div class="panel-tools"><button class="btn xs" data-action="undrill">${AV.icon("arrowRight")}返回全景</button></div></div>
          <div class="diagram-toolbar"><span>4 层 · ${moduleCount} 个模块 · 点击节点查看细节</span><span class="legend"><span class="lg"><i class="client"></i>接入</span><span class="lg"><i class="svc"></i>应用</span><span class="lg"><i class="data"></i>领域 / 基础设施</span></span></div>
          <div class="diagram-stage">${drillSVG(svc)}</div>
          <div class="diagram-foot"><span>${AV.esc(svc.role)} · ${svc.files} 个文件 · ${AV.fmt(svc.loc)} 行 · 覆盖 ${svc.coverage}%</span><span class="link" data-action="open-node" data-id="${drill}">服务详情${AV.icon("arrowUpRight")}</span></div>`;
      }
    }
    const m = ws.map;
    return `<div class="panel-head"><div class="panel-title">${AV.icon("layers")}系统画像<span class="sub">/ SYSTEM PORTRAIT</span></div>
        <div class="panel-tools"><span class="chip">${m.stats.clients} 客户端</span><span class="chip">${m.stats.services} 服务</span><span class="chip">${m.stats.deps} 依赖</span></div></div>
      <div class="diagram-toolbar"><div class="legend"><span class="lg"><i class="client"></i>接入层</span><span class="lg"><i class="svc"></i>服务层</span><span class="lg"><i class="data"></i>数据层</span><span class="lg" style="color:var(--faint)">悬停高亮链路 · 点击下钻</span></div><div class="tools"><button class="on">全景</button><button data-action="toast-dep-view">依赖</button></div></div>
      <div class="diagram-stage">${systemMapSVG(m)}</div>
      <div class="diagram-foot"><span>${m.stats.contracts} 个契约端点 · ${m.stats.services} 个可下钻服务 · 快照已验证</span><span class="hint">${AV.icon("compass")} 点击任意服务查看模块、接口与风险</span></div>`;
  }

  function layoutRow(count, opts) {
    const contentW = 916;
    let w = opts.w;
    let gap = opts.gap;
    if (count <= 2) { w = Math.min(opts.maxW || 220, (contentW - gap * (count - 1)) / count); }
    if (count === 3) { w = Math.min(opts.maxW || 210, (contentW - gap * 2) / 3); }
    const total = w * count + gap * (count - 1);
    const start = 100 + (contentW - total) / 2;
    return { w: w, gap: gap, start: start, total: total };
  }

  function nodeBox(x, y, w, h, opts) {
    const cls = "dg-node" + (opts.hot ? " hot" : "");
    const attrs = opts.noAction ? "" : ' data-action="open-node" data-id="' + opts.id + '" tabindex="0" role="button"';
    return '<g class="' + cls + '"' + attrs + '>' +
      '<rect class="box" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="2"/>' +
      (opts.dot !== false ? '<circle class="n-dot ' + (opts.dotCls || "") + '" cx="' + (x + w - 10) + '" cy="' + (y + 11) + '" r="2"/>' : "") +
      '<text class="n-kind" x="' + (x + 11) + '" y="' + (y + 14) + '">' + AV.esc(opts.kind) + "</text>" +
      '<text class="n-title" x="' + (x + 11) + '" y="' + (y + 31) + '">' + AV.esc(opts.title) + "</text>" +
      '<text class="n-sub" x="' + (x + 11) + '" y="' + (y + 47) + '">' + AV.esc(opts.sub) + "</text>" +
      (opts.stat ? '<text class="n-stat" x="' + (x + 11) + '" y="' + (y + h - 9) + '">' + AV.esc(opts.stat) + "</text>" : "") +
      "</g>";
  }

  function systemMapSVG(m) {
    const H = 600;
    const layers = [
      { id: "clients", n: m.clients.length, y: 58, h: 72, label: "客户端", en: "CLIENTS", num: "01" },
      { id: "gateway", n: 1, y: 178, h: 76, label: "网关", en: "EDGE", num: "02" },
      { id: "services", n: m.services.length, y: 306, h: 78, label: "服务", en: "SERVICES", num: "03" },
      { id: "data", n: m.data.length, y: 492, h: 64, label: "数据", en: "DATA", num: "04" }
    ];
    let svg = '<svg viewBox="0 0 1040 ' + H + '" xmlns="http://www.w3.org/2000/svg" aria-label="系统架构图">';
    svg += '<defs><marker id="arw" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="var(--line-3)"/></marker></defs>';

    // bands
    layers.forEach(function (L) {
      svg += '<rect class="dg-band-bg" x="96" y="' + (L.y - 14) + '" width="930" height="' + (L.h + 28) + '" rx="2"/>';
      svg += '<text class="dg-label-num" x="14" y="' + (L.y + 8) + '">' + L.num + "</text>";
      svg += '<text class="dg-label" x="14" y="' + (L.y + 21) + '">' + L.label + "</text>";
      svg += '<text class="dg-label" x="14" y="' + (L.y + 32) + '" style="font-size:6.5px">' + L.en + "</text>";
      svg += '<text class="dg-label" x="1000" y="' + (L.y + 14) + '" text-anchor="end" style="font-size:6.5px;opacity:.7">' + L.n + " UNITS</text>";
    });

    // client nodes
    let cl = layoutRow(m.clients.length, { w: 206, gap: 26, maxW: 214 });
    m.clients.forEach(function (c, i) {
      const x = cl.start + i * (cl.w + cl.gap);
      svg += nodeBox(x, layers[0].y, cl.w, layers[0].h, {
        id: c.id, kind: "CLIENT · 接入", title: c.name, sub: c.tech, stat: c.files + " 个文件 · HTTPS", dotCls: "", noAction: true
      });
    });

    // gateway node
    const gwW = 226, gwX = 520 - gwW / 2, gwY = layers[1].y, gwH = layers[1].h;
    svg += nodeBox(gwX, gwY, gwW, gwH, {
      id: m.gateway.id, kind: "GATEWAY · 入口", title: m.gateway.name, sub: m.gateway.tech, stat: m.gateway.files + " 个文件 · JWT / ROUTE / CORS"
    });

    // service nodes
    let sv = layoutRow(m.services.length, { w: 134, gap: 22, maxW: 136 });
    m.services.forEach(function (s, i) {
      const x = sv.start + i * (sv.w + sv.gap);
      const dotCls = s.coverage < 62 ? "warn" : "";
      svg += nodeBox(x, layers[2].y, sv.w, layers[2].h, {
        id: s.id, kind: (s.role || "SERVICE") + " · 服务", title: s.name, sub: s.tech, stat: s.files + " 文件 · " + s.apis + " 接口", dotCls: dotCls
      });
    });

    // data nodes
    let dt = layoutRow(m.data.length, { w: 208, gap: 78, maxW: 220 });
    m.data.forEach(function (d, i) {
      const x = dt.start + i * (dt.w + dt.gap);
      svg += nodeBox(x, layers[3].y, dt.w, layers[3].h, {
        id: d.id, kind: "DATA · 存储", title: d.name, sub: d.tech, stat: "", dot: true, noAction: true
      });
    });

    // edges clients -> gateway
    m.clients.forEach(function (c, i) {
      const x = cl.start + i * (cl.w + cl.gap) + cl.w / 2;
      const tx = gwX + 40 + (i / Math.max(1, m.clients.length - 1)) * (gwW - 80);
      svg += '<path class="dg-edge" data-from="' + c.id + '" data-to="' + m.gateway.id + '" d="M' + x + " " + (layers[0].y + layers[0].h) + " C" + x + " " + (layers[0].y + layers[0].h + 34) + " " + tx + " " + (gwY - 30) + " " + tx + " " + gwY + '" marker-end="url(#arw)"/>';
    });

    // gateway -> services
    const svcCenters = m.services.map(function (s, i) { return sv.start + i * (sv.w + sv.gap) + sv.w / 2; });
    svcCenters.forEach(function (x, i) {
      const sx = gwX + 22 + (i / Math.max(1, m.services.length - 1)) * (gwW - 44);
      svg += '<path class="dg-edge" data-from="' + m.gateway.id + '" data-to="' + m.services[i].id + '" d="M' + sx + " " + (gwY + gwH) + " C" + sx + " " + (gwY + gwH + 38) + " " + x + " " + (layers[2].y - 34) + " " + x + " " + layers[2].y + '" marker-end="url(#arw)"/>';
    });

    // service -> bus
    svcCenters.forEach(function (x, i) {
      svg += '<path class="dg-edge" data-from="' + m.services[i].id + '" data-to="bus" d="M' + x + " " + (layers[2].y + layers[2].h) + " L" + x + " 436" + '" />';
    });
    // bus
    svg += '<line class="dg-bus" x1="100" y1="436" x2="1020" y2="436"/>';
    svg += '<text class="dg-bus-label" x="106" y="429">JDBC · CONNECTION POOL · MESSAGE</text>';
    // bus -> data
    m.data.forEach(function (d, i) {
      const x = dt.start + i * (dt.w + dt.gap) + dt.w / 2;
      svg += '<path class="dg-edge" data-from="bus" data-to="' + d.id + '" d="M' + x + " 436 L" + x + " " + layers[3].y + '" marker-end="url(#arw)"/>';
    });

    // layer separators
    [150, 272, 408].forEach(function (y) {
      svg += '<line class="dg-band" x1="96" y1="' + y + '" x2="1026" y2="' + y + '"/>';
    });

    svg += "</svg>";
    return svg;
  }

  function drillSVG(svc) {
    const layerDefs = [
      { key: "web", label: "接入层", en: "WEB / ROUTES", num: "01" },
      { key: "app", label: "应用层", en: "APPLICATION", num: "02" },
      { key: "domain", label: "领域层", en: "DOMAIN", num: "03" },
      { key: "infra", label: "基础设施", en: "INFRASTRUCTURE", num: "04" }
    ];
    const H = 560;
    let svg = '<svg viewBox="0 0 1040 ' + H + '" xmlns="http://www.w3.org/2000/svg" aria-label="模块下钻图">';
    svg += '<defs><marker id="arw2" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" fill="var(--line-3)"/></marker></defs>';
    layerDefs.forEach(function (L, li) {
      const y = 54 + li * 124;
      const items = svc.internal[L.key] || [];
      svg += '<rect class="dg-band-bg" x="96" y="' + (y - 10) + '" width="930" height="100" rx="2"/>';
      svg += '<text class="dg-label-num" x="14" y="' + (y + 26) + '">' + L.num + "</text>";
      svg += '<text class="dg-label" x="14" y="' + (y + 39) + '">' + L.label + "</text>";
      svg += '<text class="dg-label" x="14" y="' + (y + 50) + '" style="font-size:6.5px">' + L.en + "</text>";
      const count = items.length;
      const w = Math.min(184, (860 - 16 * (count - 1)) / Math.max(1, count));
      const total = w * count + 16 * (count - 1);
      const start = 110 + (860 - total) / 2;
      items.forEach(function (it, i) {
        const x = start + i * (w + 16);
        const cls = li === 0 ? "web" : li === 1 ? "app" : li === 2 ? "domain" : "infra";
        svg += '<g class="dg-node drill-tile" data-action="toast-tile" data-id="' + AV.esc(it.n) + '">' +
          '<rect class="box" x="' + x + '" y="' + y + '" width="' + w + '" height="64" rx="2"/>' +
          '<text class="n-kind" x="' + (x + 11) + '" y="' + (y + 16) + '">' + AV.esc(it.t) + "</text>" +
          '<text class="n-title" x="' + (x + 11) + '" y="' + (y + 34) + '">' + AV.esc(it.n) + "</text>" +
          '<text class="n-sub" x="' + (x + 11) + '" y="' + (y + 50) + '">' + cls + " · module</text>" +
          "</g>";
      });
      if (li < layerDefs.length - 1) {
        svg += '<path class="dg-edge" style="opacity:.55" d="M520 ' + (y + 64) + " L520 " + (y + 124) + '" marker-end="url(#arw2)"/>';
      }
    });
    svg += "</svg>";
    return svg;
  }

  function healthPanel(ws) {
    const h = ws.health;
    const snap = AV.currentSnapshot(ws);
    const score = snap && snap.health != null ? snap.health : h.score;
    const history = snap && ws.snapshots && snap.id !== ws.snapshots[0].id;
    const C = 2 * Math.PI * 52;
    const dash = (score / 100) * C;
    const dims = h.dims.map(function (d) {
      return `<div class="dim-row"><span class="dim-name">${AV.esc(d.name)}</span><div class="dim-bar"><i class="${AV.healthClass(d.score)}" style="width:${d.score}%"></i></div><span class="dim-val">${d.score}</span><div class="dim-note">${AV.esc(d.note)}</div></div>`;
    }).join("");
    return `<section class="panel"><div class="panel-head"><div class="panel-title">${AV.icon("activity")}健康度<span class="sub">/ HEALTH</span></div><span class="tag">${score} / 100</span></div>
      <div class="panel-body">
        <div class="health-top"><div class="ring-wrap"><svg viewBox="0 0 120 120"><circle class="ring-track" cx="60" cy="60" r="52"/><circle class="ring-arc" cx="60" cy="60" r="52" stroke-dasharray="${dash} ${C}"/></svg><div class="ring-center"><div class="ring-score">${score}</div><div class="ring-label">${history ? "ARCHIVED" : "OVERALL"}</div></div></div>
          <div><div class="health-verdict">${AV.esc(h.verdict).replace(/(\d+ 处渗漏)/, "<b>$1</b>")}</div><div class="health-note">${history ? "快照 " + AV.esc(snap.id) + " 的归档健康分；详细内容仍显示当前工作区。" : "综合结构、依赖、可观测性与文档覆盖。"}</div></div></div>
        <div class="dims">${dims}</div>
      </div></section>`;
  }

  function dddPanel(ws) {
    const d = ws.ddd;
    return '<section class="panel"><div class="panel-head"><div class="panel-title">' + AV.icon("cube") + 'DDD 判定<span class="sub">/ DOMAIN</span></div></div>' +
      '<div class="panel-body">' +
        '<div class="ddd-head"><div class="ddd-level">' + AV.esc(d.level) + '</div>' + (d.score != null ? '<span class="ddd-score">' + d.score + " / 100</span>" : '<span class="ddd-score">N/A</span>') + "</div>" +
        '<div class="ddd-stats"><div class="ddd-stat"><b>' + d.contexts + "</b><span>限界上下文</span></div><div class=\"ddd-stat\"><b>" + d.aggregates + "</b><span>聚合</span></div><div class=\"ddd-stat\"><b>" + d.events + "</b><span>领域事件</span></div></div>" +
        '<div class="ddd-issues">' + d.issues.map(function (it) {
          return '<div class="ddd-issue"><b>' + AV.esc(it.title) + "</b><span>" + AV.esc(it.detail) + "</span></div>";
        }).join("") + "</div>" +
      "</div></section>";
  }

  function pluginStrip(s, ws) {
    const wfOn = AV.wfEnabled(s.id);
    const states = ws.capabilities.map(function (c) {
      const on = c.state === "on" || (c.plugin === "comet" && wfOn);
      return { c: c, on: on, p: AV.plugin(c.plugin) };
    });
    const onCount = states.filter((x) => x.on).length;
    const missing = states.filter((x) => !x.on);
    return '<div class="plugin-strip"><div class="pstrip-title">' + AV.icon("plug") + '插件 <b>' + onCount + " / " + states.length + '</b></div><div class="pstrip-body">' +
      (missing.length
        ? '<span class="pstrip-label">缺口</span><div class="chips">' + missing.map((x) => '<span class="chip amber">' + AV.esc(x.p ? x.p.name : x.c.plugin) + "</span>").join("") + "</div>"
        : '<span class="pstrip-label" style="color:var(--sage)">所有能力已启用</span>') +
      '<span class="pstrip-note">插件可按项目启用、独立升级</span>' +
      '<button class="link" data-action="go" data-route="market">管理插件' + AV.icon("arrowRight") + "</button></div></div>";
  }

  function guardsPanel(ws) {
    return '<section class="panel"><div class="panel-head"><div class="panel-title">' + AV.icon("shield") + '架构守护<span class="sub">/ ARCH GUARD</span></div><span class="tag">' + ws.guards.filter((g) => g.status === "pass").length + " / " + ws.guards.length + " 通过</span></div>" +
      '<div class="panel-body" style="padding-top:4px;padding-bottom:4px"><div class="guard-list">' + ws.guards.map(function (g) {
        return '<div class="guard-row"><span class="guard-ico ' + g.status + '">' + AV.icon(g.status === "pass" ? "check" : "alert") + "</span>" +
          '<div class="guard-main"><b>' + AV.esc(g.title) + "</b><span>" + AV.esc(g.detail) + "</span></div>" +
          '<span class="guard-ev">' + AV.esc(g.evidence) + "</span></div>";
      }).join("") + "</div></div></section>";
  }

  function driftPanel(ws) {
    return '<section class="panel"><div class="panel-head"><div class="panel-title">' + AV.icon("git") + '架构漂移<span class="sub">/ VS ' + AV.esc(ws.drift.from) + '</span></div><span class="tag">' + AV.esc(ws.drift.at) + "</span></div>" +
      '<div class="panel-body" style="padding-top:4px;padding-bottom:4px"><div class="drift-list">' + ws.drift.items.map(function (it) {
        const mark = it.kind === "remove" ? "−" : "+";
        return '<div class="drift-item"><span class="drift-mark ' + (it.kind === "remove" ? "rm" : "") + '">' + mark + '</span><div class="drift-text"><b>' + AV.esc(it.text) + "</b><span>" + AV.esc(it.detail) + "</span></div></div>";
      }).join("") + "</div>" +
      '<div class="panel-foot" style="margin-top:4px"><span>与上一份快照对比 · 已提交</span><span class="link" data-action="toast-drift">查看完整 diff' + AV.icon("arrowRight") + "</span></div></div></section>";
  }

  /* =====================================================================
     Modules
     ===================================================================== */
  function tabModules(s, ws) {
    const glyph = { backend: "server", frontend: "code", mini: "box" };
    const cards = ws.profile.units.map(function (u) {
      return '<article class="unit-card reveal"><div class="u-head"><span class="u-kind">' + AV.esc(u.id.toUpperCase()) + ' UNIT</span><span class="u-glyph">' + AV.icon(glyph[u.id] || "box") + "</span></div>" +
        '<div class="u-count">' + u.count + '<small>个工程</small></div><div class="u-tech">' + AV.esc(u.tech) + "</div>" +
        '<div class="u-metrics">' + u.metrics.map((m) => "<span>" + AV.esc(m[0]) + " <b>" + AV.esc(m[1]) + "</b></span>").join("") + "</div>" +
        '<div class="u-board">看板：' + AV.esc(u.board) + "</div></article>";
    }).join("");

    const rows = ws.modules.rows.map(function (r) {
      return '<div class="ledger-row"><div><div class="mod-name">' + AV.esc(r.name) + '</div><div class="mod-desc">' + AV.esc(r.desc) + "</div></div>" +
        '<div class="num" style="text-align:left">' + AV.esc(r.unit) + "</div>" +
        '<div class="num" style="text-align:left">' + AV.esc(r.type) + "</div>" +
        '<div class="num">' + r.files + "</div>" +
        '<div class="num">' + AV.fmt(r.loc) + "</div>" +
        '<div class="num">' + r.deps + "</div>" +
        '<div class="num">' + r.coverage + "%</div>" +
        '<div><span class="risk-tag ' + (r.risk === "高" ? "high" : r.risk === "中" ? "mid" : "") + '">' + r.risk + "</span></div></div>";
    }).join("");

    return '<div class="tab-intro"><div><h2>一个组合，三种板子</h2><p>模型把仓库拆成可分析的单元，再按语言和框架切换看板：后端看分层与事务，前端看页面与状态，小程序看分包与包体。</p></div>' +
      '<div class="aside"><span class="chip">31 个后端模块</span><span class="chip">4 个前端应用</span></div></div>' +
      '<div class="unit-grid">' + cards + "</div>" +
      '<section class="panel"><div class="panel-head"><div class="panel-title">' + AV.icon("layers") + '模块账本<span class="sub">/ MODULE LEDGER</span></div><span class="tag">' + ws.modules.rows.length + " ROWS · 按文件规模排序</span></div>" +
      '<div class="ledger-head"><span>模块</span><span>单元</span><span>类型</span><span>文件</span><span>规模</span><span>依赖</span><span>覆盖</span><span>风险</span></div>' +
      rows + "</section>" +
      '<p style="margin-top:12px;font-size:9.5px;color:var(--faint)">规模来自静态分析；覆盖率是测试文件与源码文件的估算比例，接入「测试覆盖」插件后会更精确。</p>';
  }

  /* =====================================================================
     API
     ===================================================================== */
  function tabApi(s, ws) {
    const methods = ["ALL", "GET", "POST", "PUT", "DELETE"];
    return '<div class="tab-intro"><div><h2>接口清单，契约先于实现</h2><p>从控制器与 OpenAPI 中提取端点，标出鉴权、变更状态与 P95；未登记的端点会单独提示。</p></div><div class="aside"><span class="chip">' + ws.endpoints.length + ' 个端点</span><span class="chip">3 个未登记</span></div></div>' +
      '<section class="panel"><div class="panel-head"><div class="panel-title">' + AV.icon("link") + '端点清单<span class="sub">/ ENDPOINTS</span></div><div class="panel-tools"><button class="btn xs" data-action="toast-export">' + AV.icon("download") + '导出 OpenAPI</button></div></div>' +
      '<div class="api-bar"><div class="input-wrap">' + AV.icon("search") + '<input id="api-search" placeholder="搜索路径、服务或鉴权…" value="' + AV.esc(AV.state.filters.apiQuery) + '" /></div>' +
        '<div class="method-tabs">' + methods.map(function (m) {
          return '<button class="' + (AV.state.filters.apiMethod === m ? "on" : "") + '" data-action="filter-api" data-method="' + m + '">' + m + "</button>";
        }).join("") + "</div>" +
        '<span class="api-count" id="api-count">' + ws.endpoints.length + " / " + ws.endpoints.length + "</span></div>" +
      '<div class="api-head"><span>方法</span><span>路径</span><span>服务</span><span>鉴权</span><span>状态</span><span>P95</span><span>契约</span></div>' +
      '<div id="api-rows">' + ws.endpoints.map(function (e) {
        return '<div class="api-row" data-api-row data-method="' + e.m + '" data-path="' + AV.esc((e.path + " " + e.svc + " " + e.auth).toLowerCase()) + '">' +
          '<span class="method ' + e.m + '">' + e.m + "</span>" +
          '<span class="path">' + AV.esc(e.path) + "</span>" +
          '<span class="svc">' + AV.esc(e.svc) + "</span>" +
          '<span class="auth-tag">' + AV.esc(e.auth) + "</span>" +
          '<span class="state ' + AV.esc(e.state) + '">' + AV.esc(e.state) + "</span>" +
          '<span class="p95">' + AV.esc(e.p95) + "</span>" +
          '<span class="contract">' + AV.esc(e.contract) + "</span></div>";
      }).join("") + '</div><div id="api-empty" class="empty" style="display:none;padding:30px 20px"><div class="glyph">' + AV.icon("search") + '</div><h3>没有匹配的端点</h3><p>换个关键词，或切回 ALL。</p></div></section>' +
      '<p style="margin-top:12px;font-size:9.5px;color:var(--faint)">「未登记」表示代码中存在但接口契约文档未覆盖；「变更」表示本次快照相对上一份修改了字段或鉴权。</p>';
  }

  AV.filterApiRows = function () {
    const input = document.getElementById("api-search");
    if (!input) return;
    const q = input.value.trim().toLowerCase();
    AV.state.filters.apiQuery = input.value;
    const method = AV.state.filters.apiMethod;
    const rows = document.querySelectorAll("[data-api-row]");
    let shown = 0;
    rows.forEach(function (r) {
      const okQ = !q || (r.dataset.path || "").indexOf(q) > -1;
      const okM = method === "ALL" || r.dataset.method === method;
      const show = okQ && okM;
      r.style.display = show ? "" : "none";
      if (show) shown++;
    });
    const count = document.getElementById("api-count");
    if (count) count.textContent = shown + " / " + rows.length;
    const empty = document.getElementById("api-empty");
    if (empty) empty.style.display = shown ? "none" : "";
  };

  /* =====================================================================
     Conventions
     ===================================================================== */
  function tabConventions(s, ws) {
    const langId = AV.state.filters.convLang || ws.conventions.default;
    const lang = ws.conventions.languages.find((l) => l.id === langId) || ws.conventions.languages[0];
    const set = ws.conventions.sets[lang.id];
    const icon = (st) => st === "pass" ? "check" : st === "warn" ? "alert" : "close";

    return '<div class="tab-intro"><div><h2>规范不是一套，是按语言来的</h2><p>Java 看分层、事务边界与实体出参；React 看组件共置、状态边界与 Hooks。模型只标出「有证据」的问题，而不是泛泛而谈。</p></div>' +
      '<div class="aside"><span class="chip">语言包 · ' + ws.conventions.languages.map((l) => l.label).join(" / ") + "</span></div></div>" +
      '<section class="panel"><div class="panel-head"><div class="panel-title">' + AV.icon("code") + '规范审计<span class="sub">/ CONVENTIONS</span></div>' +
        '<div class="lang-tabs">' + ws.conventions.languages.map(function (l) {
          return '<button class="' + (l.id === lang.id ? "on" : "") + '" data-action="select-lang" data-lang="' + l.id + '"><b>' + AV.esc(l.label) + "</b><span>" + AV.esc(l.sub) + " · " + l.score + " 分</span></button>";
        }).join("") + "</div></div>" +
      '<div class="panel-body"><div class="conv-top"><div class="conv-score"><div class="conv-big">' + set.score + '<small>/100</small></div><div class="conv-big-text"><b>' + AV.esc(lang.label) + " 规范得分</b><span>" + AV.esc(set.note) + "</span></div></div>" +
        '<div class="chips"><span class="chip sage">' + set.pass + " 通过</span><span class=\"chip amber\">" + set.warn + " 提醒</span><span class=\"chip danger\">" + set.fail + " 失败</span><span class=\"chip\">" + lang.rules + " 条规则 · 已覆盖主要约定</span></div></div></div>" +
      '<div class="rule-list">' + set.rules.map(function (r) {
        return '<details class="rule"><summary>' +
          '<span class="r-ico ' + r.status + '">' + AV.icon(icon(r.status)) + "</span>" +
          '<span class="r-title">' + AV.esc(r.title) + "</span>" +
          '<span class="r-cat">' + AV.esc(r.category) + "</span>" +
          '<span class="r-ev">' + AV.esc(r.evidence) + "</span>" +
          '<span class="r-chev">' + AV.icon("chevronRight") + "</span></summary>" +
          '<div class="r-body"><div><div class="k">判定</div><p>' + AV.esc(r.detail) + '</p><div class="k" style="margin-top:10px">证据</div><code>' + AV.esc(r.evidence) + "</code></div>" +
          '<div class="r-advice"><div class="k">建议</div><p>' + AV.esc(r.advice) + "</p></div></div></details>";
      }).join("") + "</div></section>" +
      '<p style="margin-top:12px;font-size:9.5px;color:var(--faint)">规范由语言包提供，未安装的语言包不会出现在这里。想加 Go / Python？去能力市场。</p>';
  }

  /* =====================================================================
     Wiki
     ===================================================================== */
  const WIKI_REFS = {
    "order-lifecycle": [
      "mall-order-service/src/main/java/.../OrderAppService.java:41",
      "mall-order-service/src/main/java/.../OrderStateMachine.java:18",
      "mall-finance-service/.../PaymentCallbackController.java:77",
      "mall-logistics-service/.../InventoryAppService.java:52"
    ],
    "payment-idempotency": [
      "mall-finance-service/.../PaymentAppService.java:64",
      "mall-finance-service/.../ReconcileService.java:29",
      "docs/01-接口契约.md · 支付与财务"
    ],
    "inventory-lock": [
      "mall-logistics-service/.../InventoryAppService.java:44",
      "mall-order-service/.../OrderAppService.java:88",
      "docs/comet/specs/logistics-warehouse/spec.md"
    ],
    "gateway-auth": [
      "mall-gateway/.../JwtAuthFilter.java:32",
      "mall-common/mall-common-web/.../UserContext.java:12",
      "docs/comet/specs/identity-access/spec.md"
    ],
    "slow-report": ["server/report.js:46", "server/stats.js:18", "README.md"],
    dedupe: ["server/report.js:88", "tests/report.test.js"]
  };

  function tabWiki(s, ws) {
    const articles = ws.wiki.articles;
    const id = AV.state.filters.wikiId || articles[0].id;
    const a = articles.find((x) => x.id === id) || articles[0];
    const list = articles.map(function (x) {
      return '<button class="wiki-item ' + (x.id === a.id ? "on" : "") + '" data-action="select-wiki" data-id="' + x.id + '"><span class="wi-cat">' + AV.esc(x.cat) + "</span><span class=\"wi-title\">" + AV.esc(x.title) + '</span><span class="wi-meta"><span>' + x.read + "</span><span>" + x.refs + " 处引用</span></span></button>";
    }).join("");
    const toc = a.sections.map((sec, i) => '<a data-action="toast-toc" href="javascript:void(0)">' + AV.esc(sec.h) + "</a>").join("");
    const refs = (WIKI_REFS[a.id] || []).map((r) => "<code>" + AV.esc(r) + "</code>").join("");
    const body = a.sections.map(function (sec) {
      let html = "<h3>" + AV.esc(sec.h) + "</h3>";
      if (sec.ps) html += sec.ps.map((p) => "<p>" + AV.esc(p) + "</p>").join("");
      if (sec.ul && sec.ul.length) html += "<ul>" + sec.ul.map((li) => "<li>" + AV.esc(li) + "</li>").join("") + "</ul>";
      if (sec.code) html += "<pre>" + sec.code.lines.map((ln) => AV.esc(ln)).join("\n") + "</pre>";
      if (sec.callout) html += '<div class="callout">' + AV.esc(sec.callout) + "</div>";
      return html;
    }).join("");

    return '<div class="tab-intro"><div><h2>业务 Wiki，从代码里长出来</h2><p>不是让模型编故事：每一条结论都能回到代码、契约或 SDD 产物。重新分析时增量更新，旧条目保留引用。</p></div>' +
      '<div class="aside"><button class="btn sm" data-action="toast-wiki-regen">' + AV.icon("refresh") + "重新生成</button></div></div>" +
      '<div class="wiki-grid">' +
        '<aside class="wiki-list"><div class="wl-head"><div class="t">条目 · ' + articles.length + '</div><div style="margin-top:8px"><div class="input-wrap" style="min-width:0;height:26px"><span style="font-size:10px">' + AV.icon("search") + '</span><input placeholder="筛选条目" id="wiki-filter" /></div></div></div>' + list + "</aside>" +
        '<article class="wiki-article"><div class="article-kicker">' + AV.esc(a.cat) + ' <span style="color:var(--faint)">/ MODEL GENERATED</span></div>' +
          '<h1 class="article-title">' + AV.esc(a.title) + "</h1>" +
          '<div class="article-meta"><span>阅读 <b>' + a.read + "</b></span><span>引用 <b>" + a.refs + " 处</b></span><span>更新 <b>" + AV.esc(a.updated) + "</b></span><span>由 <b>deepseek-flash</b> 生成</span></div>" +
          '<div class="article-body">' + body + "</div>" +
          '<div class="article-foot"><span>可追溯 · 引用 4 处代码与 1 份规范</span><span class="link" data-action="toast-wiki-export">导出 Markdown' + AV.icon("arrowUpRight") + "</span></div></article>" +
        '<aside class="wiki-aside"><div class="wa-label">On this page</div><div class="toc">' + toc + '</div><div class="wa-label">引用来源</div><div class="ref-list">' + refs + '</div><div class="wa-label" style="margin-top:22px">维护</div><p style="font-size:9.5px;color:var(--faint);line-height:1.6">条目随快照更新；被代码删除的引用会标记为「失效」，不会静默消失。</p></aside>' +
      "</div>";
  }

  /* =====================================================================
     Workflow
     ===================================================================== */
  function tabWorkflow(s, ws) {
    const wf = ws.workflow;
    const on = AV.wfEnabled(s.id);
    if (!on) return workflowMissing(s, wf);
    const reqs = AV.reqsFor(s.id);
    const isFreshInstall = !wf.installed;

    const banner = '<div class="wf-banner"><div class="wf-mark">' + AV.icon("comet") + '</div><div class="wf-main"><b>' + AV.esc(wf.name) + ' <span class="chip sage">已接入</span>' + (isFreshInstall ? ' <span class="chip amber">等待首次分析</span>' : "") + "</b>" +
      '<p>' + (isFreshInstall
        ? "已在本项目启用工作流。重新分析后，会从 docs/comet 读取 Brief / Spec / Plan / Tasks 并映射到需求看板。"
        : "在 <code>" + AV.esc(wf.location) + "</code> 检测到 SDD 产物；需求阶段已经回写到平台，开发者在 DSH 里推进，管理者在平台上看到同一份进度。") + "</p></div>" +
      '<div class="wf-stats"><div class="wf-stat"><b>' + wf.stats.specs + "</b><span>SPECS</span></div><div class=\"wf-stat\"><b>" + wf.stats.verified + "</b><span>已验收</span></div><div class=\"wf-stat\"><b>" + wf.stats.active + "</b><span>实施中</span></div><div class=\"wf-stat\"><b>" + wf.stats.draft + "</b><span>草稿</span></div></div></div>";

    const specs = wf.specs.length
      ? '<div class="spec-grid">' + wf.specs.map(function (sp) {
          const cls = sp.stage === "已验收" ? "done" : sp.stage === "实施中" ? "active" : "draft";
          return '<article class="spec-card"><div class="spec-top"><span class="spec-name">' + AV.esc(sp.name) + '</span><span class="spec-stage ' + cls + '">' + AV.esc(sp.stage) + "</span></div>" +
            '<div class="spec-title">' + AV.esc(sp.title) + '</div><div class="spec-meta">' + AV.avatar(sp.owner, "sm") + "<span>" + AV.esc(AV.person(sp.owner).name) + "</span><span>·</span><span>" + AV.esc(sp.updated) + "</span>" + (sp.req ? '<span class="chip" style="height:16px;font-size:7.5px">' + sp.req + "</span>" : "") + "</div>" +
            '<div class="spec-progress"><i class="' + (sp.stage === "实施中" ? "active" : sp.stage === "草稿" ? "draft" : "") + '" style="width:' + sp.progress + '%"></i></div></article>';
        }).join("") + "</div>"
      : `<div class="empty" style="padding:34px 20px"><div class="glyph">${AV.icon("comet")}</div><h3>工作流已启用，等待首次分析</h3><p>docs/comet 已就绪。重新分析一次，这里会出现 Spec 与需求映射。</p><button class="btn sm primary" data-action="reanalyze" style="margin-top:12px">立即重新分析</button></div>`;

    const reqRows = reqs.map(function (r) {
      const spec = wf.specs.find((x) => x.req === r.id);
      return '<div class="wf-map-row"><span class="req-id">' + r.id + '</span><span class="req-title">' + AV.esc(r.title) + '</span><span class="stage-pill">' + AV.esc(spec ? spec.name : "未映射") + "</span>" + AV.avatar(r.owner, "sm") + '<span class="stage-pill" style="color:var(--teal)">' + r.stage + " " + r.progress + "%</span></div>";
    }).join("");

    return banner +
      '<div class="wf-grid">' +
        '<section class="panel"><div class="panel-head"><div class="panel-title">' + AV.icon("comet") + 'SDD 产物<span class="sub">/ SPECS</span></div><div class="panel-tools"><span class="tag">' + AV.esc(wf.detectedAt) + '</span><button class="btn xs" data-action="toast-wf-rescan">' + AV.icon("refresh") + "重扫</button></div></div>" +
          '<div class="panel-body">' + specs + "</div></section>" +
        '<div style="display:flex;flex-direction:column;gap:18px">' +
          '<section class="panel"><div class="panel-head"><div class="panel-title">' + AV.icon("link") + '需求映射<span class="sub">/ SYNCED</span></div><span class="chip sage">已同步平台</span></div>' +
            '<div class="panel-body"><div class="wf-map">' + reqRows + "</div>" +
            '<div class="pipeline-foot" style="margin-top:14px"><span>' + reqs.length + ' 个在途需求' + (wf.specs.length ? '已映射' : ' · 等待首次映射') + '</span><span class="link" data-action="go" data-route="sync">平台视图' + AV.icon("arrowRight") + "</span></div></div></section>" +
          '<section class="panel"><div class="panel-head"><div class="panel-title">' + AV.icon("file") + '产物位置</div><span class="tag">GIT</span></div>' +
            '<div class="panel-body" style="padding-top:6px;padding-bottom:6px"><div class="artifact-list">' + (wf.artifacts.length ? wf.artifacts.map(function (a) {
              return '<div class="artifact">' + AV.icon("file") + '<span class="path">' + AV.esc(a) + "</span><span class=\"loc\">" + (a.endsWith(".yaml") ? "state" : a.endsWith(".md") ? "spec" : "file") + "</span></div>";
            }).join("") : '<div class="artifact">' + AV.icon("file") + '<span class="path">等待首次分析生成</span></div>') + "</div>" +
            '<p style="font-size:9px;color:var(--faint);margin-top:10px;line-height:1.6">工作流产物与 .arcvista/ 一起随 Git 提交；平台只接收阶段与进度字段。</p></div></section>' +
        "</div>" +
      "</div>";
  }

  function workflowMissing(s, wf) {
    return '<div class="tab-intro"><div><h2>这套系统还没有工作流</h2><p>检测到代码与快照，但没有发现 Comet 或任何 SDD 产物。Comet 插件已经装在这台机器上，还差「在本项目启用」这一步。</p></div><div class="aside"><span class="chip amber">未启用工作流</span><span class="chip">插件已安装</span></div></div>' +
      '<div class="install-hero">' +
        '<section class="install-empty"><div class="tag" style="color:var(--danger)">' + AV.icon("alert") + 'DETECTION RESULT</div>' +
          '<h3 style="font-family:var(--serif);font-size:24px;font-weight:500;margin:9px 0 6px">扫描了 4 个位置，0 命中。</h3>' +
          '<p style="color:var(--muted);font-size:11px;line-height:1.7">工作流是按项目启用的。初始化只会新增 <code style="color:var(--amber)">docs/comet/</code> 与一份状态文件，不会修改源码；下次分析时，Brief、Spec、Plan、Tasks 会映射成看板。</p>' +
          '<div class="scan-evidence"><div class="dim2">$ arcvista scan --workflow</div>' +
            wf.scan.checked.map(function (p) { return '<div><span class="miss">✗</span> ' + AV.esc(p) + ' <span class="dim2">not found</span></div>'; }).join("") +
            '<div><span class="miss">✗</span> docs/specs/ <span class="dim2">not found</span></div>' +
            '<div class="dim2">→ 结论：插件已安装，项目未初始化 · 需求进度不可自动同步</div></div>' +
          '<div style="display:flex;gap:8px;margin-top:18px"><button class="btn" data-action="toast-wf-why">为什么要接</button><button class="btn" data-action="go" data-route="market">浏览其他能力</button></div>' +
        "</section>" +
        '<section class="panel"><div class="panel-head"><div class="panel-title">' + AV.icon("comet") + '启用 · Comet 工作流</div><span class="chip sage">插件已装</span></div><div class="panel-body">' +
          '<p style="font-size:11px;color:var(--muted);line-height:1.65">把需求拆成可验收的 Spec，开发过程自动产出计划与任务；ArcVista 读取这些产物，进度就不需要手工填。</p>' +
          '<div class="install-steps">' +
            '<div class="istep done"><span class="n">' + AV.icon("check") + '</span><div><b>Comet 插件已在本机</b><span>v0.4.2 · DSH profile 已注册。</span></div></div>' +
            '<div class="istep"><span class="n">2</span><div><b>在项目里初始化</b><span>创建规范目录与状态文件。</span><span><code>comet init --profile sdd</code></span></div></div>' +
            '<div class="istep"><span class="n">3</span><div><b>重新分析本系统</b><span>SDD 产物会自动出现在这一页。</span><span><code>arcvista analyze . --workflow</code></span></div></div>' +
          "</div>" +
          '<div class="install-box" style="margin-bottom:12px"><div class="ib-top"><b>写入范围</b><span>docs/comet/</span></div><div class="ib-hint">只新增工作流目录与状态文件；不修改源码，不改变构建。</div></div>' +
          '<button class="btn primary" style="width:100%" data-action="init-workflow">' + AV.icon("comet") + "在本项目启用 Comet</button>" +
          '<p style="font-size:8.5px;color:var(--faint);margin-top:9px;line-height:1.5">原型会模拟初始化；真实操作由 Comet 插件执行。</p>' +
        "</div></section>" +
      "</div>";
  }

  /* =====================================================================
     Capabilities
     ===================================================================== */
  function tabCapabilities(s, ws) {
    const rows = ws.capabilities.map(function (c) {
      const p = AV.plugin(c.plugin);
      if (!p) return "";
      const wfActive = c.plugin === "comet" && AV.wfEnabled(s.id);
      const on = c.state === "on" || wfActive;
      const inactiveComet = c.plugin === "comet" && !on;
      const stateLabel = on ? "已启用" : inactiveComet ? "未启用" : "未安装";
      const action = on
        ? '<button class="btn xs" data-action="open-plugin" data-id="' + p.id + '">配置</button>'
        : inactiveComet
          ? '<button class="btn xs primary" data-action="open-workspace-tab" data-id="' + s.id + '" data-tab="workflow">去启用</button>'
          : '<button class="btn xs primary" data-action="open-plugin" data-id="' + p.id + '">安装</button>';
      return '<div class="cap-row ' + (on ? "on" : "") + '"><div class="cap-glyph">' + AV.icon(p.icon) + "</div>" +
        '<div class="cap-name"><b>' + AV.esc(p.name) + "</b><span>" + AV.esc(p.en) + " · v" + p.version + "</span></div>" +
        '<div class="cap-provides">' + p.provides.join(" · ") + "</div>" +
        '<div><span class="cap-state ' + (on ? "on" : "missing") + '">' + stateLabel + "</span></div>" +
        '<div class="cap-note">' + AV.esc(wfActive ? "已启用 · 等待首次分析" : c.note) + "</div>" +
        '<div class="cap-action">' + action + "</div></div>";
    }).join("");

    return '<div class="tab-intro"><div><h2>能力有缺口，就说缺口</h2><p>看板不会假装什么都能分析。缺哪个插件、影响哪一块、装完能多看到什么，都写在这里。</p></div>' +
      '<div class="aside"><span class="chip">' + ws.capabilities.filter((c) => c.state === "on").length + " / " + ws.capabilities.length + ' 已启用</span><span class="chip amber">' + ws.capabilities.filter((c) => c.state === "missing").length + " 个缺口</span></div></div>" +
      '<div class="cap-grid"><section class="panel"><div class="panel-head"><div class="panel-title">' + AV.icon("plug") + '能力矩阵<span class="sub">/ FOR THIS SYSTEM</span></div><button class="btn xs" data-action="go" data-route="market">能力市场' + AV.icon("arrowRight") + "</button></div>" +
        '<div class="cap-head"><span></span><span>插件</span><span>提供</span><span>状态</span><span>对本系统意味着</span><span></span></div>' + rows + "</section>" +
        '<aside class="cap-aside">' +
          '<section class="panel"><div class="panel-head"><div class="panel-title">' + AV.icon("compass") + '为什么是插件</div></div><div class="panel-body"><div class="why-list">' +
            '<div class="why-item"><span class="n">01</span><div><b>不同项目，不同的板子</b><span>Java 的规范看事务与分层，React 看状态与共置；语言包决定看板长什么样。</span></div></div>' +
            '<div class="why-item"><span class="n">02</span><div><b>没装就不假装</b><span>没有代码图谱，就不画方法级调用链；缺口会被明确标出来。</span></div></div>' +
            '<div class="why-item"><span class="n">03</span><div><b>离线也能装</b><span>内网只需要一个 TGZ，不依赖 npm registry。</span></div></div>' +
          "</div></div></section>" +
          '<section class="panel"><div class="panel-head"><div class="panel-title">' + AV.icon("alert") + '最大缺口</div></div><div class="panel-body"><p style="font-size:10.5px;color:var(--muted);line-height:1.65"><b style="color:var(--ink-2);font-weight:500">代码图谱</b> 未安装：当前只能下钻到模块层，回答不了「改这里会影响谁」。装上之后，方法级调用链与影响面会直接叠加在画像上。</p>' +
            '<button class="btn sm" style="margin-top:12px" data-action="open-plugin" data-id="gitnexus">了解代码图谱' + AV.icon("arrowRight") + "</button></div></section>" +
        "</aside></div>";
  }

  /* =====================================================================
     Node drawer
     ===================================================================== */
  const LAYER_LABEL = { web: "接入层", app: "应用层", domain: "领域层", infra: "基础设施层" };

  AV.openNodeDrawer = function (id) {
    const ws = AV.currentWorkspace();
    if (!ws) return;
    const svc = ws.services[id];
    if (!svc) {
      AV.toast("还没有节点详情", "这个节点由远程元数据提供，本机没有源码快照。", "warn");
      return;
    }
    const owner = AV.person(svc.owner);
    const layers = Object.keys(svc.internal).map(function (k) {
      return '<div class="layer-block"><div class="lb-head"><span>' + LAYER_LABEL[k] + " / " + k + "</span><span>" + svc.internal[k].length + " modules</span></div>" +
        '<div class="lb-items">' + svc.internal[k].map((it) => '<span class="chip">' + AV.esc(it.n) + ' <span style="color:var(--faint)">' + AV.esc(it.t) + "</span></span>").join("") + "</div></div>";
    }).join("");

    AV.openDrawer(
      '<div class="drawer-head"><div class="dh-kicker">' + AV.icon("layers") + " SERVICE · " + AV.esc(svc.role) + '</div><h3>' + AV.esc(svc.label) + '</h3><div class="dh-sub">' + AV.esc(svc.name) + " · " + AV.esc(svc.desc) + '</div><button class="icon-btn drawer-close" data-action="close-overlay">' + AV.icon("close") + "</button></div>" +
      '<div class="drawer-body">' +
        '<div class="drawer-section"><div class="ds-label">规模</div><div class="kv-grid"><div class="kv-cell"><b>' + svc.files + "</b><span>文件</span></div><div class=\"kv-cell\"><b>" + AV.fmt(svc.loc) + "</b><span>行数</span></div><div class=\"kv-cell\"><b>" + svc.apis + "</b><span>接口</span></div></div></div>" +
        '<div class="drawer-section"><div class="ds-label">负责人</div><div class="row gap8">' + AV.avatar(svc.owner) + '<span style="font-size:11px;color:var(--ink-2)">' + AV.esc(owner.name) + '</span><span class="faint" style="font-size:9px">· 覆盖率 ' + svc.coverage + "%</span></div></div>" +
        (svc.deps.length ? '<div class="drawer-section"><div class="ds-label">上游依赖 · ' + svc.deps.length + '</div><div class="chips">' + svc.deps.map(function (d) {
          const ds = ws.services[d];
          return '<span class="chip">' + AV.esc(ds ? ds.label : d) + "</span>";
        }).join("") + "</div></div>" : "") +
        '<div class="drawer-section"><div class="ds-label">四层结构</div>' + layers + "</div>" +
        '<div class="drawer-section"><div class="ds-label">发现</div>' + svc.findings.map((f) => '<div class="finding"><span class="fm">▲</span><span>' + AV.esc(f) + "</span></div>").join("") + "</div>" +
      "</div>" +
      '<div class="drawer-foot"><button class="btn" data-action="close-overlay">关闭</button><button class="btn primary" data-action="drill-node" data-id="' + id + '">' + AV.icon("layers") + "下钻到模块</button></div>"
    );
  };

  /* =====================================================================
     Analysis simulation
     ===================================================================== */
  AV.runAnalysis = function () {
    const ws = AV.currentWorkspace();
    if (!ws) return;
    const steps = [
      ["扫描文件系统", "12,480 个文件 · 已忽略 node_modules / dist"],
      ["识别分析单元", "7 个后端服务 · 4 个前端 · 1 个小程序"],
      ["聚类模块", "31 个模块 · 4 层依赖"],
      ["提取接口与契约", "84 个端点 · 3 个未登记"],
      ["匹配语言规范", "Java 21 条 · React 17 条"],
      ["生成业务 Wiki", "4 个条目 · 23 处引用"],
      ["写入快照并提交", "chore(arcvista): snapshot #19"]
    ];
    AV.openDrawer(
      '<div class="drawer-head"><div class="dh-kicker">' + AV.icon("sparkle") + " ANALYSIS RUN</div><h3>重新分析</h3><div class=\"dh-sub\">deepseek-flash · 只读 · 预计 45 秒</div><button class=\"icon-btn drawer-close\" data-action=\"close-overlay\">" + AV.icon("close") + "</button></div>" +
      '<div class="drawer-body"><div class="drawer-section"><div class="ds-label">进度</div><div class="progress-rail"><i id="analysis-bar"></i></div><div class="progress-meta" style="margin-top:7px"><span id="analysis-status">准备中</span><span id="analysis-pct">0%</span></div></div>' +
        '<div class="drawer-section"><div class="ds-label">运行日志</div><div class="scan-box" id="analysis-console" style="height:280px"></div></div></div>' +
      '<div class="drawer-foot"><button class="btn" data-action="close-overlay">取消</button><button class="btn primary" disabled id="analysis-done">运行中…</button></div>'
    );
    const consoleEl = document.getElementById("analysis-console");
    const bar = document.getElementById("analysis-bar");
    const pct = document.getElementById("analysis-pct");
    const status = document.getElementById("analysis-status");
    let i = 0;
    const timer = setInterval(function () {
      if (!document.getElementById("analysis-console")) { clearInterval(timer); return; }
      if (i >= steps.length) {
        clearInterval(timer);
        const done = document.getElementById("analysis-done");
        if (done) { done.textContent = "查看新快照"; done.disabled = false; done.setAttribute("data-action", "close-overlay"); }
        if (status) status.textContent = "完成";
        if (pct) pct.textContent = "100%";
        if (bar) bar.style.width = "100%";
        AV.state.snap = { id: "#19", commit: "9a1f3c2", at: "刚刚", file: "2026-11-25T07-20.json", files: 15, model: "deepseek-flash", duration: "44s", health: 83, endpoints: 87, modules: 31, risks: 1, coverage: 87 };
        AV.state.snapshotId = null;
        AV.render();
        AV.toast("快照 #19 已生成", "15 个产物已写入 .arcvista/ 并随 Git 提交。", "ok");
        return;
      }
      const s = steps[i];
      if (consoleEl) {
        const line = document.createElement("div");
        line.className = "ln";
        line.innerHTML = '<span class="t">' + String(14 + i).padStart(2, "0") + ':' + String(32 + i * 3).padStart(2, "0") + '</span><span class="ok">✓</span><span class="hl">' + s[0] + '</span><span class="dim2">' + s[1] + "</span>";
        consoleEl.appendChild(line);
        consoleEl.scrollTop = consoleEl.scrollHeight;
      }
      if (status) status.textContent = s[0];
      i++;
      const p = Math.round((i / steps.length) * 100);
      if (bar) bar.style.width = p + "%";
      if (pct) pct.textContent = p + "%";
    }, 620);
  };

  /* =====================================================================
     Versions
     ===================================================================== */
  AV.setSnapshot = function (id) {
    const ws = AV.currentWorkspace();
    if (!ws) return;
    const list = AV.snapshotList(ws);
    const target = list.find((x) => x.id === id);
    if (!target) return;
    AV.state.snapshotId = target.id === list[0].id ? null : target.id;
    AV.state.compare = null;
    AV.render();
    AV.toast(target.id === list[0].id ? "已回到最新快照 " + target.id : "已切换到 " + target.id, target.id === list[0].id ? "当前显示最新架构。" : "历史快照为只读，可对比或回到最新。", "ok");
  };

  AV.openVersionCompare = function () {
    const ws = AV.currentWorkspace();
    const s = AV.sys(AV.state.systemId);
    if (!ws || !s) return;
    const list = AV.snapshotList(ws);
    if (list.length < 2) {
      AV.toast("还没有可对比的版本", "再分析一次，产生第二个快照后才能对比。", "warn");
      return;
    }
    let b = list.find((x) => AV.state.compare && x.id === AV.state.compare.b) || AV.currentSnapshot(ws);
    let bIndex = list.indexOf(b);
    let a = list.find((x) => AV.state.compare && x.id === AV.state.compare.a) || list[Math.min(bIndex + 1, list.length - 1)];
    if (!a) a = b;
    AV.state.compare = { a: a.id, b: b.id };

    const option = (v) => '<option value="' + AV.esc(v.id) + '"' + (v.id === a.id ? " selected" : "") + ">" + AV.esc(v.id) + " · " + AV.esc(v.at) + "</option>";
    const optionB = (v) => '<option value="' + AV.esc(v.id) + '"' + (v.id === b.id ? " selected" : "") + ">" + AV.esc(v.id) + " · " + AV.esc(v.at) + "</option>";
    const delta = function (k) {
      const d = (b[k] || 0) - (a[k] || 0);
      return { d: d, txt: d > 0 ? "+" + d : String(d) };
    };
    const health = delta("health"), endpoints = delta("endpoints"), modules = delta("modules"), risks = delta("risks"), coverage = delta("coverage");
    const cls = function (v, invert) {
      if (!v) return "";
      const good = invert ? v < 0 : v > 0;
      return good ? "up" : "down";
    };
    const changeList = (b.id === list[0].id && list[0].id === (ws.snapshot && ws.snapshot.id)) ? ws.drift.items : null;

    AV.openModal(
      '<div class="modal compare-modal">' +
        '<div class="compare-head"><div><div class="eyebrow">VERSION DIFF / ' + AV.esc(s.short) + '</div><h2>版本对比</h2><p>选择两个快照，看看架构、契约与风险发生了什么。</p></div><button class="icon-btn" data-action="close-overlay" aria-label="关闭">' + AV.icon("close") + "</button></div>" +
        '<div class="compare-body">' +
          '<div class="compare-selects">' +
            '<label><span>基线</span><select id="compare-a">' + list.map(option).join("") + "</select></label>" +
            '<span class="compare-arrow">→</span>' +
            '<label><span>对比</span><select id="compare-b">' + list.map(optionB).join("") + "</select></label>" +
            '<div class="compare-timeline">' + list.slice().reverse().map(function (v) {
              return '<span class="ct-node ' + (v.id === a.id ? "a" : "") + " " + (v.id === b.id ? "b" : "") + '"><i></i><b>' + AV.esc(v.id) + "</b><span>" + AV.esc(v.at) + "</span></span>";
            }).join("") + "</div>" +
          "</div>" +
          '<div class="compare-kpis">' +
            '<div class="ck"><span>健康度</span><b>' + a.health + " → " + b.health + '</b><em class="' + cls(health.d) + '">' + health.txt + "</em></div>" +
            '<div class="ck"><span>接口</span><b>' + a.endpoints + " → " + b.endpoints + '</b><em class="' + cls(endpoints.d) + '">' + endpoints.txt + "</em></div>" +
            '<div class="ck"><span>模块</span><b>' + a.modules + " → " + b.modules + '</b><em class="' + cls(modules.d) + '">' + modules.txt + "</em></div>" +
            '<div class="ck"><span>风险</span><b>' + a.risks + " → " + b.risks + '</b><em class="' + cls(risks.d, true) + '">' + risks.txt + "</em></div>" +
            '<div class="ck"><span>能力覆盖</span><b>' + a.coverage + "% → " + b.coverage + '%</b><em class="' + cls(coverage.d) + '">' + coverage.txt + "</em></div>" +
          "</div>" +
          '<div class="compare-cols">' +
            '<div class="compare-block"><div class="cb-head"><span>变更摘要</span><span>' + AV.esc(b.id) + " vs " + AV.esc(a.id) + '</span></div>' +
              (changeList
                ? '<div class="drift-list">' + changeList.map(function (it) {
                    const mark = it.kind === "remove" ? "−" : "+";
                    return '<div class="drift-item"><span class="drift-mark ' + (it.kind === "remove" ? "rm" : "") + '">' + mark + '</span><div class="drift-text"><b>' + AV.esc(it.text) + "</b><span>" + AV.esc(it.detail) + "</span></div></div>";
                  }).join("") + "</div>"
                : '<div class="compare-empty">' + AV.icon("file") + "<p>该版本还没有登记变更摘要。<br>可以切换为当前版本，或重新分析生成新的对比。</p></div>") +
            "</div>" +
            '<div class="compare-block"><div class="cb-head"><span>版本说明</span><span>READ ONLY</span></div>' +
              '<div class="compare-note"><b>' + AV.esc(b.id) + "</b><p>" + AV.esc(b.at) + " · commit " + AV.esc(b.commit) + " · " + AV.esc(b.files) + " 个产物</p>" +
              '<div class="compare-stat"><span>分析模型</span><b>' + AV.esc(b.model) + "</b></div>" +
              '<div class="compare-stat"><span>耗时</span><b>' + AV.esc(b.duration) + "</b></div>" +
              '<div class="compare-stat"><span>基线</span><b>' + AV.esc(a.id) + " · " + AV.esc(a.at) + "</b></div>" +
              '<div class="compare-note-callout">' + AV.icon("alert") + "历史快照不会被修改；切换版本只改变看板上下文。" + "</div></div>" +
            "</div>" +
          "</div>" +
        "</div>" +
        `<div class="compare-foot"><span class="hint">Git commit ${AV.esc(b.commit)} · 只读对比</span><div style="display:flex;gap:8px"><button class="btn" data-action="close-overlay">关闭</button><button class="btn primary" data-action="compare-switch">切换为 ${AV.esc(b.id)}</button></div></div>` +
      "</div>"
    );
  };

  /* =====================================================================
     Actions
     ===================================================================== */
  Object.assign(AV.actions, {
    "open-workspace-tab": function (el) {
      AV.state.systemId = el.dataset.id;
      AV.state.tab = el.dataset.tab || "portrait";
      AV.state.drill = null;
      AV.state.snap = null;
      AV.go("workspace", { systemId: el.dataset.id, tab: el.dataset.tab || "portrait" });
    },
    "select-tab": function (el) {
      AV.state.tab = el.dataset.tab;
      AV.state.drill = null;
      AV.go("workspace", { systemId: AV.state.systemId });
      document.querySelector(".ws-content") && document.querySelector(".ws-content").scrollIntoView({ behavior: "smooth", block: "start" });
    },
    "open-node": function (el) {
      AV.openNodeDrawer(el.dataset.id);
    },
    "drill-node": function (el) {
      AV.state.drill = el.dataset.id;
      AV.closeOverlay();
      AV.state.tab = "portrait";
      AV.render();
      window.scrollTo({ top: 0 });
    },
    "undrill": function () {
      AV.state.drill = null;
      AV.render();
    },
    "filter-api": function (el) {
      AV.state.filters.apiMethod = el.dataset.method;
      AV.render();
      AV.filterApiRows();
    },
    "select-lang": function (el) {
      AV.state.filters.convLang = el.dataset.lang;
      AV.render();
    },
    "select-wiki": function (el) {
      AV.state.filters.wikiId = el.dataset.id;
      AV.render();
    },
    "init-workflow": function () {
      const sysId = AV.state.systemId;
      const s = AV.sys(sysId);
      const lines = [
        ["创建 docs/comet/", "comet.config.yml · comet-state.yaml"],
        ["写入规范模板", "Brief / Spec / Plan / Tasks / Verify"],
        ["注册项目工作流", "状态：active · 等待首次分析"]
      ];
      AV.openDrawer(
        '<div class="drawer-head"><div class="dh-kicker">' + AV.icon("comet") + ' WORKFLOW INIT</div><h3>启用工作流</h3><div class="dh-sub">' + AV.esc(s ? s.name : "") + ' · 只新增 docs/comet</div><button class="icon-btn drawer-close" data-action="close-overlay">' + AV.icon("close") + "</button></div>" +
        '<div class="drawer-body"><div class="drawer-section"><div class="ds-label">初始化</div><div class="progress-rail"><i id="wfinit-bar"></i></div><div class="progress-meta" style="margin-top:7px"><span id="wfinit-status">准备目录</span><span id="wfinit-pct">0%</span></div></div>' +
          '<div class="drawer-section"><div class="ds-label">写入日志</div><div class="scan-box" id="wfinit-console" style="height:180px"></div></div>' +
          '<div class="drawer-section"><div class="ds-label">不会做什么</div><div class="perms"><div class="perm">' + AV.icon("check") + '不修改源码</div><div class="perm">' + AV.icon("check") + '不改变构建与依赖</div><div class="perm">' + AV.icon("check") + '不覆盖已有规范目录</div></div></div></div>' +
        '<div class="drawer-foot"><button class="btn" data-action="close-overlay">取消</button><button class="btn primary" disabled>初始化中…</button></div>'
      );
      const bar = document.getElementById("wfinit-bar");
      const pct = document.getElementById("wfinit-pct");
      const status = document.getElementById("wfinit-status");
      const consoleEl = document.getElementById("wfinit-console");
      let i = 0;
      const timer = setInterval(function () {
        if (!document.getElementById("wfinit-console")) { clearInterval(timer); return; }
        if (i >= lines.length) {
          clearInterval(timer);
          AV.state.wfInstalled[sysId] = true;
          AV.state.installed.comet = true;
          AV.closeOverlay();
          AV.render();
          AV.toast("Comet 已在本项目启用", "docs/comet/ 已创建 · 重新分析后出现首批 Spec。", "ok");
          return;
        }
        if (consoleEl) {
          const el = document.createElement("div");
          el.className = "ln";
          el.innerHTML = '<span class="t">14:36</span><span class="ok">✓</span><span class="hl">' + AV.esc(lines[i][0]) + '</span><span class="dim2">' + AV.esc(lines[i][1]) + "</span>";
          consoleEl.appendChild(el);
        }
        if (status) status.textContent = lines[i][0];
        i++;
        const p = Math.round((i / lines.length) * 100);
        if (bar) bar.style.width = p + "%";
        if (pct) pct.textContent = p + "%";
      }, 620);
    },
    "compare-versions": function () {
      AV.state.compare = null;
      AV.openVersionCompare();
    },
    "back-to-latest": function () {
      const ws = AV.currentWorkspace();
      if (!ws) return;
      const latest = AV.snapshotList(ws)[0];
      AV.state.snapshotId = null;
      AV.state.compare = null;
      AV.render();
      AV.toast("已回到最新快照 " + latest.id, "当前显示最新架构。", "ok");
    },
    "compare-switch": function () {
      const c = AV.state.compare;
      if (!c) return;
      const ws = AV.currentWorkspace();
      const list = AV.snapshotList(ws);
      AV.state.snapshotId = c.b === list[0].id ? null : c.b;
      AV.closeOverlay();
      AV.render();
      AV.toast("已切换到 " + c.b, "对比视图已关闭，看板上下文已切换。", "ok");
    },
    "reanalyze": function () {
      AV.runAnalysis();
    },
    "toast-artifacts": function () {
      AV.openDrawer(
        '<div class="drawer-head"><div class="dh-kicker">' + AV.icon("git") + " SNAPSHOT ARTIFACTS</div><h3>.arcvista/</h3><div class=\"dh-sub\">随项目 Git 提交 · 本机可见</div><button class=\"icon-btn drawer-close\" data-action=\"close-overlay\">" + AV.icon("close") + "</button></div>" +
        '<div class="drawer-body"><div class="drawer-section"><div class="ds-label">本次快照</div><div class="code-block">.arcvista/\n├─ profile.json          # 项目类型与单元\n├─ modules.json          # 模块账本\n├─ endpoints.json        # 84 个端点\n├─ conventions/\n│  ├─ java.md\n│  └─ react.md\n├─ wiki/\n│  ├─ order-lifecycle.md\n│  ├─ payment-idempotency.md\n│  └─ inventory-lock.md\n├─ workflow.json         # Comet 映射\n├─ snapshots/2026-11-25T06-32.json\n└─ manifest.json         # 哈希与生成信息</div></div>' +
        '<div class="drawer-section"><div class="ds-label">提交</div><div class="row gap8">' + AV.icon("git") + '<span style="font-family:var(--mono);font-size:9.5px;color:var(--muted)">chore(arcvista): snapshot #18 · 8f2c1de</span></div></div>' +
        '<div class="drawer-section"><div class="ds-label">为什么跟着 Git</div><p>快照是项目的一部分，不是某个人的缓存。换一台机器 clone 下来，历史和产物都在；评审时也能直接 diff 架构变化。</p></div></div>' +
        '<div class="drawer-foot"><button class="btn" data-action="close-overlay">关闭</button><button class="btn primary" data-action="toast-open-dir">在 Finder 中打开</button></div>'
      );
    },
    "toast-more": function () { AV.toast("更多操作", "跳过本次分析 / 导出报告 / 删除快照（原型占位）。", "warn"); },
    "toast-drift": function () { AV.toast("完整 diff", "会打开快照 #17 → #18 的逐项对比（原型占位）。", "warn"); },
    "toast-export": function () { AV.toast("已准备 OpenAPI", "84 个端点将导出为 openapi.json（原型模拟）。", "ok"); },
    "toast-dep-view": function () { AV.toast("依赖视图", "真实插件会把同步依赖、事件流与跨库访问叠加到画像上。", "warn"); },
    "toast-tile": function (el) { AV.toast(el.dataset.id, "方法级细节需要「代码图谱」插件；当前展示模块边界。", "warn"); },
    "toast-wiki-regen": function () { AV.toast("增量生成完成", "4 个条目已更新 · 0 个引用失效。", "ok"); },
    "toast-wiki-export": function () { AV.toast("已导出", "业务 Wiki 将写入 .arcvista/wiki/（原型模拟）。", "ok"); },
    "toast-toc": function () { AV.toast("目录跳转", "原型里只做了静态目录。", "warn"); },
    "toast-wf-rescan": function () { AV.toast("重扫完成", "docs/comet 下 8 份规范，状态已是最新。", "ok"); },
    "toast-init-comet": function () { AV.toast("初始化命令", "comet init --profile sdd（原型模拟）。", "warn"); },
    "toast-wf-why": function () {
      AV.toast("接工作流能得到什么", "Spec 与需求自动对齐；进度不用手工填；管理者看到同一份状态。", "ok");
    },
    "toast-open-dir": function () { AV.toast("已在 Finder 中打开", "原型环境不会真的打开目录。", "warn"); }
  });
})();
