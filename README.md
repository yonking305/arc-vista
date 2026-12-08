# ArcVista · 观界

> 插件端在本地看清系统，平台端让组织看清项目。

**v1.0.1** — 代码库从旧版单插件重写为「DSH 插件端 + Graphify 代码图谱 + 平台端」。旧实现保留在 `main` 分支；本分支不保证向后兼容。

![DSH 插件端 · 系统总体架构](docs/screenshots/plugin-archify.png)

## 三个独立部分

```text
DSH 插件端（用户）  →  平台后端 API + MySQL  →  平台前端（管理员）
```

- **DSH 插件端**：在 DSH 内导入本地项目、只读扫描、生成快照、Graphify 代码图谱与 Archify 系统架构，并把脱敏后的元数据推送到平台；实现细节、子插件与安装说明见 [plugin/README.md](plugin/README.md)。
- **平台后端**：接收插件同步的项目、快照、SDD 需求、工作流 change 与插件状态，写入 MySQL；不直接读取用户源码。
- **平台前端**：管理员登录后查看所有已接入系统、同步状态、SDD 交付与交付健康度。

插件端是运行在 DSH 内的本地操作面板；平台前端是跨系统管理视图，两者不互相嵌套。

## 浏览器版 ArcVista

DSH 保持运行时，可以在普通浏览器打开完整的 ArcVista：

- 点击顶部 Chrome 图标，Host 会生成带随机 token 的 `127.0.0.1` 地址并用系统默认浏览器打开；
- 只监听本机回环地址，token 每次 DSH 启动轮换；地址栏中的 token 读取后会移除，API 请求统一带 token；
- 项目详情页会深链到当前项目、当前页签和主题；Web 版内隐藏浏览器打开按钮，避免递归；
- 功能与 DSH 面板一致：导入、状态与后台分析、系统画像、Graphify 代码图谱、接口、规范、Wiki、工作流、版本对比报告、设置、同步、插件管理；
- 依赖 DSH Host；关闭 DSH 后旧地址失效，重新点击按钮获取新地址；
- Web 版使用独立 localStorage，但端口会持久化，正常重启后设置和上次视图保留。

![浏览器版 ArcVista](docs/screenshots/plugin-web.png)

## 当前能力

- **项目矩阵**：状态列显示分析中、分析失败、已接入、需关注与风险；分析期间实时刷新，禁止重复分析与移除；
- **导入**：根清单只读识别；项目描述默认由 README.md + DSH 模型生成，可手动修改；
- **项目类型与模块**：导入时设置混合型 / 纯后端 / 纯前端与技术标签，模型给出建议、用户可改；类型决定默认分析模块，项目详情页签右侧可增删模块，删除会隐藏页签并跳过对应分析；插件设置页提供只读“项目类型与模块”矩阵；
- **子插件按需安装**：核心包保持轻量；首次进入生态圈从平台静态目录下载并校验 tgz，安装 / 卸载 Comet / Superpowers / OpenSpec / Archify / Graphify；
- **系统画像**：scoped DSH Agent 通过 Archify 工具（validate → finalize）生成；节点下钻改为原地图层替换，带面包屑并支持递归下钻；产物路径在底部，可一键用浏览器打开；
- **代码图谱**：Graphify 默认引擎，在项目内生成 `graphify-out/{graph.html,GRAPH_REPORT.md,graph.json,cache/}`；ArcVista 页面原生渲染可搜索、按社区过滤、滚轮缩放（带锁）的关系图，并内嵌 `GRAPH_REPORT.md`；
- **版本对比**：自定义快照下拉框选择两个版本，DSH 模型生成对比报告并缓存；报告作为项目子页面打开，面包屑为「所有项目 / 项目 / 版本对比」；
- **业务流程**：识别可流程化的业务域（领域模块级）或手动添加业务；流程图默认用 **Archify** 生成（官方 CLI 校验渲染，产物 `flow.html`），也可切换模型直出；生成后可编辑节点、连线并给节点追加需求；重新生成时按标题保留需求；平台项目详情只读展示；
- **工作流**：实时扫描 Native / Classic / OpenSpec / 自定义工作流产物，展示 change、阶段、验收、预计结束与归档；内置 SDD/Comet 说明抽屉；同步到平台后按 change 汇总月度 SDD 指标；
- **项目移除**：可选择清理 `.arcvista`、`.comet`、`graphify-out` 等产物，源码与 `.git` 始终保留；
- **模型设置**：全局动态选择模型；摘要、Wiki、架构、下钻、代码图谱解读与版本对比共用当前设置，输出上限最高 384k。

## 项目打包

VS Code 运行配置里新增「项目：打包为 txt（zip + 74 78 74 0A）」：

- 先执行 `pnpm build:subplugins`，生成 `platform/web/public/plugins/` 下的子插件 tgz 和清单；
- 通过系统 `zip` 把仓库根目录打包，排除 `.git`、`node_modules`、`dist`、`build`、`coverage`、缓存、日志、`.env` 等常见产物；
- `platform/web/public/plugins/` 会在第二遍显式加入 zip，避免被全局 `*.tgz` 规则排除；
- 在 zip 前写入 4 字节头 `74 78 74 0A`（ASCII `txt\n`），输出为 `.txt`；
- 默认输出 `.build/arcvista-<时间戳>.txt`，可用 `npm run package:txt -- --output=<路径>` 或 `ARCVISTA_PACKAGE_OUTPUT` 指定；
- 生成物默认被 `.gitignore` 忽略。

完整忽略列表在 `scripts/package-project.mjs` 的 `IGNORE_PATTERNS`。

## 内网 / Windows

- 根目录不再固定 `packageManager` 版本；已按内网 `pnpm 12.5.1` 兼容，`engines.pnpm` 要求 `>=10`。
- Windows 不要使用命令拼接。构建平台包用：

  ```bash
  pnpm build:platform
  ```

  该脚本等价于依次执行 `build:subplugins` 和 `build:web`，通过 Node 子进程运行，不依赖 `cmd` / PowerShell 的 `&&`。
- `npm run package:txt` 也会先自动执行 `build:subplugins`；直接运行 `node scripts/package-project.mjs` 时可用 `--skip-build` 跳过。
- 内网不构建子插件，也不再随仓库携带 `vendor/npm/` 的离线依赖包；安装依赖时按当前 registry 解析。若内网镜像缺少版本，请在构建环境补齐后再打交付包。
- `@rollup/rollup-android-x64` 是 Rollup 的可选 Android 二进制，Windows 安装时忽略即可。

## 截图与操作路径

> 按第一次使用 ArcVista 的顺序阅读：插件端从添加项目开始，依次走项目矩阵、项目概览、版本对比、系统画像、代码图谱、接口、规范、Wiki、工作流与设置；平台端从管理员登录开始。

### 插件端

#### 1. 添加项目

点击右上角「+ 添加项目」，选择本地目录。插件只读识别根清单，并在选完目录后自动用 DSH 模型从 `README.md` 生成项目描述；生成期间可以继续修改，模型结果不会覆盖手动编辑。

![添加项目](docs/screenshots/plugin-import.png)

*图 1 · 选择目录后显示绿色已选状态；描述默认由 README + DSH 模型生成，可编辑。*

#### 2. 项目总览与状态

项目矩阵新增「状态」列：分析中显示实时进度，失败可直接重试，正常项目显示已接入、需关注或有风险。分析期间列表自动刷新，且禁止再次分析或移除。

![项目总览](docs/screenshots/plugin-overview.png)

*图 2 · 状态列、覆盖率、风险、接口、快照与操作；分析任务在本地 Host 后台运行。*

#### 3. 打开项目：概览

进入项目默认是「概览」：健康度、模块、风险、能力覆盖、代码图谱边数、在途需求与架构风险。顶部可切换快照、版本对比和重新分析。

![项目概览](docs/screenshots/plugin-project-overview.png)

*图 3 · 代码图谱已移入 Tab；顶部保留快照切换、版本对比与重新分析。*

#### 4. 版本对比与报告

点击「版本对比」打开弹窗，基准/目标版本使用与快照选择器一致的自定义下拉；「开始对比」由当前 DSH 模型生成报告，生成后缓存，下次可直接查看。

![版本对比](docs/screenshots/plugin-compare.png)

*图 4 · 两个自定义快照下拉框、已有报告列表与模型生成入口。*

![版本对比报告](docs/screenshots/plugin-compare-report.png)

*图 5 · 报告作为项目子页面打开，面包屑为「所有项目 / 项目名 / 版本对比」，生成时间、模型、耗时与缓存状态均展示。*

报告作为项目子页面打开，面包屑为：

```text
所有项目 / 项目名 / 版本对比
```

报告包含结论、摘要、关键变化、变化明细、风险与建议；缓存写入项目 `.arcvista/reports/`。

#### 5. 系统画像与下钻

分析先写入快照，Archify 系统架构作为独立后台任务生成。工具条支持缩放、拖动、类型过滤、节点查找与路径追踪；产物路径在画布底部，并可用 Chrome 打开 `architecture.html`。

![系统架构](docs/screenshots/plugin-archify.png)

*图 6 · Archify 系统架构；顶部重复信息已收敛，底部显示产物路径与浏览器打开。*

点击节点后可进入子架构。子架构**原地图层替换**，不再弹窗；顶部增加面包屑：

```text
系统架构 / 子节点 / 更深节点
```

面包屑任意一级可点击返回，并支持继续下钻。

![节点下钻](docs/screenshots/plugin-archify-drilldown.png)

*图 7 · 子架构替换当前画布，右侧保留职责/入口/依赖/证据，面包屑用于返回上层。*

##### 5.1 单独生成或重新生成

点击架构工具条上的刷新按钮，可只重跑当前版本的架构：选择模型、上下文范围（扫描事实 / 再加源码片段）和自定义提示词。输出上限与超时在设置中调整。

![单独生成系统架构](docs/screenshots/plugin-architecture-dialog.png)

*图 8 · 手动生成弹窗；自动分析使用默认方案，这里只影响本次生成。*

#### 6. 代码图谱

代码图谱默认使用 **Graphify**，在项目内生成标准产物：

```text
graphify-out/
├── graph.html
├── GRAPH_REPORT.md
├── graph.json
└── cache/
```

ArcVista 代码图谱页原生渲染 `graph.json`：

- 搜索节点与文件；
- 按社区过滤；
- 滚轮缩放（默认锁定，点击锁图标开启）与拖拽平移；
- 点击节点查看文件、位置、社区和关联节点；
- 右上角重新构建，底部显示项目产物、索引时间、构建耗时、构建时间、全量图统计；
- 项目产物后的 Chrome 图标直接打开 `graphify-out/graph.html`。

![代码图谱](docs/screenshots/plugin-codegraph.png)

*图 9 · Graphify 关系图：1,200 节点 / 3,565 关系（全量 1,798 节点），支持搜索、社区过滤、缩放锁与节点详情。*

`GRAPH_REPORT.md` 内嵌在代码图谱页下方，包含摘要、社区、God Nodes、结构异常与建议问题。

![代码图谱分析报告](docs/screenshots/plugin-graphify-report.png)

*图 10 · Graphify 分析报告；全文来自 `graphify-out/GRAPH_REPORT.md`。*

#### 7. 接口清单

「接口清单」按 Controller 分组列出当前快照的端点，标注服务与鉴权，支持搜索、方法筛选与展开/收起。**没有后端代码的项目会自动隐藏该 Tab 和接口统计。**

#### 8. 规范

「规范」按语言给出静态规则结果；展开语言可查看每条规则的判定、证据与建议。

![规范](docs/screenshots/plugin-conventions.png)

*图 11 · Java / React 的规则得分、通过数与提醒数。*

#### 9. 业务 Wiki

「业务 Wiki」列出系统概览、接口地图、领域边界、风险、工作流和各服务说明；开启模型增强后这些条目会由 DSH 模型改写。

![业务 Wiki](docs/screenshots/plugin-wiki.png)

*图 12 · 展开某个服务说明；条目写入项目 `.arcvista/wiki/`。*

#### 10. 工作流

「工作流」是只读的 SDD / Comet 面板：实时扫描项目里的 Native、Classic、OpenSpec 和自定义工作流产物，不需要打开 Comet Dashboard，也不会创建、推进或归档 change。

扫描位置：

- Native：`docs/comet/changes`、`docs/comet/archive`
- Classic / OpenSpec：`openspec/changes`、`docs/openspec/changes`
- 自定义 / 旧布局：`.comet/changes`

`docs/comet/specs` 是归档后的正式 capability，不再被当作 change 列表扫描。数据来自 `comet-state.yaml`、`brief.md`、change 内的 `specs/<capability>/spec.md` 和 `verification.md`；状态文件只展示元数据，不渲染 `run_checkpoint`。

**怎么用**

1. 打开项目，点击「工作流」。页面默认进入 **全部**，也可以切换「活跃 / 已归档」。
2. 顶部 5 个 KPI：活跃变更、已归档变更、正在执行、失败或阻塞、待验收项；KPI 下方是当前筛选到的 change 数量。
3. 左侧 **Changes Explorer** 列出 change：工作流、阶段、标题、验收进度、更新时间。选中一行后，中间区域直接切换详情，不需要再点开弹窗。
4. 中间区域依次显示：
   - change 标题、`native / classic / openSpec` 与归档信息；
   - 生命周期阶段（Native：Shape → Build → Verify → Archive；Classic/OpenSpec：Open → Design → Build → Verify → Archive）；
   - 验收状态：通过 / 失败 / 阻塞 / 待验证，以及 A1..An 的文本、来源和原因；
   - 检查结果：结构化检查项（通过/失败、exit code、耗时、说明）；完整验收报告直接内联展示，不需要再点折叠项。
5. 右侧状态栏依次显示：关键产物、循环与恢复、变更范围、阻塞项、任务状态、执行历史、Git 摘要。点击「关键产物」中的 brief/spec/verification 打开右侧预览；`comet-state.yaml` 只有元数据。
6. 「执行历史」读取 `comet-state.yaml` 的 `history`，展示每轮的通过/失败、未解决验收项、摘要和完成时间。
7. 点击右上角「说明」打开 SDD/Comet 指南：包含 SDD 理论、四种工作流怎么选、完整生命周期、产物地图、页面读法、平台同步、常见误区和自定义适配器。指南里的流程图/页面示意支持点击放大。
8. 「同步到平台」会把 change 摘要写入平台的 `workflow_changes`，平台按 `(project_id, change_key)` 幂等更新；源码、完整 brief/spec、产物路径、workspace、children 和验收摘要不会上传。

**页面示意**

![工作流页结构示意](plugin/docs/workflow-assets/workflow-page-map.svg)

*图 13 · Changes Explorer、中间生命周期/验收/检查、右侧产物与运行状态。*

![工作流页示意](plugin/docs/workflow-assets/workflow-page-demo.svg)

*图 13a · 混合 Native / Classic 的页面示意：五 KPI、生命周期、验收与右侧详情栏。*

![产物预览抽屉示意](plugin/docs/workflow-assets/change-drawer-demo.svg)

*图 13b · 点击关键产物后的 Markdown 预览；指南图片同样支持点击放大。*

#### 11. 设置

设置页集中管理远程同步、服务器地址 / 前端地址与健康探测、DSH 模型、架构输出上限 / 超时、主题和语言。同步只发送元数据；平台离线时同步按钮禁用。

![设置](docs/screenshots/plugin-settings.png)

*图 14 · 远程同步与模型设置；下方「界面」区可切换夜航 / 日间 / 墨蓝 / 跟随系统。*

#### 12. 子插件安装

顶部「插件」进入生态圈页，查看 Comet、Superpowers、OpenSpec、Archify、Graphify 的安装状态、版本和实际目录。核心包不携带重型运行时；首次进入时从 `platform/web/plugins/` 下载 tgz，校验后安装到本地，平台不可用时核心功能仍可使用。

![子插件安装](docs/screenshots/plugin-plugins.png)

*图 15 · 子插件卡片展示安装状态、版本、目录，可安装全部、单项安装或卸载。*

### 平台端

#### 1. 管理员登录

平台是独立的管理端。默认账号 `admin` / `arcvista`，生产环境通过服务端 `ADMIN_USER` / `ADMIN_PASSWORD` 覆盖。

![管理员登录](docs/screenshots/admin-login.png)

*图 16 · 管理员登录：默认账号由服务端环境变量配置，登录后写入会话 Cookie。*

#### 2. 组织交付总览

登录后先看总览：已接入系统、已同步系统、进行中需求与风险需求；下方项目矩阵按最近同步排序。

![组织交付总览](docs/screenshots/admin-dashboard.png)

*图 17 · 组织交付总览：接入 / 同步 / 在途需求 / 风险需求，下方是项目接入矩阵。*

#### 3. SDD 交付

跨项目查看 change：产品、需求、工作流类型、负责人、启动、预计结束、进度、阶段、交付状态与结项时间；顶部显示本月启动 / 结项 / 净增、平均周期、阻塞超期和近 6 个月柱状图。总览同步提供「SDD 交付节奏」区块。

![SDD 交付](docs/screenshots/admin-sdd.png)

*图 18 · 旧版界面截图（待更新）。当前 SDD 交付页数据来自 `workflow_changes` 与 `/api/workflow/metrics`。*

#### 4. 项目详情

点击项目查看真实快照：系统画像、接口、规范、业务 Wiki 与工作流。数据来自插件同步的 payload，平台不直接读取源码。工作流 Tab 读取 `/api/projects/:slug/workflow`，展示 change、阶段、验收与能力标签；同步时插件已用 `workflowSyncSummary` 清洗快照里的 workflow，只保留摘要。

![项目详情](docs/screenshots/admin-project.png)

*图 19 · 项目详情：由插件同步的真实快照 payload 渲染，平台不读取源码。*

#### 5. 插件管理

按项目查看能力插件的启用状态、已安装 / 最新版本，并执行安装、启用、停用与升级。

![插件管理](docs/screenshots/admin-plugins.png)

*图 20 · 插件管理：按项目安装、启用、停用与升级能力插件。*

完整交互基线：[`design/prototype/index.html`](design/prototype/index.html)（双击打开，零构建）。

## 目录结构

```text
arc-vista/
├─ plugin/               # DSH 插件端，独立 npm 发布（dsh-arcvista@1.0.1）
├─ platform/subplugins/  # 子插件构建源，不进入核心 npm 包
├─ platform/
│  ├─ web/               # React + Ant Design 管理端
│  └─ server/            # Node.js + Fastify + MySQL 平台后端
├─ design/prototype/     # v1 交互与视觉基线（可交互 HTML）
├─ docs/
└─ package.json          # pnpm workspace
```

## 当前范围

- **DSH 插件端**：本地目录选择、根清单识别、项目类型与技术标签（模型建议 + 用户确认）、README + DSH 模型描述、只读扫描、可选模型增强、`.arcvista/` 快照、按类型默认模块与项目内模块增删、状态与并发保护、业务 Wiki、Native / Classic / OpenSpec / 自定义工作流实时识别（change、验收、阶段、归档与说明抽屉）、Graphify 代码图谱（标准 `graphify-out/`、原生关系图、搜索、社区过滤、缩放锁、内嵌报告）、Archify 系统架构（异步生成、按快照版本绑定、原地下钻与面包屑、手动重生成）、LLM 版本对比报告、平台同步、按需子插件、三套主题与中英文界面、DSH 运行时桥。
- **平台后端**：管理员登录、项目 / 快照 / 需求 / 工作流 change / 插件状态 API、项目类型 / 标签 / 启用模块落库、版本 diff、同步 ingest、MySQL 存储、月度 SDD 指标与交付状态计算。
- **平台前端**：Ant Design 管理端，包含总览（SDD 交付节奏）、项目接入（类型 / 标签）、SDD 交付、插件管理、设置（含 DSH 运行时）；项目详情页签按启用模块过滤。
- **与原型基线仍有差距**：插件市场 / 全局安装抽屉、同步中心、系统库，以及原型中的活动流与交付阶段图表；当前由项目矩阵、最近活动、SDD 看板与插件生态页承担对应信息。

## 当前状态

| 模块 | 状态 |
|---|---|
| `design/prototype` | 可交互，已按最新反馈调整（无侧栏、版本切换 / 对比、五插件入口、插件管理迁移） |
| `plugin` | 已实现：项目注册、状态矩阵、只读扫描、README 模型描述、DSH 模型增强、`.arcvista/` 快照、业务 Wiki、Native / Classic / OpenSpec / 自定义工作流实时识别、业务流程识别与可编辑流程图、SDD/Comet 说明抽屉、Graphify 代码图谱与报告、Archify 系统架构与原地下钻、LLM 版本对比报告、Git 提交、平台同步、DSH 运行时桥；已在本机 DSH 安装并跑通 |
| `platform/web` | React + Ant Design 管理端：左侧导航、登录、组织交付总览（SDD 交付节奏）、项目接入、SDD 交付、插件管理与设置 |
| `platform/server` | 项目 / 快照 / 需求 / 工作流 change 同步、月度 SDD 指标、版本 diff、同步 ingest、管理员登录 API + MySQL schema/seed；同步与指标流程用注入 DB 测试覆盖 |
| 项目视图 | 概览 / 系统画像 / 代码图谱 / 接口清单 / 规范 / 业务 Wiki 由真实快照渲染；工作流页实时读取项目产物；无后端项目自动隐藏接口清单与接口统计 |
| 子插件分发 | 核心包不携带重型运行时；`platform/web/public/plugins/` 提供自包含 tgz + manifest，生态圈按需安装 / 更新；平台侧仍保留按项目启停 / 升级 |

**已验证**

- `pnpm test`：插件 184 个测试、平台 15 个测试通过（含工作流适配器、同步脱敏、平台 ingest / metrics / changes / 项目 workflow API、子插件清单/校验/安装、业务流程 DSL/存储/API/客户端渲染）；
- `pnpm build:web`：React 生产构建通过；
- 插件安装到本机 DSH 后，`/arcvista/health`、项目导入、扫描、DSH 模型增强、快照写盘、可选 Git 提交均已实际跑通（用 CloudMall 的 Git archive 副本验证，未修改原仓库）；
- 使用临时 MySQL 8.0.28（独立 datadir，3308）完成真实联调：插件快照 → 平台 ingest → React 项目详情显示真实快照与需求；本机已有 3306 实例未被修改；
- 在 React 平台点击「添加项目」实际走通：填写本地目录 → 插件导入 / 分析 / 同步 → 平台刷新并打开项目；截图 [add-project.png](docs/screenshots/add-project.png)。详见 [验证记录](docs/verification.md)；
- 平台详情读取 MySQL 中的快照 `payload`：架构图、模块结构、架构风险、DDD、接口清单、规范、业务 Wiki 与工作流摘要均可渲染；
- 版本对比覆盖**端点 / 模块 / 风险级**，并汇总变更接口、受影响服务与代码图谱影响单元；
- 插件实时扫描 Native / Classic / OpenSpec / 自定义工作流产物，同步负责人、启动 / 预计结束 / 结项时间、阶段、验收进度与能力标签；平台按 `(project_id, change_key)` 写入 `workflow_changes`，并提供本月 / 近 6 个月 SDD 指标与交付看板；
- 平台设置页是可操作的插件控制台：按项目安装 / 启用 / 停用 / 升级，状态写入 MySQL，并与项目详情的插件面板联动；
- 设置页的 **DSH 运行时** 区通过插件桥读取真实 profile bundle，支持检查更新、升级、启用 / 停用；安装新 bundle 受 `ARCVISTA_DSH_ALLOWLIST` 限制；
- 代码图谱内置 Graphify：生成标准 `graphify-out/{graph.html,GRAPH_REPORT.md,graph.json,cache/}`；页面原生渲染可搜索、社区过滤、缩放锁关系图，并内嵌报告；代码图谱 Tab 可一键「构建 / 刷新代码图谱」，构建完成后自动显示关系图与报告；
- 插件端生成业务 Wiki 并写入 `.arcvista/wiki/`，随快照同步；开启模型分析时，概览 / 接口 / 领域 / 风险 / 工作流会由 DSH 模型改写为更自然的中文，失败自动回退确定性内容；
- 快照完成后由后台 scoped DSH Agent 调用官方 Archify CLI（validate → finalize）生成系统架构图并写入 `.arcvista/archify/vNNN/`，记录阶段、耗时、模型与错误；失败直接报错不降级；节点下钻原地图层替换，带面包屑并支持递归；
- 插件设置支持模型输出上限（8k–384k tokens）与调用超时（1–60 分钟），修改后立即用于摘要、Wiki、架构、下钻、代码图谱解读、版本对比与 README 描述等所有模型调用；
- 版本对比报告缓存到项目 `.arcvista/reports/`，报告作为项目子页面打开；项目移除可选择清理 `.arcvista`、`.comet`、`graphify-out`，源码与 `.git` 始终保留。

> 本分支是 v1 重写，不把旧分析器直接搬进来。旧版仍可从 `main` 检出。

## DSH 左侧栏入口

插件安装后，DSH 左侧栏底部的面板列表会出现 ArcVista 图标。点击打开 DSH 内的独立 ArcVista 主面板（`sidebar.panellist` + `main` key `arcvista`），可导入项目、逐个项目分析、切换快照，并查看概览 / 系统画像 / 代码图谱 / 接口 / 规范 / Wiki / 工作流；顶部 Chrome 图标可打开完整浏览器版。

面板直接读取插件本地数据，不跳转外部管理端。外部 React 管理端仍可独立访问：

```js
localStorage.setItem("arcvista.platformUrl", "https://api.arcvista.example.com")
localStorage.setItem("arcvista.webUrl", "https://arcvista.example.com")
```

## 快速开始

### 1. 看交互原型

```bash
open design/prototype/index.html
# 或
cd design/prototype && python3 -m http.server 8123
```

### 2. 平台前端

```bash
pnpm install
pnpm dev:web          # http://127.0.0.1:5173
```

后端不可用时，前端使用 `src/data.js` 的演示数据；点击项目可看版本切换与对比。

管理端默认管理员：`admin` / `arcvista`。生产环境请在 `platform/server/.env` 设置 `ADMIN_USER`、`ADMIN_PASSWORD` 与稳定的 `AUTH_SECRET`。

### 3. 平台后端

```bash
cd platform/server
cp .env.example .env
pnpm install
mysql -u root -p < db/schema.sql
# 已有数据库升级工作流 change 存储（新库可跳过）：
mysql -u root -p arcvista < db/migrate-workflow-changes.sql
mysql -u root -p arcvista < db/seed.sql
pnpm dev              # http://127.0.0.1:8787
```

### 4. 插件端

```bash
dsh plugin --profile web add /absolute/path/to/arc-vista/plugin
```

安装后 DSH Host 会挂载 `/arcvista`。可用 DSH Web 的 origin 验证：

```bash
curl http://127.0.0.1:63771/arcvista/health
curl -X POST http://127.0.0.1:63771/arcvista/api/projects \
  -H 'content-type: application/json' \
  -d '{"path":"/absolute/path/to/project","name":"my-project"}'
curl -X POST http://127.0.0.1:63771/arcvista/api/projects/my-project/analyze \
  -H 'content-type: application/json' \
  -d '{"useModel":true,"commit":false}'
```

发布 npm：

```bash
cd plugin
npm publish
```

## 插件端能力

### 快照与系统架构

一次分析生成一份不可变快照（`#18` 按项目递增）。快照先落盘，系统架构图作为独立后台任务运行：插件直接驱动模型工具循环（`llm.stream` + `archify` 工具）——模型读取事实包与随包 Archify skill/schema，自己编写 candidate 并调用 `archify`；插件执行官方 CLI（`validate` 快速迭代、`finalize`/`deliver` 出图），把诊断回填给模型继续迭代。有源码证据时 `finalize --repo-root`，无证据时 `deliver`。插件只负责事实包、candidate 落盘和紧凑诊断，**不再强制分层布局、不再生成一次性模型候选**，也不把模型坐标重置成固定网格；如果模型未完成工具循环或 Host LLM 不可用，插件回退到扫描事实生成的确定性候选（`source: scan-fallback`），保证系统画像仍可用。模型候选仍会做 schema 归一化（meta、卡片、组件类型、连接类型、来源标签），并删除会让 schema 失败的 `meta.viewBox`；架构上下文默认截断到 60k 字符（下钻 45k）。每个阶段都会把输入、输出和说明写入 `stages[].details`，系统画像页的「生成过程」可查看 Agent 与 Archify 各自做了什么。

任务状态写入 `.arcvista/archify/vNNN/status.json`，记录 `queued / running / ready / failed / interrupted`、阶段、进度、耗时、模型、尝试次数与错误，并同步到快照 `payload.architecture`。模型调用、输出校验或渲染失败直接标记失败并保留原因，不降级到扫描图。节点下钻沿用同一管线，生成子架构与详情；下钻原地图层替换，面包屑可逐级返回并支持递归。手动生成弹窗可选择模型、上下文范围与自定义提示词。

### 代码图谱

代码图谱内置 Graphify（macOS x64 / arm64），安装 ArcVista 后无需额外安装，也没有引擎选项。

Graphify 在项目根目录生成标准 `graphify-out/`：

```text
graphify-out/
├── graph.html
├── GRAPH_REPORT.md
├── graph.json
└── cache/
```

ArcVista 代码图谱页读取 `graph.json` 原生渲染可搜索、按社区过滤、滚轮缩放（带锁）的关系图，并内嵌 `GRAPH_REPORT.md`；项目产物路径可在页面直接用浏览器打开。分析时还会把跨单元调用/导入写入架构上下文；没有索引时保持结构推断。

代码图谱产物与快照副本分别位于 `graphify-out/` 和 `.arcvista/codegraph/graphify.json`；快照记录与产物不一致时会提示重新构建。

### 业务 Wiki 与 SDD 工作流

确定性的 Wiki 生成器会产出系统概览、接口地图、领域边界、架构风险、交付工作流、前端单元与服务说明，写入 `.arcvista/wiki/` 并随快照同步。开启模型增强后，核心条目由 DSH 模型改写；模型不可用或输出不合法时回退确定性内容。

插件实时扫描 `docs/comet/changes`、`docs/comet/archive`、`openspec/changes`、`docs/openspec/changes` 与 `.comet/changes`，按 Native / Classic / OpenSpec / 自定义适配器解析 change、阶段、负责人、验收、预计结束与归档；`docs/comet/specs` 是归档后的正式规格，不再作为 change 列表扫描。工作流页把 lifecycle、验收、结构化检查、完整验收报告、执行历史、产物和 Git 摘要组织成三栏视图，并内置 SDD/Comet 说明抽屉（图片可点击放大）；同步到平台后按 `(project_id, change_key)` 幂等写入 `workflow_changes`，平台在本月 / 近 6 个月维度聚合启动、结项、周期、按期率与阻塞超期。

### 平台同步与 DSH 运行时桥

同步只发送项目摘要、快照指标、SDD 需求、工作流 change 摘要与模块 / 接口 / 风险等元数据，不发送源码与 README 原文。`workflow` 顶层摘要与出站快照里的 `snapshot.payload.workflow` 都经 `workflowSyncSummary` 清洗，只含 `generatedAt`、`changes`、`metrics`。远程同步在设置中开启，服务器地址需以 `http://` 或 `https://` 开头；开启后每 10 秒探测平台 `/api/health`。

插件通过 `ctx.get("pluginManager")` 暴露真实 bundle 操作。安装新包默认拒绝，需配置：

```bash
ARCVISTA_DSH_ALLOWLIST=comet-dsh-plugin,dsh-superpowers
```

子插件：Comet（含 Superpowers、OpenSpec）、Archify、Graphify；核心包不携带运行时，平台静态目录提供自包含 tgz，生态圈按需安装。

## 架构与数据

- [架构说明](docs/architecture.md)
- [平台数据模型](docs/data-model.md)

## 版本策略

- 仓库版本：`1.0.0`。
- 插件包版本：`dsh-arcvista@1.0.0`，独立发布。
- 平台前端 / 后端各自 1.0.0，共用工作区。
- 项目快照版本按项目递增（`#18`），与仓库版本无关。

## 下一步

1. 插件市场 / 全局安装抽屉与同步中心。
2. 架构任务增量刷新与模型调用预算策略。
3. 离线包与 npm 发布流水线。

## 名字

产品名确定为 **ArcVista · 观界**。不再纠结候选名。
