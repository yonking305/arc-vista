/* ArcVista v2 · bootstrap, routing, palette and global interactions */
(function () {
  const DATA = window.DATA;
  const AV = window.AV;

  /* ---------------------------------------------------------------------
     Hash routing
     --------------------------------------------------------------------- */
  const ROUTES = ["overview", "market", "sync", "settings"];
  const WORKSPACE_TABS = ["portrait", "api", "conventions", "wiki", "workflow"];

  function parseHash() {
    const raw = (location.hash || "").replace(/^#\/?/, "");
    const parts = raw.split("/").filter(Boolean);
    if (!parts.length) return null;
    if (parts[0] === "workspace" && parts[1] && DATA.workspaces[parts[1]]) {
      return { route: "workspace", systemId: parts[1], tab: WORKSPACE_TABS.indexOf(parts[2]) > -1 ? parts[2] : "portrait" };
    }
    if (ROUTES.indexOf(parts[0]) > -1) return { route: parts[0] };
    return null;
  }

  function hashFor() {
    const st = AV.state;
    if (st.route === "workspace") return "#/workspace/" + st.systemId + "/" + st.tab;
    return "#/" + st.route;
  }

  function applyHash() {
    const h = parseHash();
    if (!h) return false;
    AV.state.route = h.route;
    if (h.systemId) AV.state.systemId = h.systemId;
    if (h.tab) AV.state.tab = h.tab;
    AV.state.drill = null;
    return true;
  }

  const baseGo = AV.go;
  AV.go = function (route, opts) {
    baseGo(route, opts);
    const h = hashFor();
    if (location.hash !== h) history.pushState(null, "", h);
  };

  window.addEventListener("popstate", function () {
    if (applyHash()) AV.render();
  });

  /* ---------------------------------------------------------------------
     Command palette
     --------------------------------------------------------------------- */
  function paletteActionItems() {
    const items = [
      { label: "组合视图", meta: "页面", icon: "grid", action: "palette-nav", route: "overview" },
      { label: "插件管理", meta: "页面", icon: "plug", action: "palette-nav", route: "market" },
      { label: "同步中心", meta: "页面", icon: "compass", action: "palette-nav", route: "sync" },
      { label: "设置", meta: "页面", icon: "settings", action: "palette-nav", route: "settings" },
      { label: "导入项目", meta: "动作", icon: "plus", action: "open-import" },
      { label: "切换夜航 / 日间", meta: "动作", icon: "sun", action: "toggle-theme" }
    ];
    DATA.systems.forEach(function (s) {
      items.push({ label: s.name, meta: s.mode === "full" ? "打开工作台" : "远程摘要", icon: s.mode === "full" ? "layers" : "lock", action: "palette-system", id: s.id });
    });
    DATA.requirements.forEach(function (r) {
      items.push({ label: r.id + " · " + r.title, meta: r.stage + " " + r.progress + "%", icon: "activity", action: "palette-req", id: r.system });
    });
    return items;
  }

  AV.openPalette = function () {
    if (document.querySelector(".palette-scrim")) return;
    const root = document.createElement("div");
    root.className = "palette-scrim";
    root.innerHTML =
      '<div class="palette" role="dialog" aria-modal="true">' +
        '<div class="palette-input">' + AV.icon("search") + '<input id="palette-input" placeholder="搜索系统、需求、页面或动作…" autocomplete="off" /><kbd>ESC</kbd></div>' +
        '<div class="palette-list" id="palette-list"></div>' +
        '<div class="palette-foot"><span><kbd>↑</kbd><kbd>↓</kbd> 选择</span><span><kbd>↵</kbd> 打开</span><span><kbd>ESC</kbd> 关闭</span></div>' +
      "</div>";
    document.body.appendChild(root);
    const input = document.getElementById("palette-input");
    input.addEventListener("input", function () { AV.renderPalette(input.value); });
    input.focus();
    AV.renderPalette("");
    root.addEventListener("click", function (e) {
      if (e.target === root) AV.closePalette();
    });
  };

  AV.closePalette = function () {
    const el = document.querySelector(".palette-scrim");
    if (el) el.remove();
    AV._paletteIndex = 0;
  };

  AV.renderPalette = function (q) {
    const all = paletteActionItems();
    const query = (q || "").toLowerCase().trim();
    const filtered = all.filter(function (it) {
      return !query || (it.label + " " + it.meta).toLowerCase().indexOf(query) > -1;
    }).slice(0, 9);
    AV._paletteItems = filtered;
    AV._paletteIndex = Math.min(AV._paletteIndex || 0, Math.max(0, filtered.length - 1));
    const list = document.getElementById("palette-list");
    if (!list) return;
    if (!filtered.length) {
      list.innerHTML = '<div class="palette-item" style="pointer-events:none;color:var(--faint)">没有匹配项</div>';
      return;
    }
    list.innerHTML = filtered.map(function (it, i) {
      return '<button class="palette-item ' + (i === AV._paletteIndex ? "on" : "") + '" data-action="palette-run" data-index="' + i + '">' + AV.icon(it.icon) + "<span>" + AV.esc(it.label) + '</span><span class="pi-meta">' + AV.esc(it.meta) + "</span></button>";
    }).join("");
  };

  function runPalette(index) {
    const it = (AV._paletteItems || [])[index];
    if (!it) return;
    AV.closePalette();
    if (it.action === "palette-nav") AV.go(it.route);
    else if (it.action === "palette-system") AV.openSystem(it.id);
    else if (it.action === "palette-req") AV.openSystem(it.id);
    else if (AV.actions[it.action]) AV.actions[it.action]();
  }

  /* ---------------------------------------------------------------------
     Diagram hover highlight
     --------------------------------------------------------------------- */
  let hoverId = null;

  function clearDiagramHover() {
    document.querySelectorAll(".diagram-stage svg").forEach(function (svg) {
      svg.classList.remove("has-hover");
      svg.querySelectorAll(".dg-edge.lit, .dg-edge.dim").forEach(function (e) { e.classList.remove("lit", "dim"); });
      svg.querySelectorAll(".dg-node.faded").forEach(function (n) { n.classList.remove("faded"); });
    });
    hoverId = null;
  }

  function highlightDiagram(node) {
    const svg = node.closest("svg");
    if (!svg) return;
    const id = node.dataset.id;
    if (!id) return;
    const edges = Array.prototype.slice.call(svg.querySelectorAll(".dg-edge")).filter(function (e) {
      return e.dataset.from === id || e.dataset.to === id;
    });
    if (!edges.length) return;
    hoverId = id;
    svg.classList.add("has-hover");
    const connected = {};
    connected[id] = true;
    edges.forEach(function (e) { connected[e.dataset.from] = true; connected[e.dataset.to] = true; e.classList.add("lit"); });
    svg.querySelectorAll(".dg-edge").forEach(function (e) { if (!e.classList.contains("lit")) e.classList.add("dim"); });
    svg.querySelectorAll(".dg-node").forEach(function (n) {
      if (!connected[n.dataset.id]) n.classList.add("faded");
    });
  }

  document.addEventListener("mouseover", function (e) {
    const node = e.target.closest(".dg-node");
    if (!node || !node.closest(".diagram-stage")) return;
    if (hoverId === node.dataset.id) return;
    clearDiagramHover();
    highlightDiagram(node);
  });

  document.addEventListener("mouseout", function (e) {
    const node = e.target.closest(".dg-node");
    if (!node) return;
    if (e.relatedTarget && node.contains(e.relatedTarget)) return;
    clearDiagramHover();
  });

  document.addEventListener("mouseleave", function (e) {
    if (e.target.classList && e.target.classList.contains("diagram-stage")) clearDiagramHover();
  }, true);

  /* ---------------------------------------------------------------------
     Global events
     --------------------------------------------------------------------- */
  document.addEventListener("click", function (e) {
    const el = e.target.closest("[data-action]");
    if (!el) return;
    const action = el.dataset.action;
    if (action === "palette-run") {
      e.preventDefault();
      runPalette(Number(el.dataset.index));
      return;
    }
    const fn = AV.actions[action];
    if (!fn) return;
    e.preventDefault();
    fn(el, e);
  });

  document.addEventListener("input", function (e) {
    if (e.target.id === "api-search") AV.filterApiRows();
    if (e.target.id === "wiki-filter") {
      const q = e.target.value.trim().toLowerCase();
      document.querySelectorAll(".wiki-item").forEach(function (it) {
        it.style.display = !q || it.textContent.toLowerCase().indexOf(q) > -1 ? "" : "none";
      });
    }
    if (e.target.id === "palette-input") AV.renderPalette(e.target.value);
  });

  document.addEventListener("change", function (e) {
    if (e.target.id === "snapshot-select") AV.setSnapshot(e.target.value);
    if (e.target.id === "compare-a") { AV.state.compare = Object.assign({}, AV.state.compare, { a: e.target.value }); AV.openVersionCompare(); }
    if (e.target.id === "compare-b") { AV.state.compare = Object.assign({}, AV.state.compare, { b: e.target.value }); AV.openVersionCompare(); }
  });

  document.addEventListener("keydown", function (e) {
    const paletteOpen = !!document.querySelector(".palette-scrim");
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (paletteOpen) AV.closePalette(); else AV.openPalette();
      return;
    }
    if (paletteOpen) {
      const items = AV._paletteItems || [];
      if (e.key === "Escape") { e.preventDefault(); AV.closePalette(); return; }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!items.length) return;
        AV._paletteIndex = (AV._paletteIndex + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
        AV.renderPalette(document.getElementById("palette-input").value);
        return;
      }
      if (e.key === "Enter") { e.preventDefault(); runPalette(AV._paletteIndex); return; }
    }
    if (e.key === "Escape") {
      const overlay = document.getElementById("overlay-root");
      if (overlay && overlay.innerHTML.trim()) {
        AV.clearWizardTimers && AV.clearWizardTimers();
        AV.state.wizard = null;
        AV.closeOverlay();
        return;
      }

    }
  });

  /* ---------------------------------------------------------------------
     Boot
     --------------------------------------------------------------------- */
  document.documentElement.setAttribute("data-theme", AV.state.theme);
  if (!applyHash()) {
    AV.state.route = "overview";
    AV.state.systemId = null;
    AV.state.tab = "portrait";
  }
  if (!location.hash) history.replaceState(null, "", "#/overview");
  AV.render();
})();
