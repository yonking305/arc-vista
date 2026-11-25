/* ArcVista v2 · import wizard */
(function () {
  const DATA = window.DATA;
  const AV = window.AV;

  const STEPS = [
    { id: 1, title: "选择来源", sub: "本地目录 / Git / 批量" },
    { id: 2, title: "扫描结构", sub: "只读，不上传" },
    { id: 3, title: "模型分析", sub: "deepseek-flash" },
    { id: 4, title: "确认产物", sub: "写入 .arcvista/" }
  ];

  const SCAN_LOGS = [
    ["读取工作区", "12,480 个文件 · 忽略 8,214 个"],
    ["识别构建文件", "pom.xml × 7 · package.json × 5"],
    ["识别运行时", "Java 8 · Node 22 · Docker Compose"],
    ["识别工作流", "docs/comet × 8 · Comet 0.4.2"],
    ["推断项目边界", "3 个单元 · 等待模型确认"]
  ];

  const ANALYZE_LOGS = [
    ["recognize", "识别项目类型：多项目组合（97%）"],
    ["cluster", "聚类模块：31 个 · 依赖 39 条"],
    ["api", "提取端点：84 个 · 未登记 3 个"],
    ["rules", "匹配规范：Java 21 条 / React 17 条"],
    ["ddd", "DDD 判定：部分落地（62/100）"],
    ["wiki", "生成业务 Wiki：4 条 · 引用 23 处"],
    ["workflow", "映射工作流：Comet · 8 份 Spec"],
    ["write", "写入快照 #18 → .arcvista/"]
  ];

  AV.openWizard = function () {
    AV.clearWizardTimers();
    AV.state.wizard = { step: 1, source: "local", selected: null, commit: true };
    AV.refreshWizard();
  };

  AV.clearWizardTimers = function () {
    (AV._wizTimers || []).forEach((t) => clearTimeout(t));
    if (AV._wizInterval) clearInterval(AV._wizInterval);
    AV._wizTimers = [];
    AV._wizInterval = null;
  };

  AV.refreshWizard = function () {
    const w = AV.state.wizard;
    if (!w) return;
    AV.openModal(
      '<div class="modal">' +
        '<div class="wizard">' +
          '<aside class="wizard-rail">' +
            '<div class="wizard-brand"><div class="brand-mark">' + AV.icon("aperture") + '</div><div><b>ArcVista</b><span>IMPORT</span></div></div>' +
            '<div class="wsteps">' + STEPS.map(function (s) {
              const cls = w.step === s.id ? "active" : w.step > s.id ? "done" : "";
              return '<div class="wstep ' + cls + '"><span class="wn">' + (w.step > s.id ? AV.icon("check") : s.id) + '</span><div class="wt"><b>' + s.title + "</b><span>" + s.sub + "</span></div></div>";
            }).join("") + "</div>" +
            '<div class="rail-foot"><div style="display:flex;align-items:center;gap:6px;margin-bottom:6px;color:var(--sage)">' + AV.icon("lock") + '只读扫描</div>源码不会离开这台机器，也不会上传给模型之外的任何服务。</div>' +
          "</aside>" +
          '<section class="wizard-main">' +
            '<button class="icon-btn wizard-close" data-action="close-wizard" aria-label="关闭">' + AV.icon("close") + "</button>" +
            wizardStep(w) +
          "</section>" +
        "</div>" +
      "</div>"
    );
  };

  function wizardStep(w) {
    if (w.step === 1) return stepSource(w);
    if (w.step === 2) return stepScanning(w);
    if (w.step === 3) return stepAnalyzing(w);
    return stepResult(w);
  }

  function wfoot(hint, buttons) {
    return '<div class="wfoot"><span class="hint">' + hint + "</span><div style=\"display:flex;gap:8px\">" + buttons + "</div></div>";
  }

  /* ---------------------------------------------------------------------
     Step 1 · source
     --------------------------------------------------------------------- */
  function stepSource(w) {
    const recent = DATA.recentDirs.map(function (d) {
      return '<button class="recent-dir ' + (w.selected && w.selected.path === d.path ? "on" : "") + '" data-action="wizard-pick" data-path="' + AV.esc(d.path) + '" data-name="' + AV.esc(d.name) + '">' +
        '<span class="rd-ico">' + AV.icon("folder") + "</span>" +
        '<span class="grow"><b>' + AV.esc(d.name) + "</b><span>" + AV.esc(d.path) + " · " + AV.esc(d.note) + "</span></span>" +
        '<span class="rd-check">' + AV.icon("check") + "</span></button>";
    }).join("");

    return '<div class="wh"><div class="eyebrow">IMPORT / 01</div><h2>把项目放上观测台</h2>' +
        '<p>选择本地目录。ArcVista 会先做只读扫描，再由 DSH 的模型判断项目类型与边界。</p></div>' +
      '<div class="source-tabs"><button class="' + (w.source === "local" ? "on" : "") + '" data-action="wizard-source" data-source="local">本地目录</button><button class="' + (w.source === "git" ? "on" : "") + '" data-action="wizard-source" data-source="git">Git 地址</button><button class="' + (w.source === "batch" ? "on" : "") + '" data-action="wizard-source" data-source="batch">批量导入</button></div>' +
      (w.source === "local"
        ? `<div class="dropzone" data-action="wizard-browse"><div class="dz-glyph">${AV.icon("folder")}</div><b>选择一个项目目录</b><p>支持 Monorepo 与多仓库目录；自动忽略 node_modules、dist、构建产物。</p><code style="display:block;margin-top:10px">/Volumes/yonking/project/学习/实验室/…</code></div>`
        : w.source === "git"
          ? `<div class="dropzone" data-action="toast-git-source"><div class="dz-glyph">${AV.icon("git")}</div><b>粘贴 Git 地址</b><p>HTTPS / SSH 均可。凭证由本机 Git 配置管理，ArcVista 不落盘。</p><code style="display:block;margin-top:10px">https://github.com/org/repo.git</code></div>`
          : `<div class="dropzone" data-action="toast-batch"><div class="dz-glyph">${AV.icon("stack")}</div><b>选择一个父目录</b><p>扫描其下最多 20 个 Git 仓库，逐个分析并合并为组合视图。</p><code style="display:block;margin-top:10px">/实验室/</code></div>`) +
      '<div class="recent-list"><div class="rl-head">最近使用</div>' + recent + "</div>" +
      (w.selected
        ? '<div class="selected-path">' + AV.icon("folder") + "<b>" + AV.esc(w.selected.path) + "</b><span class=\"x\" data-action=\"wizard-clear\">" + AV.icon("close") + "</span></div>"
        : "") +
      wfoot("只读扫描 · 不上传代码", '<button class="btn" data-action="close-wizard">取消</button><button class="btn primary" data-action="wizard-next" ' + (w.selected ? "" : "disabled") + ">开始扫描" + AV.icon("arrowRight") + "</button>");
  }

  /* ---------------------------------------------------------------------
     Step 2 · scanning
     --------------------------------------------------------------------- */
  function stepScanning(w) {
    return '<div class="wh"><div class="eyebrow">IMPORT / 02</div><h2>先看清目录结构</h2>' +
        '<p>扫描只读取文件名、构建配置与规范目录；不打开源码内容，不发起网络请求。</p></div>' +
      '<div class="analysis-stage">' +
        '<div class="progress-meta"><span id="wiz-status">读取文件树…</span><span id="wiz-pct">0%</span></div>' +
        '<div class="progress-rail"><i id="wiz-bar"></i></div>' +
        '<div class="scan-box" id="wiz-console"><div class="ln"><span class="t">14:32</span><span class="k">$</span><span class="hl">arcvista scan ' + AV.esc(w.selected ? w.selected.path : "/实验室/cloud-mall") + "</span></div></div>" +
      "</div>" +
      wfoot("预计 2 秒 · 可随时取消", '<button class="btn" data-action="close-wizard">取消</button><button class="btn" disabled>扫描中…</button>');
  }

  AV.startScan = function () {
    const w = AV.state.wizard;
    if (!w) return;
    const logs = SCAN_LOGS;
    let i = 0;
    const consoleEl = document.getElementById("wiz-console");
    const bar = document.getElementById("wiz-bar");
    const pct = document.getElementById("wiz-pct");
    const status = document.getElementById("wiz-status");
    const tick = function () {
      if (!document.getElementById("wiz-console")) return;
      if (i >= logs.length) {
        if (bar) bar.style.width = "100%";
        if (pct) pct.textContent = "100%";
        if (status) status.textContent = "扫描完成 · 移交模型";
        const t = setTimeout(function () {
          if (AV.state.wizard) { AV.state.wizard.step = 3; AV.refreshWizard(); AV.startAnalysis(); }
        }, 420);
        AV._wizTimers.push(t);
        return;
      }
      const l = logs[i];
      if (consoleEl) {
        const line = document.createElement("div");
        line.className = "ln";
        line.innerHTML = '<span class="t">14:32</span><span class="ok">✓</span><span class="hl">' + AV.esc(l[0]) + '</span><span class="dim2">' + AV.esc(l[1]) + "</span>";
        consoleEl.appendChild(line);
        consoleEl.scrollTop = consoleEl.scrollHeight;
      }
      if (status) status.textContent = l[0];
      i++;
      const p = Math.round((i / logs.length) * 100);
      if (bar) bar.style.width = p + "%";
      if (pct) pct.textContent = p + "%";
      const t = setTimeout(tick, 340);
      AV._wizTimers.push(t);
    };
    const t0 = setTimeout(tick, 220);
    AV._wizTimers.push(t0);
  };

  /* ---------------------------------------------------------------------
     Step 3 · analysis
     --------------------------------------------------------------------- */
  const CHECKS = ["识别项目类型与边界", "聚类模块与依赖", "提取接口与契约", "匹配语言规范", "判定 DDD 与领域边界", "生成业务 Wiki 与工作流映射"];

  function stepAnalyzing(w) {
    return '<div class="wh"><div class="eyebrow">IMPORT / 03</div><h2>让模型读一遍</h2>' +
        '<p>模型只收到目录摘要、依赖图与关键文件片段；每次调用都受 DSH 的权限与预算约束。</p></div>' +
      '<div class="analysis-stage">' +
        '<div class="progress-meta"><span id="wiz-status">准备调用模型…</span><span id="wiz-pct">0%</span></div>' +
        '<div class="progress-rail"><i id="wiz-bar"></i></div>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px 16px;margin:4px 0 2px">' + CHECKS.map(function (c, i) {
          return '<div class="checkline" id="wiz-check-' + i + '"><span class="ck">' + AV.icon("check") + "</span>" + c + "</div>";
        }).join("") + "</div>" +
        '<div class="scan-box" id="wiz-console" style="height:150px"><div class="ln"><span class="t">14:32</span><span class="k">$</span><span class="hl">arcvista analyze --model deepseek-flash</span></div></div>' +
      "</div>" +
      wfoot("调用一次模型 · 约 40 秒（原型 3 秒）", '<button class="btn" data-action="close-wizard">取消</button><button class="btn" disabled>分析中…</button>');
  }

  AV.startAnalysis = function () {
    const logs = ANALYZE_LOGS;
    let i = 0;
    const consoleEl = document.getElementById("wiz-console");
    const bar = document.getElementById("wiz-bar");
    const pct = document.getElementById("wiz-pct");
    const status = document.getElementById("wiz-status");
    const tick = function () {
      if (!document.getElementById("wiz-console")) return;
      if (i >= logs.length) {
        if (bar) bar.style.width = "100%";
        if (pct) pct.textContent = "100%";
        if (status) status.textContent = "分析完成";
        const t = setTimeout(function () {
          if (AV.state.wizard) { AV.state.wizard.step = 4; AV.refreshWizard(); }
        }, 560);
        AV._wizTimers.push(t);
        return;
      }
      const l = logs[i];
      if (consoleEl) {
        const line = document.createElement("div");
        line.className = "ln";
        line.innerHTML = '<span class="t">14:32</span><span class="ok">✓</span><span class="hl">' + AV.esc(l[1]) + "</span>";
        consoleEl.appendChild(line);
        consoleEl.scrollTop = consoleEl.scrollHeight;
      }
      const check = document.getElementById("wiz-check-" + Math.min(i, CHECKS.length - 1));
      if (check) { check.classList.add("done"); }
      if (i + 1 < CHECKS.length) {
        const next = document.getElementById("wiz-check-" + (i + 1));
        if (next) next.classList.add("active");
      }
      if (status) status.textContent = l[0];
      i++;
      const p = Math.round((i / logs.length) * 100);
      if (bar) bar.style.width = p + "%";
      if (pct) pct.textContent = p + "%";
      const t = setTimeout(tick, 360);
      AV._wizTimers.push(t);
    };
    const t0 = setTimeout(tick, 300);
    AV._wizTimers.push(t0);
  };

  /* ---------------------------------------------------------------------
     Step 4 · result
     --------------------------------------------------------------------- */
  function stepResult(w) {
    const ws = DATA.workspaces.cloudmall;
    const units = ws.profile.units.map(function (u) {
      return '<div class="runit"><div class="ru-k">' + AV.esc(u.id) + '</div><div class="ru-v">' + u.count + ' <small>个工程</small></div><div class="ru-tech">' + AV.esc(u.tech) + "</div></div>";
    }).join("");
    const boards = [
      { icon: "layers", name: "系统架构守护", note: "画像 · 分层 · 漂移" },
      { icon: "link", name: "接口契约", note: "84 个端点 · 3 个变更" },
      { icon: "code", name: "Java 规范", note: "74 分 · 21 条规则" },
      { icon: "code", name: "React 规范", note: "81 分 · 17 条规则" },
      { icon: "book", name: "业务 Wiki", note: "4 条 · 23 处引用" },
      { icon: "comet", name: "工作流", note: "Comet · 8 份 Spec" }
    ].map(function (b) {
      return '<div class="artifact" style="border-bottom:1px dashed var(--line)"><span style="color:var(--rust)">' + AV.icon(b.icon) + '</span><span class="path">' + b.name + '</span><span class="loc">' + b.note + "</span></div>";
    }).join("");

    return '<div class="wh"><div class="eyebrow">IMPORT / 04 · DONE</div><h2>已经看清，确认写入。</h2>' +
        '<p>模型识别出 3 个可分析单元。产物写入项目自己的 <code style="color:var(--amber)">.arcvista/</code>，随 Git 提交，团队共享同一份事实。</p></div>' +
      '<div class="result-hero"><div><div class="rh-k">PROJECT PROFILE</div><h3>多项目组合 · 3 个单元</h3>' +
        '<p>' + AV.esc(ws.profile.summary) + '</p><div class="chips" style="margin-top:8px"><span class="chip sage">Monorepo</span><span class="chip">Spring Cloud</span><span class="chip">React</span><span class="chip">Comet 已检测</span></div></div>' +
        '<div class="confidence"><b>97%</b><span>CONFIDENCE</span></div></div>' +
      '<div class="result-units">' + units + "</div>" +
      '<div class="result-lower">' +
        '<div class="result-block"><div class="rb-head"><span>推荐看板</span><span>6 个</span></div>' + boards + "</div>" +
        '<div class="result-block"><div class="rb-head"><span>写入 .arcvista/</span><span>14 个产物</span></div>' +
          '<div class="artifact-tree"><span class="dir">.arcvista/</span><br><span class="ind">├─</span> <span class="f">profile.json</span><br><span class="ind">├─</span> <span class="f">modules.json</span><br><span class="ind">├─</span> <span class="f">endpoints.json</span><br><span class="ind">├─</span> <span class="dir">conventions/</span> <span class="f">java.md · react.md</span><br><span class="ind">├─</span> <span class="dir">wiki/</span> <span class="f">4 条</span><br><span class="ind">└─</span> <span class="f">workflow.json</span></div>' +
          '<div class="commit-row" data-action="wizard-commit"><span class="checkbox ' + (w.commit ? "on" : "") + '">' + AV.icon("check") + '</span><span><b style="color:var(--ink-2);font-weight:500">生成 Git 提交</b><br><span style="font:8.5px var(--mono);color:var(--faint)">chore(arcvista): snapshot #18</span></span></div>' +
        "</div>" +
      "</div>" +
      wfoot("路径：" + AV.esc(w.selected ? w.selected.path : "/实验室/cloud-mall") + " · 只读分析", '<button class="btn" data-action="wizard-back">重新选择</button><button class="btn primary" data-action="wizard-finish">进入项目看板' + AV.icon("arrowRight") + "</button>");
  }

  /* ---------------------------------------------------------------------
     Actions
     --------------------------------------------------------------------- */
  Object.assign(AV.actions, {
    "close-wizard": function () {
      AV.clearWizardTimers();
      AV.state.wizard = null;
      AV.closeOverlay();
    },
    "wizard-source": function (el) {
      AV.state.wizard.source = el.dataset.source;
      AV.refreshWizard();
      if (el.dataset.source !== "local") AV.toast("原型只演示本地目录", "Git 与批量导入会在真实插件中开放。", "warn");
    },
    "wizard-browse": function () {
      const d = DATA.recentDirs[0];
      AV.state.wizard.selected = { path: d.path, name: d.name };
      AV.refreshWizard();
    },
    "wizard-pick": function (el) {
      AV.state.wizard.selected = { path: el.dataset.path, name: el.dataset.name };
      AV.refreshWizard();
    },
    "wizard-clear": function () {
      AV.state.wizard.selected = null;
      AV.refreshWizard();
    },
    "wizard-next": function () {
      const w = AV.state.wizard;
      if (!w.selected) { AV.toast("先选一个目录", "可以直接选最近的 cloud-mall。", "warn"); return; }
      w.step = 2;
      AV.refreshWizard();
      AV.startScan();
    },
    "wizard-back": function () {
      AV.clearWizardTimers();
      AV.state.wizard.step = 1;
      AV.refreshWizard();
    },
    "wizard-commit": function () {
      AV.state.wizard.commit = !AV.state.wizard.commit;
      AV.refreshWizard();
    },
    "wizard-finish": function () {
      const w = AV.state.wizard;
      const sysId = w && w.selected && w.selected.name === "cloud-mall" ? "cloudmall" : "cloudmall";
      AV.clearWizardTimers();
      AV.state.wizard = null;
      AV.closeOverlay();
      AV.openSystem(sysId);
      setTimeout(function () {
        AV.toast("快照 #18 已就绪", "14 个产物已写入 .arcvista/，并生成 chore 提交。", "ok");
      }, 300);
    },
    "toast-git-source": function () { AV.toast("Git 导入", "原型暂未连接真实远端；真实插件会先 clone 到工作区再分析。", "warn"); },
    "toast-batch": function () { AV.toast("批量导入", "会逐个分析并合并组合视图；原型演示单个项目。", "warn"); }
  });
})();
