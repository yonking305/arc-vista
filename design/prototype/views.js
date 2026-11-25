/* ArcVista v2 · overview, systems, market, sync, settings + plugin drawer */
(function () {
  const DATA = window.DATA;
  const AV = window.AV;
  AV.views = AV.views || {};
  AV.actions = AV.actions || {};

  const totalReqs = DATA.requirements.length;
  const totalRisk = DATA.systems.reduce((a, s) => a + s.risk, 0);
  const avgCoverage = Math.round(DATA.systems.reduce((a, s) => a + s.coverage, 0) / DATA.systems.length);
  const updatedToday = 3;
  const missingPlugins = () => DATA.plugins.filter((p) => AV.pluginState(p.id) === "missing");

  /* =====================================================================
     OVERVIEW
     ===================================================================== */
  AV.views.overview = function () {
    const counts = AV.stageCounts();
    const maxStage = Math.max.apply(null, Object.values(counts));
    const filter = AV.state.filters.systems;
    const visible = DATA.systems.filter((s) => filter === "all" || s.status === "risk" || s.status === "warn");
    const attention = DATA.systems.filter((s) => s.status === "risk" || s.status === "warn");

    const kpis = [
      { idx: "01", label: "已接入项目", value: DATA.systems.length, unit: "个", note: "<b>2</b> 个已生成本地快照 · <b>4</b> 个仅有元数据", delta: "+1", spark: [4, 4, 5, 5, 5, 6, 6] },
      { idx: "02", label: "在途需求", value: totalReqs, unit: "个", note: "<b class=\"up\">3</b> 个今天更新 · 2 个阻塞", delta: "+2", spark: [7, 8, 9, 10, 11, 11, 12] },
      { idx: "03", label: "架构风险", value: totalRisk, unit: "项", note: "<b>2</b> 项高优 · 集中在供应链中台", delta: "−1", warn: true, spark: [5, 5, 4, 4, 3, 3, 3] },
      { idx: "04", label: "能力覆盖", value: avgCoverage, unit: "%", note: "<b>3</b> 个插件待接入 · 4 个系统未全覆盖", delta: "+6%", spark: [58, 60, 63, 66, 68, 69, avgCoverage] }
    ];

    const systemRows = visible.map((s) => {
      const owner = AV.person(s.owner);
      const on = Math.round(s.coverage / 10);
      const bars = Array.from({ length: 10 }, (_, i) => '<i class="' + (i < on ? (s.coverage < 60 ? "hot" : "on") : "") + '"></i>').join("");
      return '<div class="sys-row" data-action="open-system" data-id="' + s.id + '" role="button" tabindex="0">' +
        '<div class="sys-ident">' + AV.statusDot(s.status) +
          '<div style="min-width:0"><div class="sys-name">' + AV.esc(s.name) + '</div><div class="sys-sub">' + AV.esc(s.kindEn) + " · " + (s.mode === "meta" ? "REMOTE META" : "SNAPSHOT " + s.snapshot) + "</div></div>" +
        "</div>" +
        '<div class="sys-owner">' + AV.avatar(s.owner) + "<span>" + AV.esc(owner.name) + "</span></div>" +
        '<div class="sys-stack">' + s.stack.map((t) => '<span class="chip">' + AV.esc(t) + "</span>").join("") + "</div>" +
        '<div class="cov"><div class="cov-bars">' + bars + '</div><span class="cov-num">' + s.coverage + "%</span></div>" +
        '<div class="risk-cell"><span class="risk-n ' + (s.risk ? "hot" : "") + '">' + s.risk + '</span><span class="risk-unit">项</span></div>' +
        '<div class="req-cell"><span class="req-n">' + s.reqCount + '</span><span class="req-unit">个</span></div>' +
        '<div class="sync-cell"><b>' + AV.esc(s.snapshot || "远程") + '</b><small>' + AV.esc(s.lastSync) + "</small></div>" +
        '<span class="sys-arrow">' + AV.icon("arrowUpRight") + "</span>" +
      "</div>";
    }).join("");

    const activities = DATA.activity.map((a) => {
      const s = AV.sys(a.system);
      return '<div class="act-item"><span class="act-time">' + a.time + '</span><span class="act-rail"><i class="act-dot ' + a.kind + '"></i></span><div class="act-text">' + AV.esc(a.text) + '<span class="sys">' + AV.esc(s ? s.short : "") + "</span></div></div>";
    });

    return '' +
    '<div class="page-head reveal">' +
      '<div>' +
        '<div class="eyebrow">PROJECTS <span class="idx">/ ' + DATA.systems.length + " CONNECTED · " + DATA.meta.today + '</span></div>' +
        '<h1 class="page-title">所有项目，<em>一眼看清</em>。</h1>' +
        '<p class="lead">这里是所有项目的总看板。选一个项目进入详情，查看系统画像、接口、规范、Wiki 与工作流；<b>版本可切换、可对比</b>。代码留在本机，平台只同步元数据。</p>' +
      "</div>" +
    "</div>" +

    '<div class="kpis reveal" style="--i:1">' + kpis.map((k) =>
      '<div class="kpi"><span class="idx">' + k.idx + '</span><div class="kpi-label">' + k.label + '</div>' +
      '<div class="kpi-value">' + k.value + "<small>" + k.unit + '</small><span class="delta ' + (k.warn ? "warn" : "") + '">' + k.delta + "</span></div>" +
      '<div class="kpi-note">' + k.note + "</div></div>"
    ).join("") + "</div>" +

    '<div class="overview-grid reveal" style="--i:2">' +
      '<section class="panel">' +
        '<div class="panel-head"><div class="panel-title">' + AV.icon("stack") + '项目矩阵<span class="sub">/ ALL PROJECTS</span></div>' +
          '<div class="panel-tools"><div class="seg"><button class="' + (filter === "all" ? "on" : "") + '" data-action="filter-systems" data-filter="all">全部 ' + DATA.systems.length + '</button><button class="' + (filter === "attention" ? "on" : "") + '" data-action="filter-systems" data-filter="attention">需关注 ' + attention.length + "</button></div></div>" +
        "</div>" +
        '<div class="sys-table-head"><span>项目</span><span>负责人</span><span>技术栈</span><span>能力覆盖</span><span>风险</span><span>需求</span><span>版本 / 同步</span><span></span></div>' +
        '<div class="sys-table">' + systemRows + "</div>" +
        '<div class="panel-foot"><span>6 个项目 · 2 个已生成本地快照</span><span class="faint" style="font-family:var(--mono);font-size:8.5px">单击项目进入详情 · 右上角添加项目</span></div>' +
      "</section>" +

      '<aside class="overview-rail">' +
        '<section class="panel">' +
          '<div class="panel-head"><div class="panel-title">' + AV.icon("activity") + '交付流<span class="sub">/ DELIVERY</span></div><span class="tag">LIVE</span></div>' +
          '<div class="panel-body"><div class="pipeline">' + DATA.stages.map((stage, i) => {
            const n = counts[stage] || 0;
            const w = Math.round((n / maxStage) * 100);
            const cls = i < 2 ? "" : i < 4 ? "" : "sage";
            return '<div class="stage-row"><span class="stage-name">' + stage + '</span><div class="stage-bar"><i class="' + cls + '" style="width:' + Math.max(8, w) + '%"></i></div><span class="stage-n">' + n + "</span></div>";
          }).join("") + '</div><div class="pipeline-foot"><span>12 个在途 · 3 个今日更新</span><span class="link" data-action="open-requirements">明细' + AV.icon("arrowRight") + "</span></div></div>" +
        "</section>" +
        '<section class="panel">' +
          '<div class="panel-head"><div class="panel-title">' + AV.icon("clock") + '最近活动<span class="sub">/ SIGNAL</span></div><span class="dot ok live"></span></div>' +
          '<div class="panel-body" style="padding-top:8px;padding-bottom:10px"><div class="activity">' + activities.slice(0, 6).join("") + "</div></div>" +
        "</section>" +
        '<section class="panel"><div class="panel-body" style="padding:15px 18px">' +
          '<div class="tag" style="color:var(--rust)">' + AV.icon("lock") + 'PRIVACY BY DEFAULT</div>' +
          '<p style="font-size:10.5px;color:var(--muted);line-height:1.65;margin-top:7px">源码、文件内容、提交历史都不离开这台机器。同步中心只推送<strong style="color:var(--ink-2);font-weight:500">系统摘要、需求进度与能力覆盖</strong>。</p>' +
        "</div></section>" +
      "</aside>" +
    "</div>" +

    '<div class="attention-head reveal" style="--i:3"><div><div class="eyebrow">NEEDS ATTENTION</div><h2 style="margin-top:8px">需要你看一眼</h2></div><p>按影响面排序 · 已排除演示噪声</p></div>' +
    '<div class="attention reveal" style="--i:4">' +
      '<article class="attn"><div class="attn-tag"><span class="n">01</span> ARCH DRIFT</div><h3>CloudMall 出现 2 处跨库直连</h3><p>订单服务绕过商品服务读取 SKU 表，快照 #18 新增；同时支付回调绕过了订单状态机。</p><span class="link" data-action="open-system" data-id="cloudmall">查看漂移' + AV.icon("arrowRight") + "</span></article>" +
      '<article class="attn"><div class="attn-tag"><span class="n">02</span> CAPABILITY GAP</div><h3>龟车雷达还没接工作流</h3><p>Comet 尚未在本项目启用，2 个在途需求的进度只能靠手工更新；启用后 Spec 与需求会自动对齐。</p><span class="link" data-action="open-workspace-tab" data-id="turtle" data-tab="workflow">查看工作流' + AV.icon("arrowRight") + "</span></article>" +
      '<article class="attn"><div class="attn-tag"><span class="n">03</span> SYNC STALL</div><h3>会员中心已 2 天未同步</h3><p>最后推送停在 11 月 23 日，疑似本机 token 过期；该系统的架构摘要可能已经过时。</p><span class="link" data-action="go" data-route="sync">检查同步' + AV.icon("arrowRight") + "</span></article>" +
    "</div>";
  };

  /* =====================================================================
     SYSTEMS LIBRARY
     ===================================================================== */
  AV.views.systems = function () {
    const cards = DATA.systems.map((s) => {
      const owner = AV.person(s.owner);
      const full = s.mode === "full";
      return '<article class="panel sys-card reveal">' +
        '<div class="panel-body">' +
          '<div class="row between" style="align-items:flex-start"><div class="row gap8">' + AV.statusDot(s.status) + '<span class="tag">' + AV.esc(s.kindEn) + "</span></div>" +
            '<span class="chip ' + (full ? "sage" : "") + '">' + (full ? "本地快照" : "远程元数据") + "</span></div>" +
          '<h3 class="sc-name" data-action="open-system" data-id="' + s.id + '">' + AV.esc(s.name) + "</h3>" +
          '<p class="sc-tag">' + AV.esc(s.tagline) + "</p>" +
          '<div class="chips" style="margin:10px 0 14px">' + s.stack.map((t) => '<span class="chip">' + AV.esc(t) + "</span>").join("") + "</div>" +
          '<div class="sc-stats">' +
            '<div><b>' + s.health + '</b><span>健康度</span></div>' +
            '<div><b>' + s.coverage + '%</b><span>能力覆盖</span></div>' +
            '<div><b style="color:' + (s.risk ? "var(--danger)" : "var(--ink)") + '">' + s.risk + '</b><span>架构风险</span></div>' +
            '<div><b>' + s.reqCount + '</b><span>在途需求</span></div>' +
          "</div>" +
          '<div class="sc-foot"><div class="row gap8">' + AV.avatar(s.owner, "sm") + '<span class="faint" style="font-size:9.5px">' + AV.esc(owner.name) + " · " + AV.esc(s.lastSync) + '同步</span></div>' +
            '<button class="btn sm" data-action="open-system" data-id="' + s.id + '">' + (full ? "打开工作台" : "查看摘要") + AV.icon("arrowUpRight") + "</button></div>" +
        "</div></article>";
    }).join("");

    return '<div class="page-head reveal"><div><div class="eyebrow">SYSTEMS <span class="idx">/ ' + DATA.systems.length + " CONNECTED</span></div>" +
      '<h1 class="page-title">系统库，<em>一张一张档案卡</em>。</h1>' +
      '<p class="lead">已接入的每个系统都有独立档案：本地快照可下钻到模块与接口，远程系统只展示管理者需要的摘要。</p></div>' +
      '<div class="head-actions"><button class="btn" data-action="go" data-route="overview">' + AV.icon("grid") + '组合视图</button><button class="btn primary" data-action="open-import">' + AV.icon("plus") + '导入项目</button></div></div>' +
      '<div class="sys-card-grid">' + cards + "</div>";
  };

  /* =====================================================================
     MARKET
     ===================================================================== */
  AV.views.market = function () {
    const filter = AV.state.filters.market;
    const list = DATA.plugins.filter((p) => {
      if (filter === "all") return true;
      if (filter === "installed") return AV.pluginState(p.id) === "installed";
      if (filter === "missing") return AV.pluginState(p.id) === "missing";
      return p.category === filter;
    });
    const catCount = (f) => DATA.plugins.filter((p) => f === "all" ? true : f === "installed" ? AV.pluginState(p.id) === "installed" : f === "missing" ? AV.pluginState(p.id) === "missing" : p.category === f).length;

    const cards = list.map((p) => {
      const state = AV.pluginState(p.id);
      return '<article class="plugin-card ' + state + ' reveal">' +
        '<div class="plugin-top"><div class="plugin-glyph">' + AV.icon(p.icon) + "</div>" +
          '<div class="plugin-title"><b>' + AV.esc(p.name) + "</b><span>" + AV.esc(p.en) + " · " + AV.esc(p.category) + "</span></div>" +
          '<span class="plugin-ver">v' + p.version + "</span></div>" +
        '<p class="plugin-desc">' + AV.esc(p.summary) + "</p>" +
        '<div class="plugin-provides">' + p.provides.map((x) => '<span class="chip">' + AV.esc(x) + "</span>").join("") + "</div>" +
        '<div class="plugin-foot"><div><div class="plugin-state ' + state + '">' + (state === "installed" ? "已启用" : state === "connected" ? "已连接" : "未安装") + '</div><div class="plugin-size">' + AV.esc(p.size) + " · " + AV.esc(p.requires) + "</div></div>" +
          '<button class="btn sm ' + (state === "missing" ? "primary" : "") + '" data-action="open-plugin" data-id="' + p.id + '">' + (state === "missing" ? "安装" : "配置") + "</button>" +
        "</div></article>";
    }).join("");

    return '<div class="page-head reveal"><div><div class="eyebrow">PLUGINS <span class="idx">/ 10 AVAILABLE</span></div>' +
      '<h1 class="page-title">插件，就是系统的<em>能力</em>。</h1>' +
      '<p class="lead">插件可插拔、可升级。系统画像、接口清单、规范、业务 Wiki、工作流都由插件提供；没装的能力，项目看板会明确告诉你缺什么、为什么需要。</p></div>' +
      '<div class="head-actions"><button class="btn" data-action="scroll-offline">' + AV.icon("download") + '离线安装</button><button class="btn" data-action="go" data-route="settings">' + AV.icon("arrowLeft") + '返回设置</button></div></div>' +
      '<div class="market-filters">' +
        '<button class="' + (filter === "all" ? "on" : "") + '" data-action="filter-market" data-filter="all">全部 ' + catCount("all") + "</button>" +
        '<button class="' + (filter === "installed" ? "on" : "") + '" data-action="filter-market" data-filter="installed">已启用 ' + catCount("installed") + "</button>" +
        '<button class="' + (filter === "missing" ? "on" : "") + '" data-action="filter-market" data-filter="missing">待接入 ' + catCount("missing") + "</button>" +
        '<button class="' + (filter === "核心" ? "on" : "") + '" data-action="filter-market" data-filter="核心">核心</button>' +
        '<button class="' + (filter === "分析" ? "on" : "") + '" data-action="filter-market" data-filter="分析">分析</button>' +
        '<button class="' + (filter === "语言" ? "on" : "") + '" data-action="filter-market" data-filter="语言">语言</button>' +
        '<span class="count">LOCAL INSTALL · OFFLINE READY</span>' +
      "</div>" +
      '<div class="market-grid">' + cards + "</div>" +
      '<div class="offline-panel reveal" id="offline">' +
        '<div><div class="eyebrow">AIR-GAPPED</div><h3 style="margin-top:8px">没有外网，也能装。</h3>' +
        '<p>插件包是普通 TGZ。外网机器下载后拷进内网，一条命令注册到当前 DSH profile；不需要 npm registry，也不需要重启整台机器。</p></div>' +
        '<div class="cmds"><code>dsh plugin add ./arcvista-comet-0.4.2.tgz</code><code>dsh plugin add ./arcvista-gitnexus-1.6.0.tgz</code><code style="color:var(--faint)"># 安装后重开 ArcVista 标签页</code></div>' +
      "</div>";
  };

  /* =====================================================================
     SYNC CENTER
     ===================================================================== */
  AV.views.sync = function () {
    const rows = [
      { t: "今天 14:32", s: "CloudMall 云商城", st: "成功", n: "快照 #18 · 14 个字段" },
      { t: "今天 14:07", s: "营销活动平台", st: "成功", n: "需求 · 12 个字段" },
      { t: "今天 13:46", s: "供应链中台", st: "成功", n: "风险 · 2 条" },
      { t: "今天 09:40", s: "会员中心", st: "失败", n: "401 · token expired" },
      { t: "昨天 18:20", s: "龟车雷达", st: "成功", n: "快照 #06 · 9 个字段" },
      { t: "昨天 16:12", s: "客户数据平台", st: "成功", n: "需求 · 4 个字段" }
    ];
    const logRow = (r) => '<div class="sync-log-row"><span class="t">' + r.t + '</span><span class="s">' + AV.esc(r.s) + '</span><span class="st ' + (r.st === "失败" ? "fail" : "") + '">' + r.st + '</span><span class="n">' + AV.esc(r.n) + "</span></div>";

    return '<div class="page-head reveal"><div><div class="eyebrow">REMOTE SYNC <span class="idx">/ 内网平台</span></div>' +
      '<h1 class="page-title">代码不动，<em>进度流动</em>。</h1>' +
      '<p class="lead">这台机器只推送系统摘要、需求阶段与能力覆盖。领导打开平台能看到谁接入了、哪个需求在谁手上、卡在哪一步——但看不到一行源码。</p></div>' +
      '<div class="head-actions"><button class="btn" data-action="open-leader">' + AV.icon("eye") + '管理者视图</button><button class="btn primary" data-action="sync-now">' + AV.icon("refresh") + '立即同步</button></div></div>' +

      '<div class="sync-grid">' +
        '<div style="display:flex;flex-direction:column;gap:18px;min-width:0">' +
          '<section class="panel"><div class="panel-head"><div class="panel-title">' + AV.icon("compass") + '连接<span class="sub">/ CONNECTION</span></div><span class="chip sage">' + AV.icon("check") + " 已连接</span></div>" +
            '<div class="panel-body"><div class="conn-top"><div><div class="conn-url"><span class="dot ok live"></span>https://arcvista.internal.corp/api/v1</div>' +
              '<p style="font-size:10px;color:var(--faint);margin-top:6px">工作区 <b style="color:var(--muted);font-weight:500">实验室</b> · 节点 arcvista-mbp · 增量推送</p></div>' +
              '<button class="btn sm" data-action="toast-config">' + AV.icon("settings") + '端点设置</button></div>' +
              '<div class="conn-meta"><div><span>最近推送</span><b>' + AV.state.sync.last + '</b></div><div><span>系统</span><b>6 个</b></div><div><span>需求</span><b>12 条</b></div><div><span>载荷</span><b>42 KB</b></div><div><span>失败</span><b style="color:var(--danger)">1 次</b></div></div>' +
            "</div></section>" +

          '<section class="panel"><div class="panel-head"><div class="panel-title">' + AV.icon("lock") + '同步范围<span class="sub">/ SCOPE</span></div><span class="tag">只推元数据</span></div>' +
            '<div class="panel-body" style="padding-top:5px;padding-bottom:5px"><div class="scope-list">' +
              scopeRow("需求阶段与进度", "REQ-2411 · 开发 65% · 陈默", true) +
              scopeRow("架构风险摘要", "层级、依赖数量、漂移项", true) +
              scopeRow("能力覆盖与插件状态", "已装 / 未装 / 版本", true) +
              scopeRow("系统负责人", "仅显示姓名与角色", true) +
              scopeRow("源码与文件内容", "永不离开本机", false, true) +
              scopeRow("Git 提交历史", "仅同步快照 commit 短哈希", false, true) +
            "</div></div></section>" +

          '<section class="panel"><div class="panel-head"><div class="panel-title">' + AV.icon("clock") + '同步日志<span class="sub">/ LAST 48H</span></div><span class="tag">6 条记录</span></div>' +
            '<div class="panel-body" style="padding-top:6px;padding-bottom:6px">' + rows.map(logRow).join("") + "</div>" +
            '<div class="panel-foot"><span>失败会在 5 分钟后重试 · 最多 3 次</span><span class="link" data-action="sync-now">立即重试' + AV.icon("refresh") + "</span></div></section>" +
        "</div>" +

        '<aside class="overview-rail">' +
          '<section class="panel"><div class="panel-head"><div class="panel-title">' + AV.icon("compass") + '拓扑</div><span class="tag">LOCAL → CLOUD</span></div>' +
            '<div class="panel-body"><div class="sync-topology">' +
              '<div class="topo-node"><div class="tn-glyph">' + AV.icon("server") + "</div><b>这台机器</b><span>DSH + 源码</span></div>" +
              '<div class="topo-link"></div>' +
              '<div class="topo-node"><div class="tn-glyph">' + AV.icon("lock") + "</div><b>内网平台</b><span>仅元数据</span></div>" +
              '<div class="topo-link"></div>' +
              '<div class="topo-node"><div class="tn-glyph">' + AV.icon("eye") + "</div><b>领导视图</b><span>组合看板</span></div>" +
            "</div>" +
            '<div class="leader-preview" style="margin-top:14px"><div class="lp-head"><span>领导视图 · 预览</span><span>实时</span></div>' +
              '<div class="lp-row">已接入系统<b>6 / 6</b></div><div class="lp-row">在途需求<b>12</b></div><div class="lp-row">高优风险<b style="color:var(--danger)">3</b></div><div class="lp-row">本周新接入<b>1</b></div>' +
            "</div></div></section>" +

          '<section class="panel"><div class="panel-head"><div class="panel-title">' + AV.icon("shield") + '边界</div></div>' +
            '<div class="panel-body"><p style="font-size:10.5px;color:var(--muted);line-height:1.7">同步服务不接收文件、不接收代码、不接收提交信息正文。载荷只包含白名单字段，可用 <code style="color:var(--amber)">.arcvista/sync-policy.json</code> 收紧。</p>' +
            '<div class="chips" style="margin-top:12px"><span class="chip">SOC 2 字段白名单</span><span class="chip">TLS 1.3</span><span class="chip">Token 可撤销</span></div>' +
            '<button class="btn sm" style="margin-top:14px" data-action="toast-config">查看同步策略' + AV.icon("arrowUpRight") + "</button></div></section>" +
        "</aside>" +
      "</div>";
  };

  function scopeRow(name, desc, on, locked) {
    return '<div class="scope-row"><div><div class="s-name">' + name + '</div><div class="s-desc">' + desc + '</div></div><div class="switch ' + (on ? "on " : "") + (locked ? "locked" : "") + '" data-action="' + (locked ? "toast-locked" : "toggle-scope") + '" role="switch" aria-checked="' + on + '"></div></div>';
  }

  /* =====================================================================
     SETTINGS
     ===================================================================== */
  AV.views.settings = function () {
    const row = (title, desc, val, action) =>
      '<div class="setting-row"><div class="sr-main"><b>' + title + "</b><span>" + desc + "</span></div>" + (action || '<span class="sr-val">' + val + "</span>") + "</div>";
    return '<div class="page-head reveal"><div><div class="eyebrow">SETTINGS <span class="idx">/ LOCAL</span></div><h1 class="page-title">设置，<em>都在这台机器上</em>。</h1>' +
      '<p class="lead">模型走 DSH 当前选择；分析产物跟着项目 Git；主题跟随 DSH 的浅色 / 深色模式，也可以手动锁定。</p></div></div>' +
      '<div class="settings-grid">' +
        '<div style="display:flex;flex-direction:column;gap:18px">' +
          '<section class="panel"><div class="panel-head"><div class="panel-title">' + AV.icon("plug") + '插件管理</div><span class="tag">' + (DATA.plugins.filter((p) => AV.pluginState(p.id) === "missing").length) + ' 个待接入</span></div><div class="panel-body" style="padding-top:4px;padding-bottom:4px">' +
            row("已启用插件", "系统画像、接口、规范、Wiki、工作流等能力按项目启用。", "", '<button class="btn sm" data-action="go" data-route="market">打开插件管理' + AV.icon("arrowRight") + "</button>") +
            row("升级策略", "插件可独立升级，升级后下一次分析自动使用新规则。", "手动") +
            row("离线安装", "内网使用 TGZ，不依赖 npm registry。", "支持") +
          "</div></section>" +
          '<section class="panel"><div class="panel-head"><div class="panel-title">' + AV.icon("sparkle") + '分析与模型</div><span class="tag">DSH NATIVE</span></div><div class="panel-body" style="padding-top:4px;padding-bottom:4px">' +
            row("默认模型", "使用 DSH 当前默认模型，不在插件里单独配置 Key。", "deepseek-flash") +
            row("分析范围", "默认只读；忽略 node_modules、dist、lockfile。", "只读 · 忽略构建产物") +
            row("产物目录", "每个项目根目录下的 .arcvista/，随 Git 提交。", ".arcvista/") +
            row("自动提交", "分析完成后生成一个 chore 提交。", "", '<div class="switch on" data-action="toggle-switch" role="switch" aria-checked="true"></div>') +
          "</div></section>" +
          '<section class="panel"><div class="panel-head"><div class="panel-title">' + AV.icon("sun") + '界面</div></div><div class="panel-body" style="padding-top:4px;padding-bottom:4px">' +
            row("主题", "夜航 / 日间两套表面，跟随 DSH 或手动。", "", '<button class="btn sm" data-action="toggle-theme">' + AV.icon(AV.state.theme === "night" ? "sun" : "moon") + (AV.state.theme === "night" ? "切换日间" : "切换夜航") + "</button>") +
            row("默认落点", "打开 ArcVista 时先看到的页面。", "所有项目") +
            row("语言", "界面与生成物语言。", "简体中文") +
          "</div></section>" +
          '<section class="panel"><div class="panel-head"><div class="panel-title">' + AV.icon("lock") + '隐私</div></div><div class="panel-body" style="padding-top:4px;padding-bottom:4px">' +
            row("远程同步", "仅推送白名单元数据，源码不出本机。", "已开启") +
            row("模型调用", "代码片段只在本次请求内使用，不训练、不落盘。", "DSH 托管") +
            row("日志", "保留 7 天，可随时清空。", "7 天") +
          "</div></section>" +
        "</div>" +
        '<aside class="overview-rail">' +
          '<section class="panel"><div class="panel-body" style="padding:18px"><div class="tag" style="color:var(--rust)">' + AV.icon("aperture") + 'ARCVISTA 1.0.0</div>' +
            '<p style="font-size:10.5px;color:var(--muted);line-height:1.7;margin-top:8px">本地优先的系统观测台。插件在 DSH 内运行，平台汇集元数据。</p>' +
            '<div class="stat-row" style="margin-top:12px"><span class="k">工作区</span><span class="v">实验室</span></div>' +
            '<div class="stat-row"><span class="k">数据目录</span><span class="v">~/.dsh/arcvista</span></div>' +
            '<div class="stat-row"><span class="k">快照</span><span class="v">18 份</span></div>' +
            '<div class="stat-row"><span class="k">插件</span><span class="v">7 已装 · 3 待装</span></div>' +
          "</div></section>" +
          '<section class="panel"><div class="panel-head"><div class="panel-title">' + AV.icon("terminal") + '诊断</div></div><div class="panel-body">' +
            '<div class="code-block">arcvista doctor\n✓ DSH host 0.3.0\n✓ .arcvista writable\n✓ git hooks\n✓ sync token (expires 12d)</div>' +
            '<button class="btn sm" style="margin-top:12px" data-action="toast-doctor">重新检查</button></div></section>' +
        "</aside>" +
      "</div>";
  };

  /* =====================================================================
     PLUGIN DRAWER + install simulation
     ===================================================================== */
  AV.openPluginDrawer = function (id) {
    const p = AV.plugin(id);
    if (!p) return;
    const state = AV.pluginState(id);
    const scopeNote = id === "comet" && AV.state.route === "workspace" && AV.state.systemId === "turtle"
      ? "当前系统：龟车雷达。安装后重新分析，工作流产物会自动出现在看板。"
      : "安装到当前 DSH profile，所有本地项目都可使用。";

    const body = state === "missing" ? missingBody(p, scopeNote) : installedBody(p);
    AV.openDrawer(
      '<div class="drawer-head">' +
        '<div class="dh-kicker">' + AV.icon(p.icon) + " CAPABILITY · " + AV.esc(p.category) + "</div>" +
        "<h3>" + AV.esc(p.name) + "</h3>" +
        '<div class="dh-sub">' + AV.esc(p.en) + " · v" + p.version + " · " + AV.esc(p.size) + "</div>" +
        '<button class="icon-btn drawer-close" data-action="close-overlay" aria-label="关闭">' + AV.icon("close") + "</button>" +
      "</div>" +
      '<div class="drawer-body" id="plugin-drawer-body">' + body + "</div>" +
      '<div class="drawer-foot" id="plugin-drawer-foot">' +
        (state === "missing"
          ? '<button class="btn" data-action="close-overlay">稍后</button><button class="btn primary" data-action="install-plugin" data-id="' + p.id + '">' + AV.icon("download") + "安装到本机</button>"
          : '<button class="btn" data-action="close-overlay">关闭</button><button class="btn primary" data-action="toast-configured">查看配置</button>') +
      "</div>"
    );
  };

  function missingBody(p, scopeNote) {
    return '<div class="drawer-section"><div class="ds-label">它能做什么</div><p>' + AV.esc(p.summary) + "</p>" +
      '<div class="chips" style="margin-top:10px">' + p.provides.map((x) => '<span class="chip accent">' + AV.esc(x) + "</span>").join("") + "</div></div>" +
      '<div class="drawer-section"><div class="ds-label">为什么现在需要它</div><div class="callout" style="margin:0">' +
        (p.installNote || "装上之后，这个系统的看板会多出一组可下钻的分析维度。") + "</div></div>" +
      '<div class="drawer-section"><div class="ds-label">安装信息</div>' +
        '<div class="stat-row"><span class="k">版本</span><span class="v">v' + p.version + "</span></div>" +
        '<div class="stat-row"><span class="k">依赖</span><span class="v">' + AV.esc(p.requires) + "</span></div>" +
        '<div class="stat-row"><span class="k">包大小</span><span class="v">' + AV.esc(p.size) + "</span></div>" +
        '<div class="stat-row"><span class="k">安装源</span><span class="v">本地 TGZ / npm</span></div>' +
        '<p style="font-size:9.5px;color:var(--faint);margin-top:10px;line-height:1.6">' + AV.esc(scopeNote) + "</p></div>" +
      '<div class="drawer-section"><div class="ds-label">安装过程</div>' +
        '<div class="install-steps-list" id="install-steps">' +
          '<div class="is"><span class="b"></span>解包并校验 SHA-256</div>' +
          '<div class="is"><span class="b"></span>注册到 DSH profile</div>' +
          '<div class="is"><span class="b"></span>索引项目 · 生成首批产物</div>' +
        "</div>" +
        '<div class="install-progress" style="margin-top:10px"><i id="install-bar"></i></div>' +
        '<div class="progress-meta" style="margin-top:6px"><span id="install-status">等待开始</span><span id="install-pct">0%</span></div>' +
      "</div>" +
      '<div class="drawer-section"><div class="ds-label">权限</div><div class="perms">' +
        '<div class="perm">' + AV.icon("check") + "读取本地项目文件（只读）</div>" +
        '<div class="perm">' + AV.icon("check") + "调用 DSH 当前模型</div>" +
        '<div class="perm">' + AV.icon("check") + "写入项目 .arcvista/ 目录</div>" +
      "</div></div>";
  }

  function installedBody(p) {
    return '<div class="drawer-section"><div class="ds-label">已启用</div><p>' + AV.esc(p.summary) + "</p>" +
      '<div class="chips" style="margin-top:10px">' + p.provides.map((x) => '<span class="chip sage">' + AV.esc(x) + "</span>").join("") + "</div></div>" +
      '<div class="drawer-section"><div class="ds-label">运行状态</div>' +
        '<div class="stat-row"><span class="k">版本</span><span class="v">v' + p.version + "</span></div>" +
        '<div class="stat-row"><span class="k">作用范围</span><span class="v">当前工作区 · 6 个系统</span></div>' +
        '<div class="stat-row"><span class="k">最近调用</span><span class="v">今天 14:32</span></div>' +
        '<div class="stat-row"><span class="k">状态</span><span class="v" style="color:var(--sage)">● 正常</span></div></div>' +
      '<div class="drawer-section"><div class="ds-label">配置</div>' +
        '<div class="install-box"><div class="ib-top"><b>自动运行</b><span class="switch on" data-action="toggle-switch"></span></div><div class="ib-hint">每次导入项目或重新分析时自动执行。</div></div>' +
        '<div class="install-box" style="margin-top:8px"><div class="ib-top"><b>忽略路径</b><span class="faint">node_modules / dist</span></div><div class="ib-hint">在项目根目录的 .arcvistaignore 中可自定义。</div></div></div>' +
      '<div class="drawer-section"><div class="ds-label">离线安装包</div><div class="code-block">arcvista plugin pack ' + p.id + "\n# → dist/" + p.id + "-" + p.version + ".tgz</div></div>";
  }

  AV.installPlugin = function (id) {
    const plugin = AV.plugin(id);
    const bar = document.getElementById("install-bar");
    const pct = document.getElementById("install-pct");
    const status = document.getElementById("install-status");
    const steps = document.querySelectorAll("#install-steps .is");
    const foot = document.getElementById("plugin-drawer-foot");
    if (!bar) return;
    foot.innerHTML = '<button class="btn" disabled>安装中…</button>';
    steps.forEach((s) => s.classList.remove("active", "done"));
    status.textContent = "准备工作目录";
    let progress = 0;
    const timer = setInterval(function () {
      progress = Math.min(100, progress + 7 + Math.random() * 9);
      bar.style.width = progress + "%";
      if (pct) pct.textContent = Math.round(progress) + "%";
      const step = progress < 30 ? 0 : progress < 62 ? 1 : 2;
      steps.forEach((s, i) => {
        s.classList.toggle("done", i < step);
        s.classList.toggle("active", i === step);
      });
      if (status) status.textContent = ["校验包完整性", "注册到 DSH profile", "索引项目 · 生成首批产物"][step];
      if (progress >= 100) {
        clearInterval(timer);
        AV.state.installed[id] = true;
        if (id === "comet" && AV.state.systemId) AV.state.wfInstalled[AV.state.systemId] = true;
        steps.forEach((s) => { s.classList.add("done"); s.classList.remove("active"); });
        if (status) status.textContent = "安装完成";
        if (document.body.contains(bar)) AV.openPluginDrawer(id);
        AV.toast("已安装 " + plugin.name, id === "comet" ? "重新分析项目后，SDD 产物会出现在工作流看板。" : "新能力已加入当前 profile。", "ok");
        AV.render();
      }
    }, 220);
  };

  /* =====================================================================
     ACTIONS
     ===================================================================== */
  Object.assign(AV.actions, {
    "go": function (el) {
      AV.go(el.dataset.route);
    },
    "open-system": function (el) {
      AV.openSystem(el.dataset.id);
    },
    "open-import": function () {
      AV.openWizard();
    },
    "toggle-theme": function () {
      AV.toggleTheme();
    },
    "close-overlay": function () {
      AV.closeOverlay();
    },
    "toggle-menu": function () {
      document.getElementById("sidebar").classList.toggle("open");
    },
    "filter-systems": function (el) {
      AV.state.filters.systems = el.dataset.filter;
      AV.render();
    },
    "filter-market": function (el) {
      AV.state.filters.market = el.dataset.filter;
      AV.render();
    },
    "open-plugin": function (el) {
      AV.openPluginDrawer(el.dataset.id);
    },
    "install-plugin": function (el) {
      AV.installPlugin(el.dataset.id);
    },
    "sync-now": function () {
      if (AV.state.sync.running) return;
      AV.state.sync.running = true;
      AV.toast("正在推送元数据", "6 个系统 · 未包含任何源码", "ok");
      setTimeout(function () {
        AV.state.sync.running = false;
        AV.state.sync.last = "刚刚";
        AV.render();
        AV.toast("同步完成", "42 KB 元数据已推送 · 1 个失败任务将自动重试", "ok");
      }, 1500);
    },
    "toggle-scope": function (el) {
      el.classList.toggle("on");
      const on = el.classList.contains("on");
      el.setAttribute("aria-checked", String(on));
      AV.toast(on ? "已加入同步范围" : "已移出同步范围", on ? "下一次推送生效。" : "下一次推送不再包含该字段。", on ? "ok" : "warn");
    },
    "toggle-switch": function (el) {
      el.classList.toggle("on");
      el.setAttribute("aria-checked", String(el.classList.contains("on")));
    },
    "toast-workspace": function () {
      AV.toast("本地工作区", "实验室 · /Volumes/yonking/project/学习/实验室", "ok");
    },
    "open-profile": function () {
      AV.openDrawer(
        '<div class="drawer-head"><div class="dh-kicker">LOCAL PROFILE</div><h3>' + AV.me.name + '</h3><div class="dh-sub">管理员 · 本地工作区</div><button class="icon-btn drawer-close" data-action="close-overlay">' + AV.icon("close") + "</button></div>" +
        '<div class="drawer-body"><div class="drawer-section"><div class="ds-label">身份</div><div class="row gap12">' + AV.avatar(null, "lg") + '<div><b style="font-size:12px;font-weight:500;color:var(--ink-2)">' + AV.me.name + '</b><div class="faint" style="font-size:9.5px">DSH profile · web</div></div></div></div>' +
        '<div class="drawer-section"><div class="ds-label">工作区</div><div class="code-block">/Volumes/yonking/project/学习/实验室</div></div>' +
        '<div class="drawer-section"><div class="ds-label">主题</div><button class="btn" data-action="toggle-theme">' + AV.icon("sun") + "切换夜航 / 日间</button></div></div>" +
        '<div class="drawer-foot"><button class="btn" data-action="close-overlay">关闭</button><button class="btn primary" data-action="go" data-route="settings">设置</button></div>'
      );
    },
    "open-requirements": function () {
      const rows = DATA.requirements.map(function (r) {
        const s = AV.sys(r.system);
        return '<div class="req-item"><span class="req-id">' + r.id + '</span><div class="req-main"><b>' + AV.esc(r.title) + '</b><span>' + AV.esc(s ? s.short : "") + " · " + r.stage + " · " + AV.person(r.owner).name + "</span></div>" +
          AV.avatar(r.owner, "sm") +
          '<div class="req-progress"><i class="' + (r.stage === "上线" ? "done" : "") + '" style="width:' + r.progress + '%"></i></div><span class="req-pct">' + r.progress + "%</span></div>";
      }).join("");
      AV.openDrawer(
        '<div class="drawer-head"><div class="dh-kicker">' + AV.icon("activity") + ' IN-FLIGHT · 12</div><h3>在途需求</h3><div class="dh-sub">按负责人 · 进度 · 阶段 · 平台同步</div><button class="icon-btn drawer-close" data-action="close-overlay">' + AV.icon("close") + "</button></div>" +
        '<div class="drawer-body"><div class="drawer-section"><div class="ds-label">全部在途</div><div class="req-list">' + rows + "</div></div></div>" +
        '<div class="drawer-foot"><button class="btn" data-action="close-overlay">关闭</button><button class="btn primary" data-action="go" data-route="sync">同步中心</button></div>'
      );
    },
    "open-leader": function () {
      AV.openDrawer(
        '<div class="drawer-head"><div class="dh-kicker">' + AV.icon("eye") + ' LEADER VIEW</div><h3>管理者看到的</h3><div class="dh-sub">只读 · 实时元数据</div><button class="icon-btn drawer-close" data-action="close-overlay">' + AV.icon("close") + "</button></div>" +
        '<div class="drawer-body"><div class="drawer-section"><div class="ds-label">组合摘要</div><div class="kv-grid"><div class="kv-cell"><b>6</b><span>接入系统</span></div><div class="kv-cell"><b>12</b><span>在途需求</span></div><div class="kv-cell"><b style="color:var(--danger)">3</b><span>高优风险</span></div></div></div>' +
        '<div class="drawer-section"><div class="ds-label">正在开发</div>' +
          DATA.requirements.filter((r) => r.stage === "开发").map((r) => '<div class="finding"><span class="fm" style="color:var(--teal)">●</span><span><b style="color:var(--ink-2)">' + r.id + "</b> · " + AV.esc(r.title) + ' <span class="faint">' + AV.esc(AV.person(r.owner).name) + " · " + r.progress + "%</span></span></div>").join("") +
        "</div>" +
        '<div class="drawer-section"><div class="ds-label">同步健康</div><div class="stat-row"><span class="k">6 / 6 系统已连接</span><span class="v" style="color:var(--sage)">正常</span></div><div class="stat-row"><span class="k">1 个系统 2 天未同步</span><span class="v" style="color:var(--danger)">需处理</span></div></div>' +
        '<div class="drawer-section"><div class="ds-label">分享</div><div class="code-block">https://arcvista.internal.corp/view/portfolio/lab</div><button class="btn sm" style="margin-top:10px" data-action="toast-copy">复制只读链接</button></div></div>' +
        '<div class="drawer-foot"><button class="btn" data-action="close-overlay">关闭</button><button class="btn primary" data-action="toast-copy">复制链接</button></div>'
      );
    },
    "scroll-offline": function () {
      const el = document.getElementById("offline");
      if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    },
    "toast-config": function () { AV.toast("配置项为原型占位", "真实插件会在这里打开端点、Token 与策略配置。", "warn"); },
    "toast-locked": function () { AV.toast("这个字段不同步", "源码、文件内容与提交正文永远留在本机。", "warn"); },
    "toast-copy": function () { AV.toast("已复制", "只读链接已写入剪贴板（原型模拟）。", "ok"); },
    "toast-configured": function () { AV.toast("配置已保存", "原型未持久化，真实插件会写入 profile。", "ok"); },
    "toast-doctor": function () { AV.toast("检查完成", "4 项全部通过 · sync token 12 天后过期。", "ok"); },
    "toast-copied": function () { AV.toast("已复制命令", "粘贴到终端即可执行。", "ok"); }
  });
})();
