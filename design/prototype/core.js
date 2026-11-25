/* ArcVista v2 · core helpers, icons, shell and overlays */
(function () {
  const DATA = window.DATA;
  const AV = (window.AV = {});

  AV.me = { name: "王永康", initials: "WYK", color: "#8A6A4A", role: "管理员" };
  AV.data = DATA;

  AV.state = {
    route: "overview",
    systemId: null,
    tab: "portrait",
    theme: (function () { try { return localStorage.getItem("av-theme") || "night"; } catch (e) { return "night"; } })(),
    sync: { last: "2 分钟前", running: false, failures: 1 },
    installed: {},
    wfInstalled: {},
    snapshotId: null,
    compare: null,
    filters: {
      systems: "all",
      market: "all",
      apiMethod: "ALL",
      apiQuery: "",
      convLang: null,
      wikiId: null
    },
    drawer: null,
    palette: { open: false, index: 0 }
  };

  /* ---------------------------------------------------------------------
     Icons
     --------------------------------------------------------------------- */
  const ICONS = {
    aperture:
      '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.2"/><path d="M12 3v5.5M12 15.5V21M3.8 9.2l4.8 2.8M15.4 12l4.8 2.8M3.8 14.8l4.8-2.8M15.4 12l4.8-2.8"/>',
    grid:
      '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    stack:
      '<path d="M12 3 3 7.5 12 12l9-4.5L12 3Z"/><path d="m3 12 9 4.5L21 12"/><path d="m3 16.5 9 4.5 9-4.5"/>',
    layers:
      '<path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z"/><path d="m3 12 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/>',
    book:
      '<path d="M12 6c-2-1.6-5-2.2-8-2v14c3 0 6 .6 8 2 2-1.4 5-2 8-2V4c-3 0-6 .4-8 2Z"/><path d="M12 6v14"/>',
    code:
      '<path d="m8 6-5 6 5 6"/><path d="m16 6 5 6-5 6"/><path d="m13.5 4-3 16"/>',
    link:
      '<path d="M10.5 13.5a5 5 0 0 0 7.1 0l1.8-1.8a5 5 0 0 0-7.1-7.1L11.2 5.7"/><path d="M13.5 10.5a5 5 0 0 0-7.1 0l-1.8 1.8a5 5 0 0 0 7.1 7.1l1.1-1.1"/>',
    plug:
      '<path d="M9 7V3M15 7V3"/><path d="M7 7h10v4a5 5 0 0 1-10 0V7Z"/><path d="M12 16v5"/>',
    graph:
      '<circle cx="6" cy="6" r="2.2"/><circle cx="18" cy="7" r="2.2"/><circle cx="12" cy="18" r="2.2"/><path d="m8 7 8-.5M7.2 8 11 16M17 9l-3.8 7"/>',
    shield:
      '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6l-8-3Z"/><path d="m8.5 12 2.3 2.3 4.7-4.6"/>',
    activity:
      '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
    comet:
      '<circle cx="15.5" cy="8.5" r="5"/><path d="M3 21 11 13"/><path d="M4.5 14.5 3 21l6.5-1.5"/>',
    folder:
      '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/>',
    git:
      '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="8" r="2"/><path d="M6 7v10"/><path d="M8 7h3a5 5 0 0 1 5 5v.5"/>',
    search:
      '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    arrowUpRight: '<path d="M7 17 17 7"/><path d="M8 7h9v9"/>',
    arrowRight: '<path d="M4 12h15"/><path d="m13 6 6 6-6 6"/>',
    arrowLeft: '<path d="M20 12H5"/><path d="m11 6-6 6 6 6"/>',
    chevronRight: '<path d="m9 5 7 7-7 7"/>',
    chevronDown: '<path d="m5 9 7 7 7-7"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    check: '<path d="m4 12 5 5L20 6"/>',
    alert:
      '<path d="M12 4 2.8 20h18.4L12 4Z"/><path d="M12 9v5"/><path d="M12 17.2v.1"/>',
    clock:
      '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    user:
      '<circle cx="12" cy="8" r="3.5"/><path d="M4.5 20c.8-3.2 3.7-5 7.5-5s6.7 1.8 7.5 5"/>',
    refresh:
      '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
    download:
      '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 20h16"/>',
    external:
      '<path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>',
    sun:
      '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/>',
    moon:
      '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    database:
      '<ellipse cx="12" cy="5.5" rx="7.5" ry="3"/><path d="M4.5 5.5v13c0 1.6 3.4 3 7.5 3s7.5-1.4 7.5-3v-13"/><path d="M4.5 12c0 1.6 3.4 3 7.5 3s7.5-1.4 7.5-3"/>',
    server:
      '<rect x="3" y="4" width="18" height="6" rx="1"/><rect x="3" y="14" width="18" height="6" rx="1"/><path d="M7 7h.01M7 17h.01M11 7h5M11 17h5"/>',
    terminal:
      '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3"/><path d="M12.5 15H17"/>',
    lock:
      '<rect x="5" y="10" width="14" height="10" rx="1.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><path d="M12 14v2.5"/>',
    settings:
      '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    sparkle:
      '<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="m19 16 .7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7L19 16Z"/>',
    more:
      '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    file:
      '<path d="M6 3h8l4 4v14H6V3Z"/><path d="M14 3v4h4"/>',
    filter:
      '<path d="M3 5h18l-7 8v6l-4 2v-8L3 5Z"/>',
    box:
      '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="m4 7.5 8 4.5 8-4.5"/><path d="M12 12v9"/>',
    clockArrow:
      '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/><path d="m17 3 2 2-2 2"/>',
    cube:
      '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="M12 12 4 7.5M12 12l8-4.5M12 12v9"/>',
    compass:
      '<circle cx="12" cy="12" r="8.5"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z"/>',
    eye:
      '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>'
  };

  AV.icon = function (name, cls) {
    const path = ICONS[name] || ICONS.box;
    return '<svg class="' + (cls || "") + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + path + "</svg>";
  };

  /* ---------------------------------------------------------------------
     Small helpers
     --------------------------------------------------------------------- */
  AV.esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  AV.fmt = function (n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  };
  AV.person = function (id) {
    return DATA.people[id] || AV.me;
  };
  AV.avatar = function (id, cls) {
    const p = AV.person(id);
    return '<span class="avatar ' + (cls || "") + '" style="background:' + p.color + '" title="' + AV.esc(p.name) + '">' + p.initials + "</span>";
  };
  AV.avatarGroup = function (ids, cls) {
    return '<span class="avatar-group ' + (cls || "") + '">' + ids.map((id) => AV.avatar(id)).join("") + "</span>";
  };
  AV.sys = function (id) {
    return DATA.systems.find((s) => s.id === id);
  };
  AV.reqsFor = function (id) {
    return DATA.requirements.filter((r) => r.system === id);
  };
  AV.plugin = function (id) {
    return DATA.plugins.find((p) => p.id === id);
  };
  AV.pluginState = function (id) {
    if (AV.state.installed[id]) return "installed";
    const p = AV.plugin(id);
    return p ? p.status : "missing";
  };
  AV.wfEnabled = function (systemId) {
    if (Object.prototype.hasOwnProperty.call(AV.state.wfInstalled, systemId)) return AV.state.wfInstalled[systemId];
    const ws = DATA.workspaces[systemId];
    return ws && ws.workflow ? !!ws.workflow.installed : false;
  };
  AV.currentWorkspace = function () {
    return DATA.workspaces[AV.state.systemId] || null;
  };
  AV.snapshotList = function (ws) {
    if (!ws) return [];
    const list = (ws.snapshots || [ws.snapshot]).slice();
    if (AV.state.snap) list.unshift(Object.assign({}, list[0], AV.state.snap));
    return list;
  };
  AV.currentSnapshot = function (ws) {
    const list = AV.snapshotList(ws);
    if (!list.length) return null;
    if (!AV.state.snapshotId) return list[0];
    return list.find((s) => s.id === AV.state.snapshotId) || list[0];
  };
  AV.healthClass = function (v) {
    return v >= 80 ? "" : v >= 65 ? "mid" : "low";
  };
  AV.statusDot = function (status) {
    const label = { ok: "正常", warn: "关注", risk: "风险", idle: "沉寂" }[status] || status;
    return '<span class="dot ' + status + '" title="' + label + '"></span>';
  };
  AV.sparkline = function (values, color) {
    const w = 54, h = 20, max = Math.max.apply(null, values), min = Math.min.apply(null, values);
    const pts = values.map((v, i) => {
      const x = (i / (values.length - 1)) * (w - 2) + 1;
      const y = h - 2 - ((v - min) / (max - min || 1)) * (h - 5);
      return x.toFixed(1) + "," + y.toFixed(1);
    }).join(" ");
    return '<svg class="spark" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + " " + h + '" aria-hidden="true"><polyline points="' + pts + '" fill="none" stroke="' + (color || "var(--rust)") + '" stroke-width="1.1" opacity=".8"/></svg>';
  };

  AV.stageCounts = function () {
    const counts = {};
    DATA.stages.forEach((s) => (counts[s] = 0));
    DATA.requirements.forEach((r) => (counts[r.stage] = (counts[r.stage] || 0) + 1));
    return counts;
  };

  /* ---------------------------------------------------------------------
     Theme
     --------------------------------------------------------------------- */
  AV.setTheme = function (theme) {
    AV.state.theme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    try { localStorage.setItem("av-theme", theme); } catch (e) {}
    AV.renderShell();
    AV.toast(theme === "night" ? "夜航模式" : "日间模式", theme === "night" ? "已切换到深色表面" : "已切换到暖纸表面", "ok");
  };
  AV.toggleTheme = function () {
    AV.setTheme(AV.state.theme === "night" ? "day" : "night");
  };

  /* ---------------------------------------------------------------------
     Toast / overlays
     --------------------------------------------------------------------- */
  AV.toast = function (title, message, type) {
    const root = document.getElementById("toast-root");
    if (!root) return;
    const el = document.createElement("div");
    el.className = "toast " + (type || "");
    el.innerHTML =
      '<span class="ti">' + AV.icon(type === "error" ? "alert" : type === "warn" ? "alert" : "check") + "</span>" +
      "<div><b>" + AV.esc(title) + "</b>" + (message ? "<span>" + AV.esc(message) + "</span>" : "") + "</div>";
    root.appendChild(el);
    setTimeout(function () {
      el.classList.add("out");
      setTimeout(function () { el.remove(); }, 320);
    }, 3600);
  };

  AV.closeOverlay = function () {
    if (AV.state.wizard) {
      if (AV.clearWizardTimers) AV.clearWizardTimers();
      AV.state.wizard = null;
    }
    document.getElementById("overlay-root").innerHTML = "";
    document.body.style.overflow = "";
    document.body.classList.remove("drawer-open");
    AV.state.drawer = null;
  };
  AV.openDrawer = function (html) {
    const root = document.getElementById("overlay-root");
    root.innerHTML = '<div class="scrim" data-action="close-overlay"></div><aside class="drawer" role="dialog" aria-modal="true">' + html + "</aside>";
    document.body.style.overflow = "hidden";
    document.body.classList.add("drawer-open");
    root.querySelector(".drawer").scrollTop = 0;
  };
  AV.openModal = function (html, opts) {
    const root = document.getElementById("overlay-root");
    root.innerHTML = '<div class="modal-scrim">' + html + "</div>";
    document.body.style.overflow = "hidden";
    document.body.classList.remove("drawer-open");
    if (opts && opts.narrow) root.querySelector(".modal").classList.add("narrow");
  };
  AV.updateOverlay = function (html) {
    const drawer = document.querySelector(".drawer");
    if (drawer) {
      drawer.innerHTML = html;
      drawer.scrollTop = 0;
      return;
    }
    const modal = document.querySelector(".modal");
    if (modal) modal.innerHTML = html;
  };

  /* ---------------------------------------------------------------------
     Shell
     --------------------------------------------------------------------- */
  AV.pageMeta = function () {
    const route = AV.state.route;
    if (route === "workspace") {
      const s = AV.sys(AV.state.systemId);
      return { crumb: s ? s.short : "项目", title: s ? s.name : "" };
    }
    return {
      overview: { crumb: "所有项目", title: "所有项目" },
      market: { crumb: "插件管理", title: "插件管理" },
      sync: { crumb: "同步中心", title: "同步中心" },
      settings: { crumb: "设置", title: "设置" }
    }[route] || { crumb: "所有项目", title: "所有项目" };
  };

  AV.renderShell = function () {
    const st = AV.state;
    const topbar = document.getElementById("topbar");
    const meta = AV.pageMeta();
    const isProject = st.route === "workspace";
    const home = '<a data-action="go" data-route="overview">所有项目</a><span class="sep">/</span>';
    const crumbs = isProject
      ? home + "<b>" + AV.esc(meta.crumb) + "</b>"
      : st.route === "market"
        ? home + '<a data-action="go" data-route="settings">设置</a><span class="sep">/</span><b>插件管理</b>'
        : st.route === "overview"
          ? "<b>所有项目</b>"
          : home + "<b>" + AV.esc(meta.crumb) + "</b>";

    const settingsOn = st.route === "settings" || st.route === "market";
    topbar.innerHTML =
      '<a class="topbrand" data-action="go" data-route="overview" aria-label="回到所有项目">' +
        '<span class="brand-mark">' + AV.icon("aperture") + "</span>" +
        '<span class="topbrand-text"><b>ArcVista<span>.</span></b><small>观界 · 系统观测台</small></span>' +
      "</a>" +
      '<span class="top-sep"></span>' +
      '<div class="crumbs">' + crumbs + "</div>" +
      '<div class="spacer"></div>' +
      '<button class="search-trigger" data-action="palette">' + AV.icon("search") + "<span>搜索项目、规范、需求</span><kbd>⌘ K</kbd></button>" +
      '<button class="sync-pill" data-action="go" data-route="sync"><span class="dot ok live"></span><b>已同步</b><span class="lbl">· ' + st.sync.last + "</span></button>" +
      '<div class="top-actions">' +
        '<button class="btn primary" data-action="open-import">' + AV.icon("plus") + "添加项目</button>" +
        '<button class="icon-btn top-settings ' + (settingsOn ? "active" : "") + '" data-action="go" data-route="settings" title="系统设置" aria-label="系统设置">' + AV.icon("settings") + "</button>" +
        '<button class="avatar lg" style="background:' + AV.me.color + '" data-action="open-profile" title="' + AV.me.name + '">' + AV.me.initials + "</button>" +
      "</div>";
  };

  /* ---------------------------------------------------------------------
     Router
     --------------------------------------------------------------------- */
  AV.go = function (route, opts) {
    opts = opts || {};
    AV.state.route = route;
    if (opts.systemId) AV.state.systemId = opts.systemId;
    if (opts.tab) AV.state.tab = opts.tab;
    window.scrollTo(0, 0);
    AV.render();
  };

  AV.openSystem = function (id) {
    const s = AV.sys(id);
    if (!s) return;
    if (s.mode === "meta") {
      AV.openSystemDigest(s);
      return;
    }
    AV.state.systemId = id;
    AV.state.tab = "portrait";
    AV.state.filters.wikiId = null;
    AV.state.filters.convLang = null;
    AV.state.filters.apiQuery = "";
    AV.state.filters.apiMethod = "ALL";
    AV.state.selectedService = null;
    AV.state.drill = null;
    AV.state.snap = null;
    AV.state.snapshotId = null;
    AV.state.compare = null;
    AV.go("workspace", { systemId: id });
  };

  AV.render = function () {
    AV.renderShell();
    const view = document.getElementById("view");
    const route = AV.state.route;
    if (route === "workspace") {
      view.innerHTML = AV.views.workspace();
    } else if (AV.views[route]) {
      view.innerHTML = AV.views[route]();
    } else {
      view.innerHTML = AV.views.overview();
    }
    if (AV.afterRender) AV.afterRender();
  };

  /* ---------------------------------------------------------------------
     System digest drawer (metadata-only systems)
     --------------------------------------------------------------------- */
  AV.openSystemDigest = function (s) {
    const owner = AV.person(s.owner);
    const reqs = AV.reqsFor(s.id);
    const d = s.digest || {};
    AV.openDrawer(
      '<div class="drawer-head">' +
        '<div class="dh-kicker">' + AV.statusDot(s.status) + " 远程元数据 · 本机未导入源码</div>" +
        '<h3>' + AV.esc(s.name) + "</h3>" +
        '<div class="dh-sub">' + AV.esc(s.kind) + " · " + AV.esc(s.stack.join(" / ")) + "</div>" +
        '<button class="icon-btn drawer-close" data-action="close-overlay" aria-label="关闭">' + AV.icon("close") + "</button>" +
      "</div>" +
      '<div class="drawer-body">' +
        '<div class="drawer-section"><div class="ds-label">同步摘要</div><p>' + AV.esc(d.summary || "") + "</p><p style=\"margin-top:10px;font-family:var(--mono);font-size:9px;color:var(--faint)\">" + AV.esc(d.remoteAt || "") + " · 仅同步元数据</p></div>" +
        '<div class="drawer-section"><div class="ds-label">组合指标</div>' +
          '<div class="kv-grid">' +
            '<div class="kv-cell"><b>' + s.coverage + '%</b><span>能力覆盖</span></div>' +
            '<div class="kv-cell"><b style="color:' + (s.risk ? "var(--danger)" : "var(--ink)") + '">' + s.risk + "</b><span>架构风险</span></div>" +
            '<div class="kv-cell"><b>' + s.reqCount + "</b><span>在途需求</span></div>" +
          "</div>" +
        "</div>" +
        (d.risks && d.risks.length ? '<div class="drawer-section"><div class="ds-label">值得关注</div>' + d.risks.map((r) => '<div class="finding"><span class="fm">▲</span><span>' + AV.esc(r) + "</span></div>").join("") + "</div>" : "") +
        (reqs.length ? '<div class="drawer-section"><div class="ds-label">在途需求</div>' + reqs.map((r) => '<div class="finding"><span class="fm" style="color:var(--teal)">●</span><span><b style="color:var(--ink-2)">' + r.id + "</b> · " + AV.esc(r.title) + ' <span class="faint">(' + r.stage + " " + r.progress + "%)</span></span></div>").join("") + "</div>" : "") +
        (d.missing && d.missing.length ? '<div class="drawer-section"><div class="ds-label">能力缺口</div><div class="chips">' + d.missing.map((m) => '<span class="chip amber">' + AV.esc(m) + "</span>").join("") + "</div></div>" : "") +
        '<div class="drawer-section"><div class="ds-label">负责人</div><div class="row gap8">' + AV.avatar(s.owner) + "<span style=\"font-size:11px;color:var(--ink-2)\">" + owner.name + '</span><span class="faint" style="font-size:9px">· ' + s.lastSync + "同步</span></div></div>" +
        '<div class="drawer-section"><div class="ds-label">要看完整架构？</div><p>把项目目录导入这台机器，ArcVista 会在本地生成快照，不会上传源码。</p><div class="code-block" style="margin-top:8px">arcvista analyze ./' + (s.id === "scm" ? "scm-core" : "project") + "</div></div>" +
      "</div>" +
      '<div class="drawer-foot"><button class="btn" data-action="close-overlay">关闭</button><button class="btn primary" data-action="open-import">' + AV.icon("plus") + "在本机导入</button></div>"
    );
  };
})();
