# dsh-arcvista · 插件端

ArcVista 观界在 DSH 内的 Host 插件，独立发布为 npm 包 `dsh-arcvista`。

![项目概览](https://raw.githubusercontent.com/yonking305/arc-vista/main/docs/screenshots/plugin-project-overview.png)

*项目概览 · 健康度、模块、风险、能力覆盖、代码图谱边数、在途需求与架构风险；顶部可切换快照、版本对比与重新分析。*

## 当前能力

- 注册本地项目目录；
- 导入时设置项目类型（混合型 / 纯后端 / 纯前端）与技术标签；DSH 模型根据 README 建议，用户可修改；
- 项目详情页签右侧“模块”管理：按类型默认启用 7 / 7 / 6 个模块，项目内可增删；删除会隐藏页签并跳过对应分析；
- 插件设置页提供只读“项目类型与模块”矩阵，数据来自 `GET /arcvista/api/config`；
- 只读扫描：单元 / 模块 / 接口 / 规范线索 / DDD 线索 / 风险；
- 可选调用 DSH 当前默认模型补充摘要与观察项；
- 写入项目 `.arcvista/` 快照（profile / snapshot / manifest）；
- 生成业务 Wiki：`.arcvista/wiki/*.md` + `index.json`；开启模型分析时对核心条目做中文改写，失败回退确定性内容；
- 新增「影响分析」模块：在 Git 提交图中选择两个 commit 作为基准与目标，基于差异生成影响报告（需求功能点、前后端改动、SQL、接口、风险、实施建议、业务流程变更），无需子插件；
- 实时扫描 Native / Classic / OpenSpec / 自定义工作流产物：`docs/comet/changes`、`docs/comet/archive`、`openspec/changes`、`docs/openspec/changes`、`.comet/changes`，展示 change、阶段、负责人、验收进度、预计结束与归档，不再把 `docs/comet/specs` 当成 change 列表；
- 工作流页内置 SDD/Comet 说明抽屉（含流程图与页面示意），并提供 KPI、Changes Explorer、中间生命周期/产物/验收、右侧任务/Git 与“同步到平台”入口；
- 可选 Git 提交（仅 `commit: true`）；
- 快照完成后由后台的 scoped DSH Agent 通过 Archify 工具（validate → finalize）生成系统架构图（`.arcvista/archify/vNNN/`），记录阶段/耗时/状态并在系统画像中原生渲染；节点下钻同样生成子架构与详情；
- 向平台推送项目、快照与需求元数据（不含源码）；同步时携带清洗后的 workflow change 摘要，平台据此写入 `workflow_changes` 并提供月度指标与 SDD 交付看板。

| 添加项目 | 项目矩阵 |
|---|---|
| ![添加项目](https://raw.githubusercontent.com/yonking305/arc-vista/main/docs/screenshots/plugin-import.png) | ![项目总览](https://raw.githubusercontent.com/yonking305/arc-vista/main/docs/screenshots/plugin-overview.png) |
| 只读识别根清单（`package.json` / `pom.xml` / `go.mod` 等），描述由 README + DSH 模型生成，生成期间可继续手改 | 状态列显示实时进度，失败可直接重试；分析期间自动刷新，并禁止重复分析 / 移除 |

| 工作流视图 | 接口清单 |
|---|---|
| ![工作流视图](https://raw.githubusercontent.com/yonking305/arc-vista/main/docs/screenshots/plugin-workflow.png) | ![接口清单](https://raw.githubusercontent.com/yonking305/arc-vista/main/docs/screenshots/plugin-endpoints.png) |
| 实时 change、阶段、验收、归档，以及内置 SDD / Comet 说明抽屉 | 端点清单：方法、路径、服务、鉴权与影响；点「查看」打开接口影响；没有后端代码的项目会自动隐藏该 Tab |

| 规范 | 业务 Wiki |
|---|---|
| ![规范](https://raw.githubusercontent.com/yonking305/arc-vista/main/docs/screenshots/plugin-conventions.png) | ![业务 Wiki](https://raw.githubusercontent.com/yonking305/arc-vista/main/docs/screenshots/plugin-wiki.png) |
| 按语言给出静态规则得分，展开可看每条规则的判定、证据与建议 | 系统概览、接口地图、领域边界、风险、工作流与各服务说明；模型增强后由 DSH 模型改写 |

### 工作流页面示意

工作流页把 change、阶段、验收、归档和产物收在同一屏；数据来自项目内实时产物，快照只保留轻量摘要。

![工作流页面结构](https://raw.githubusercontent.com/yonking305/arc-vista/main/plugin/docs/workflow-assets/workflow-page-map.svg)

*页面结构 · 五个 KPI、左侧 Changes Explorer、中间生命周期 / 验收 / 检查、右侧产物与运行状态。*

![产物预览抽屉](https://raw.githubusercontent.com/yonking305/arc-vista/main/plugin/docs/workflow-assets/change-drawer-demo.svg)

*产物预览 · 点击关键产物后从右侧打开 Markdown 预览；状态文件只展示元数据。*

## 模块 Agent 架构（设计，待实现）

当前的系统画像已由 Host 后台 job 内的 scoped DSH Agent 完成（Agent 只有一个 Archify 工具）；代码图谱仍由 Host 后台 job 完成；下一版把 7 个模块升级为「项目级 Supervisor + 模块子 agent」。完整设计见 [模块 Agent 架构设计](../docs/superpowers/specs/2026-12-02-arcvista-module-agents-design.md)。

核心决策：

- 每个项目一个常驻/可恢复的 Supervisor root agent；
- 7 个模块各自是 continuable 子 agent，按需创建、复用会话，可单独触发和进入会话追问；
- 模块只写 `.arcvista/runs/<runId>/` 隔离产物，Supervisor 校验后合并快照；
- 模块必须走一次模型 agent；确定性事实由共享工具产生，模型不能改写 `facts`；
- 确定性模块默认 fast 模型，系统画像 / Wiki 等默认 strong 模型；
- 模块数超过容量时启用两级调度：Supervisor → Group Lead → 模块；
- required 模块失败时默认不写快照，用户显式确认后可以提交部分快照；
- 项目移除时删除 Supervisor / Group Lead / 模块会话。

### 总体流程

```text
ArcVista 面板 ─┐
DSH 主 agent ──┴─► Host API / agent tools
                         │
                         ▼
             Project Supervisor（root agent）
                         │ arcvista_run_module
           ┌─────────────┴─────────────┐
           ▼                           ▼
   Module agent × 7           Group Lead（两级模式）
           │                           │
           └─────────────┬─────────────┘
                         ▼
          Shared collectors + read-only tools
                         │
                         ▼
          .arcvista/runs/<runId>/ 隔离结果
                         │
                         ▼
          Supervisor 校验 schema / factsHash / 证据
                         │
                         ▼
          Host Merge Writer → snapshots/vNNN.json
```

### 单模块执行

```text
面板 / DSH 主 agent
  → run_module(project, module)
  → Host 确保 Supervisor（create / resume）
  → Supervisor 调 arcvista_run_module
  → Host 运行共享 collector，写 input.json
  → ctx.subagents.startActivation() 创建或复用模块 agent
  → 模块 agent 调只读工具分析
  → 返回结构化 result.json
  → Supervisor 校验 factsHash 与证据
  → Merge Writer 写快照，或保留产物等待重试
```

### 两级调度

模块数超过 `maxActiveSubagents`（默认 8）时：

```text
Supervisor
├─ discovery lead
│  ├─ 概览
│  ├─ 系统画像
│  └─ 代码图谱
├─ contract lead
│  ├─ 接口清单
│  └─ 规范
└─ knowledge lead
   ├─ 业务 Wiki
   └─ 工作流
```

- Group Lead 也是 DSH 子 agent，只负责组内调度和汇总，不直接写快照；
- 两级模式需要 `maxDepth >= 2`，并相应调大 `maxActiveSubagents`；
- 模块数回到容量以内时可以继续使用扁平调度。

### 核心文件

| 文件 | 作用 | 状态 |
|---|---|---|
| [`index.js`](index.js) | Host 入口、服务注入、注册 agent 工具 | 现有，需扩展 |
| [`client.js`](client.js) | 面板、模块卡片、运行状态、进入会话 | 现有，需扩展 |
| [`lib/http.js`](lib/http.js) | run / status / partial merge / cleanup API | 现有，需扩展 |
| `lib/module-registry.js` | 模块定义、group、schema、merge adapter | 计划新增 |
| `lib/agent-supervisor.js` | 项目 Supervisor 创建/恢复、run 调度 | 计划新增 |
| `lib/module-runner.js` | 模块 agent 创建/复用、结果校验 | 计划新增 |
| `lib/agent-sessions.js` | Supervisor / Group / Module 会话映射与删除 | 计划新增 |
| `lib/module-collectors.js` | 共享确定性采集，复用现有 scanner/endpoints/wiki/comet/graphify | 计划新增 |
| `lib/snapshot-merge.js` | 原子合并、部分快照、失败模块标记 | 计划新增 |
| [`lib/scanner.js`](lib/scanner.js) | 单元 / 模块 / 风险扫描 | 现有 |
| [`lib/endpoints.js`](lib/endpoints.js) | 接口解析与分组 | 现有 |
| [`lib/wiki.js`](lib/wiki.js) | 业务 Wiki 生成 | 现有 |
| [`lib/comet.js`](lib/comet.js) | Comet / OpenSpec 兼容入口，内部委托 `lib/workflow/` | 现有 |
| [`lib/workflow/`](lib/workflow/) | 工作流适配器（Native / Classic / OpenSpec / 自定义）、月度指标、稳定 ID 与详情读取 | 现有 |
| [`lib/graphify.js`](lib/graphify.js) | Graphify 代码图谱 | 现有 |
| [`lib/archify-jobs.js`](lib/archify-jobs.js) | 系统画像后台 job（scoped Agent + Archify 工具） | 现有 |
| [`lib/codegraph-jobs.js`](lib/codegraph-jobs.js) | 旧代码图谱后台 job | 现有，迁移后移除 |
| `skills/arcvista-modules/<id>/SKILL.md` | 每个模块的专属 skill / 提示词 | 计划新增 |
| `tests/module-agents.test.js` | 模块注册、会话复用、合并、部分提交测试 | 计划新增 |

### 产物布局

```text
<project>/.arcvista/
├─ runs/
│  └─ <runId>/
│     ├─ input/<moduleId>.json
│     └─ modules/<moduleId>/
│        ├─ result.json
│        └─ artifacts/...
├─ modules/
│  └─ <moduleId>/vNNN/
└─ snapshots/
   └─ vNNN.json
```

### 成本与限制

- 扁平模式一次全量分析至少 8 次模型回合（Supervisor + 7 模块），两级模式另加 Group Lead 回合；默认模块并发 3；
- 模块 agent 只读源码，写操作只发生在隔离产物目录；
- 部分快照必须由用户显式确认，快照标记 `partial: true` 和缺失模块；
- 会话删除失败时项目仍移除，但返回 `agentCleanupError` 和可重试的 session id。

## 模块与插件纲领

ArcVista 插件端的模块包括：

```text
概览 · 系统画像 · 代码图谱 · 规范 · 业务 Wiki · 业务流程 · 工作流
```

**所有模块需要插件能力时，只能从 ArcVista 生态圈解析已安装插件**，安装根目录为：

```text
~/.dsh/arcvista/packages/<plugin>/<version>/
```

不是从 `plugin/skills`、`plugin/subplugins` 或某个固定源码目录直接读取。`platform/subplugins/` 只作为开发/测试的构建源，不作为生产运行时来源。

模块与插件是多对多关系：

- 一个模块可以依赖多个插件；
- 一个插件可以服务多个模块；
- 插件缺失、版本不兼容或入口缺失时，必须明确报错并引导安装，不静默降级；
- 项目内产物（`.arcvista/`、`graphify-out/`、Comet change 等）只能作为输入，解析和渲染能力必须来自生态圈插件。

### 系统画像的模型工具循环

系统画像的初始架构生成和架构下钻由插件直接驱动模型工具循环，不依赖 Host 的 scoped Agent 工具调度：

- 插件用 `llm.stream` 把系统提示词、事实包和唯一的 `archify` 工具 schema 发给当前模型；
- 模型在流里发起 `archify` 工具调用（`candidate` + `command`：`validate` / `deliver` / `finalize`，下钻另带 `detail`）；
- 插件执行官方 Archify CLI、落盘 `candidate.json`/`architecture.html`/`detail.json`，把紧凑诊断作为 tool result 回填，模型据此继续调用；
- 最多 8 轮，受架构模型总时长约束；只有模型选择里显式指定了 `reasoningEffort` 才传入，否则沿用 DSH/provider 的默认值；
- 如果模型没有完成工具循环，插件回退到扫描事实生成的确定性候选（`source: scan-fallback`），状态保留失败原因；

![系统架构](https://raw.githubusercontent.com/yonking305/arc-vista/main/docs/screenshots/plugin-archify.png)

*系统架构 · 工具条支持缩放、拖动、类型过滤、节点查找与路径追踪；产物路径在画布底部，并可用 Chrome 打开 `architecture.html`。*

| 节点下钻 | 单独生成 / 重跑 |
|---|---|
| ![节点下钻](https://raw.githubusercontent.com/yonking305/arc-vista/main/docs/screenshots/plugin-archify-drilldown.png) | ![单独生成系统架构](https://raw.githubusercontent.com/yonking305/arc-vista/main/docs/screenshots/plugin-architecture-dialog.png) |
| 子架构原地图层替换画布，面包屑为「系统架构 / 子节点 / 更深节点」，任意一级可点击返回 | 选择模型、上下文范围（扫描事实 / 再加源码片段）与自定义提示词，只影响本次生成 |

### 当前依赖表

| 模块 | 当前实际使用 | 生态圈插件 | 现状 |
|---|---|---|---|
| 概览 | 快照、Graphify 边数、Comet/OpenSpec 需求数据、DSH 模型摘要 | 无必需插件；Graphify、Comet、OpenSpec 为可选数据源 | **尚未插件化** |
| 系统画像 | Archify 渲染与校验、DSH 模型生成 | **Archify**（必需） | 已插件化，生态圈优先 |
| 代码图谱 | Graphify 图数据、DSH 模型解读 | **Graphify**（必需） | 已插件化，生态圈优先 |
| 规范 | 核心静态规则 | 无 | **尚未插件化** |
| 业务 Wiki | 核心 Wiki 构建、DSH 模型增强 | 无 | **尚未插件化** |
| 工作流 | 读取项目内 Comet / OpenSpec change 产物 | **Comet**、**OpenSpec**（目标必需） | 目前读取产物，尚未强制从插件能力解析 |

`Superpowers` 提供通用软件工程技能，目前不直接绑定某个业务模块。

DSH 模型是 Host 服务，不是生态圈子插件；上表中的「DSH 模型」表示模型能力，不计入插件安装清单。

### 按插件反查

| 生态圈插件 | 服务模块 | 必需性 |
|---|---|---|
| Archify | 系统画像 | 必需 |
| Graphify | 代码图谱 | 必需 |
| Graphify | 概览（代码边统计） | 可选 |
| Comet | 工作流（Native / Classic） | 目标必需 |
| Comet | 概览（SDD 需求进度） | 可选 |
| OpenSpec | 工作流（Spec-driven） | 目标必需 |
| OpenSpec | 概览（需求数据） | 可选 |
| Superpowers | 无直接业务模块 | 通用技能 |

### 多对多示例

- **Graphify**：代码图谱必需，也可为概览提供代码边统计；
- **Comet / OpenSpec**：工作流必需，也可为概览提供需求进度；
- **Archify**：系统画像必需，未来也可为概览提供架构摘要；
- 一个模块后续可以要求多个插件，例如工作流同时要求 Comet + OpenSpec。

### 后续目标

概览、规范、业务 Wiki 目前仍是核心内置实现；要完全符合纲领，需要为它们定义生态圈能力包，并让模块通过统一插件解析器取用。未插件化前，不得再新增硬编码插件路径。

## 子插件分发

核心包不再携带重型子插件。首次进入 ArcVista 生态圈时，按需从当前平台下载并安装：

- Comet（bundle：Host 守卫 + Client UI + `rules/`）
- Superpowers（Host 插件：技能 + 启动提示词）
- OpenSpec（Host 插件：技能 + `/opsx-*` 命令）
- Archify（本地 skill + 渲染器）
- Graphify（代码图谱运行时）

![子插件安装](https://raw.githubusercontent.com/yonking305/arc-vista/main/docs/screenshots/plugin-plugins.png)

*生态圈安装 · 卡片显示本地版本、可用版本与安装 / 更新 / 卸载；底部显示实际目录并可一键复制。*

### 体积

以下是待分发的资源体积（解压后，不再随核心 npm 包携带）：

| 组件 | 目录 | 大小 | 主要占用 |
|---|---|---:|---|
| Graphify 运行时 | `platform/subplugins/graphify/` | **89 MB** | `runtime/node_modules`，其中 `tree-sitter-wasms` 约 49 MB |
| Archify Skill | `platform/subplugins/archify/` | **17 MB** | `examples/` 约 12 MB，另有模板、渲染器与 locale |
| Comet | `platform/subplugins/comet/` | **23 MB** | Host 守卫、Client UI、`server/` 与 `rules/` |
| Superpowers | `platform/subplugins/superpowers/` | **1.5 MB** | 技能与启动提示词 |
| OpenSpec | `platform/subplugins/openspec/` | **424 KB** | 技能与 `/opsx-*` 命令 |
| Schemastery | `node_modules/@deepseek-ai/schemastery/` | **132 KB** | 配置 schema 依赖 |
| **合计** | 以上待分发资源 | **约 131 MB** | Graphify 与 Comet 占绝大部分 |

这些资源由 `platform/web/public/plugins/` 分发；当前构建产物约 **23.8 MB**（5 个 tgz + manifest），核心 `dsh-arcvista` npm 包约 **0.33 MB**。Graphify 运行时和 Archify 示例是体积主要来源，因此不再打进核心包。

这几个依赖包和 Archify 的技能看起来都能放进 `skills/`，但实际类型不同：

| 包 | 实际类型 | 为什么不能只放 `skills/` |
|---|---|---|
| `archify` | 纯 skill + CLI | 只有 `SKILL.md`、参考文档和 `bin/`；由 ArcVista 主动注册，没有 Host / Client / 命令 |
| `comet-dsh-plugin` | Bundle 插件 | 有 `index.js`、`client.js`、`cordis.patch.yml`、`server/`、`rules/`；需要挂 Host、Client UI 和工作流守卫 |
| `dsh-superpowers` | Host 插件 | `inject: ['systemPrompt', 'skills']`；除技能外还注册 `superpowers:bootstrap` 提示词段 |
| `dsh-openspec-opsx` | Host 插件 | `inject: ['skills', 'commands']`；除技能外还注册 `/opsx-*` 命令 |
| `@deepseek-ai/schemastery` | 普通依赖库 | 不是技能；作为 npm 依赖解析的配置 schema 库，不能通过 `SKILL.md` 注册 |

`skills/` 的注册逻辑见 [index.js](index.js)：它扫描 `~/.dsh/arcvista/packages/archify/`（并为旧安装保留 legacy 路径兼容），读取 `SKILL.md` 并调用 `ctx.skills.register`，不会执行插件代码。Comet / Superpowers / OpenSpec 安装后由各自的 `cordis.patch.yml` 挂载到当前 profile；核心 ArcVista patch 不再包含这些行。构建脚本读取 `platform/subplugins/`；核心包只保留安装器。

### 打包与部署

在仓库根目录执行：

```bash
pnpm build:subplugins
```

它会读取 `platform/subplugins/` 下的五个源码目录，生成完全自包含的 tgz 和 `manifest.json`：

```text
platform/web/public/plugins/
├── manifest.json
├── comet/<version>/comet-<version>.tgz
├── superpowers/<version>/superpowers-<version>.tgz
├── openspec/<version>/openspec-<version>.tgz
├── archify/<version>/archify-<version>.tgz
└── graphify/<version>/graphify-<version>.tgz
```

Vite 会把 `public/plugins` 复制到 `dist/plugins`，随平台前端一起部署。ArcVista 设置里的「前端地址」要指向这个部署地址；「服务器地址」仍是平台后端。生成物被 `platform/web/public/plugins/.gitignore` 忽略，部署流水线必须在构建前执行该命令。

首次进入生态圈时，ArcVista 会检查本地版本；缺失或旧版本会显示「安装 / 更新」。Host 下载后校验 SHA-256，再解压到 `~/.dsh/arcvista/packages/`；Comet 等交给 DSH plugin manager，Archify/Graphify 作为本地资源注册。已安装项可从卡片卸载；旧版内置资源只隐藏记录，不删除源码目录。

插件面板每张卡片底部显示子插件实际目录并可一键复制。

## DSH UI 入口

插件包含 Client half，在 DSH 左侧全局面板列表注册 `sidebar.panellist`，并注册 `main` 中央窗口；同时 Host 启动一个 token 保护的 `127.0.0.1` Web 入口，可在普通浏览器打开完整 ArcVista。点击打开 **DSH 内的独立 ArcVista 主面板**：项目列表、系统原生文件夹选择、根目录清单识别（package.json / pom.xml / go.mod 等，自动填入可编辑名称与描述）、导入后立即进入详情、后台分析进度、移除项目、设置（远程同步 / 10 秒健康心跳 / 模型 / 三主题+跟随系统 / 中英文）、快照切换、版本对比、代码图谱，以及概览 / 系统架构（Archify + DSH 模型后台生成，可缩放、查看上下游与类型过滤，节点下钻生成子架构与详情） / 接口 / 规范 / Wiki / 工作流视图（实时 change、阶段、验收、归档，内置 SDD/Comet 说明抽屉）；同步按钮把元数据与工作流 change 摘要推送到平台。

| 设置 | 浏览器版 |
|---|---|
| ![设置](https://raw.githubusercontent.com/yonking305/arc-vista/main/docs/screenshots/plugin-settings.png) | ![浏览器版 ArcVista](https://raw.githubusercontent.com/yonking305/arc-vista/main/docs/screenshots/plugin-web.png) |
| 远程同步、10 秒健康心跳、模型、三主题 + 跟随系统、中英文 | 同一份 UI 也能在普通浏览器打开完整 ArcVista，不依赖 DSH 面板 |

## 安装

```bash
dsh plugin --profile web add /absolute/path/to/arc-vista/plugin
```

装好后 DSH Host 会挂载 `/arcvista`。核心包不包含 Comet、Superpowers、OpenSpec、Archify、Graphify 的重型资源；首次进入「插件」生态圈时，从平台静态目录安装子插件。

> 更新插件源码后，刷新页面只会重载 Client half；`/arcvista` API 所在的 Host half 需要重启 DSH（或禁用 / 启用一次 bundle）才会加载新代码。

> **DSH NEXT 桌面端安装提示**：以 `link:` 方式安装本体时，启用/禁用可能触发 HMR 的 `ENOENT ... node_modules/node_modules`（HMR 对链接目录的包根解析问题）。稳定做法是先打包再安装副本：
>
> ```bash
> cd plugin && npm pack --pack-destination ../.build
> ```
>
> 然后在 DSH 的 Plugins / Add plugin 中选择 `.build/dsh-arcvista-1.0.4.tgz`。源码更新后重新 pack 并安装新 tgz。

## HTTP API

```text
GET  /arcvista/health
GET  /arcvista/api/config                # 项目类型、模块、标签目录与默认矩阵
GET  /arcvista/api/projects
POST /arcvista/api/projects              { path, name?, projectType?, tags? }
PATCH /arcvista/api/projects/:id/config  { projectType?, tags?, enabledModules? }
POST /arcvista/api/projects/:id/analyze  { useModel?, commit? }
GET  /arcvista/api/projects/:id
GET  /arcvista/api/projects/:id/snapshots
GET  /arcvista/api/projects/:id/snapshots/:version
GET  /arcvista/api/projects/:id/workflow?refresh=1   # 实时工作流目录 + 指标
GET  /arcvista/api/projects/:id/workflow/change?id=...# change 详情与产物预览
GET  /arcvista/api/projects/:id/workflow/guide        # SDD/Comet 说明文档
GET  /arcvista/api/projects/:id/workflow/assets/:file # 指南配图
GET  /arcvista/api/projects/:id/archify?version=%234          # 读取状态/产物
POST /arcvista/api/projects/:id/archify?version=%234          # 后台生成/重试（可带模型、上下文、提示词）
GET  /arcvista/api/projects/:id/archify/drilldown?version=%234&node=...
POST /arcvista/api/projects/:id/archify/drilldown?version=%234&node=...
POST /arcvista/api/projects/:id/sync     { platformUrl?, token?, version? }
POST /arcvista/api/projects/:id/codegraph  # Graphify 按需索引
GET  /arcvista/api/dsh/bundles
GET  /arcvista/api/dsh/bundles/:name/versions
POST /arcvista/api/dsh/bundles/:name/enabled  { enabled }
POST /arcvista/api/dsh/bundles/:name/update   { version }
POST /arcvista/api/dsh/bundles/install        { spec }  # 需 allowlist
GET  /arcvista/api/subplugins?packageUrl=...   # 本地状态 + 前端 plugins/ 清单
POST /arcvista/api/subplugins/install           { ids, packageUrl }
GET  /arcvista/api/subplugins/install/:jobId    # 安装进度
POST /arcvista/api/subplugins/uninstall         { ids }  # 卸载 / 隐藏旧内置
GET  /arcvista/api/directory?path=...
GET  /arcvista/api/capabilities
```

分析默认使用 DSH 当前默认模型；模型不可用时自动退回确定性扫描。`commit` 默认关闭。

## 代码图谱（Graphify）

Graphify 作为子插件按需安装，首次使用前在生态圈安装。项目详情点「构建代码图谱」即可索引；Graphify 在项目内抽取 AST，图数据写入 `.arcvista/codegraph/graphify.json`，不修改源码。ArcVista 分析时读取该文件，把跨单元调用/导入写入架构图；没有索引时保持结构推断。只有该文件真实存在时，代码图谱页才展示索引路径与跨单元关系；快照记录与产物不一致时会提示重新构建。

| 代码图谱 | 分析报告 |
|---|---|
| ![代码图谱](https://raw.githubusercontent.com/yonking305/arc-vista/main/docs/screenshots/plugin-codegraph.png) | ![Graphify 分析报告](https://raw.githubusercontent.com/yonking305/arc-vista/main/docs/screenshots/plugin-graphify-report.png) |
| 原生渲染 `graph.json`：搜索节点与文件、社区过滤、缩放锁与拖拽平移、节点详情 | 内嵌 `GRAPH_REPORT.md`：摘要、社区、God Nodes、结构异常与建议问题 |

## DSH 运行时桥

插件通过 `ctx.get("pluginManager")` 暴露真实 bundle 操作。安装新包默认拒绝，需配置：

```bash
ARCVISTA_DSH_ALLOWLIST=dsh-arcvista,other-bundle
# 或仅限开发环境：
ARCVISTA_DSH_ALLOW_INSTALL=1
```

## 快照位置

```text
<project>/.arcvista/
├─ profile.json
├─ manifest.json
├─ wiki/
│  ├─ index.json
│  └─ *.md
└─ snapshots/
   └─ v001.json
```

快照之间可以做版本对比：基准 / 目标版本使用与快照选择器一致的自定义下拉，「开始对比」由当前 DSH 模型生成报告并缓存到 `.arcvista/reports/`，下次可直接打开。

| 版本对比 | 对比报告 |
|---|---|
| ![版本对比](https://raw.githubusercontent.com/yonking305/arc-vista/main/docs/screenshots/plugin-compare.png) | ![版本对比报告](https://raw.githubusercontent.com/yonking305/arc-vista/main/docs/screenshots/plugin-compare-report.png) |
| 基准 / 目标快照下拉、已有报告列表与模型生成入口 | 报告作为项目子页面打开，含结论、摘要、关键变化、风险与建议 |

## 发布到 npm

```bash
cd plugin
npm test
npm publish
```

`prepack` 会检查入口与库文件语法。包内只包含 `index.js`、`lib/`、`locale/`、`docs/`、`icon.svg`、DSH patch 与 LICENSE。

## 开发

```bash
npm test
npm run check
```

测试覆盖扫描器、快照、注册表、模型桥、HTTP API 与工作流扫描 / 适配器 / 月度指标。
