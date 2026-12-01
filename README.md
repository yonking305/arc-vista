# ArcVista · 观界

> 插件端在本地看清系统，平台端让组织看清项目。

**v1.0.0** — 代码库从旧版单插件重写为「DSH 插件端 + 平台端」。旧实现保留在 `main` 分支；本分支不保证向后兼容。

![DSH 插件端 · 系统总体架构](docs/screenshots/plugin-archify.png)

## 三个独立部分

```text
DSH 插件端（用户）  →  平台后端 API + MySQL  →  平台前端（管理员）
```

- **DSH 插件端**：在 DSH 内导入本地项目、只读扫描、生成快照与系统架构图，并把脱敏后的元数据推送到平台。
- **平台后端**：接收插件同步的项目、快照、SDD 需求与插件状态，写入 MySQL；不直接读取用户源码。
- **平台前端**：管理员登录后查看所有已接入系统、同步状态、SDD 工作流与交付健康度。

插件端是运行在 DSH 内的本地操作面板；平台前端是跨系统管理视图，两者不互相嵌套。

## 浏览器版 ArcVista

DSH 保持运行时，可以在普通浏览器打开完整的 ArcVista：

- 点击顶部「浏览器打开」，Host 会生成带随机 token 的 `127.0.0.1` 地址并用系统默认浏览器打开；
- 只监听本机回环地址，token 每次 DSH 启动轮换；地址栏中的 token 读取后会移除，API 请求统一带 token；
- 项目详情页会深链到当前项目、当前页签和主题；
- 功能与 DSH 面板一致：导入、分析、系统画像、接口、规范、Wiki、工作流、设置、同步、插件管理；
- 依赖 DSH Host；关闭 DSH 后旧地址失效，重新点击按钮获取新地址；
- Web 版使用独立 localStorage，但端口会持久化，正常重启后设置和上次视图保留。

![浏览器版 ArcVista](docs/screenshots/plugin-web.png)

## 项目打包

VS Code 运行配置里新增「项目：打包为 txt（zip + 74 78 74 0A）」：

- 通过系统 `zip` 把仓库根目录打包，排除 `.git`、`node_modules`、`dist`、`build`、`coverage`、缓存、日志、`.env` 等常见产物；
- 在 zip 前写入 4 字节头 `74 78 74 0A`（ASCII `txt\n`），输出为 `.txt`；
- 默认输出 `.build/arcvista-<时间戳>.txt`，可用 `npm run package:txt -- --output=<路径>` 或 `ARCVISTA_PACKAGE_OUTPUT` 指定；
- 生成物默认被 `.gitignore` 忽略。

完整忽略列表在 `scripts/package-project.mjs` 的 `IGNORE_PATTERNS`。

## 截图与操作路径

> 按第一次使用 ArcVista 的顺序阅读：插件端从添加项目开始，依次走项目矩阵、系统画像、接口、规范、Wiki、工作流与设置；平台端从管理员登录开始。

### 插件端

#### 1. 添加项目

点击右上角「+ 添加项目」，选择本地目录。插件只读识别根目录的 `package.json` / `pom.xml` / `go.mod` 等清单，自动填入名称与描述；确认后立即在后台开始扫描。

![添加项目](docs/screenshots/plugin-import.png)

*图 1 · 选择目录后会显示识别到的根清单、项目名、类型与可编辑的描述。*

#### 2. 项目总览

扫描期间可以离开页面，任务在本地 Host 继续运行。完成后项目矩阵显示覆盖率、风险数、接口数与最新快照；点击「查看」进入项目。

![项目总览](docs/screenshots/plugin-overview.png)

*图 2 · 项目矩阵与「需要关注 / 最近活动」侧栏；右上角同步状态来自平台健康探测。*

#### 3. 打开项目：概览

进入项目默认是「概览」：健康度、接口、模块、风险、能力覆盖、代码图谱边数，以及在途需求与架构风险。

![项目概览](docs/screenshots/plugin-project-overview.png)

*图 3 · 项目详情头部可切换快照版本、构建代码图谱、版本对比、重新分析与同步到平台。*

#### 4. 系统画像：查看系统架构

分析先写入快照，架构图作为独立后台任务生成；切换快照版本会读取对应版本的架构产物。工具条支持缩放、拖动、类型过滤、节点查找与有向路径追踪。

![系统架构](docs/screenshots/plugin-archify.png)

*图 4 · 架构图由 Archify skill + DSH 模型生成，右侧是入口、鉴权、数据等关键要点。*

##### 4.1 单独生成或重新生成

点击架构工具条上的刷新按钮，可只重跑当前版本的架构：选择模型、上下文范围（扫描事实 / 再加源码片段）和自定义提示词。输出上限与超时在设置中调整。

![单独生成系统架构](docs/screenshots/plugin-architecture-dialog.png)

*图 5 · 手动生成弹窗；自动分析使用默认方案，这里只影响本次生成。*

##### 4.2 节点下钻

点击架构节点，右侧显示上下游与依赖；下钻任务会为这个节点生成子架构，以及职责、入口、依赖、数据、风险和源码证据详情。

![节点下钻](docs/screenshots/plugin-archify-drilldown.png)

*图 6 · 节点下钻弹窗：左侧子架构，右侧服务职责、接口、依赖与证据。*

#### 5. 接口清单与影响面

「接口清单」列出当前快照的端点，并标注服务与鉴权；点击某行的「查看」，会用 GitNexus 查询处理单元、调用方、下游调用和方法级调用链。

![接口清单与影响面](docs/screenshots/plugin-endpoints.png)

*图 7 · 顶部是接口影响面面板，下方是当前快照的 535 个端点清单。*

#### 6. 规范

「规范」按语言给出静态规则结果；展开语言可查看每条规则的判定、证据与建议。

![规范](docs/screenshots/plugin-conventions.png)

*图 8 · Java / React 的规则得分、通过数与提醒数。*

#### 7. 业务 Wiki

「业务 Wiki」列出系统概览、接口地图、领域边界、风险、工作流和各服务说明；展开条目查看正文，开启模型增强后这些条目会由 DSH 模型改写。

![业务 Wiki](docs/screenshots/plugin-wiki.png)

*图 9 · 展开某个服务说明；条目写入项目 `.arcvista/wiki/`。*

#### 8. 工作流

「工作流」读取 Comet / OpenSpec 的 change 产物，展示进行中 / 已归档、任务完成度、阶段分布与 SDD 需求进展。

![工作流](docs/screenshots/plugin-workflow.png)

*图 10 · Comet 变更看板与 SDD 阶段；数据来自项目里的工作流产物。*

#### 9. 设置

设置页集中管理远程同步、平台地址与健康探测、DSH 模型、架构输出上限 / 超时、主题、语言和 Git 提交。同步只发送元数据。

![设置](docs/screenshots/plugin-settings.png)

*图 11 · 远程同步与模型设置；下方「界面」区可切换夜航 / 日间 / 墨蓝 / 跟随系统。*

日间主题效果：

![日间主题](docs/screenshots/plugin-theme-day.png)

*图 12 · 主题切换后的项目总览。*

#### 10. 随包子插件

顶部「插件」进入生态圈页，查看 Comet、Superpowers、OpenSpec、Archify、CodeGraph 的安装状态、版本和实际目录；安装 dsh-arcvista 时依赖随包落地。

![随包子插件](docs/screenshots/plugin-plugins.png)

*图 13 · 插件卡片展示 bundled / vendored 来源，可复制目录排查安装。*

### 平台端

#### 1. 管理员登录

平台是独立的管理端。默认账号 `admin` / `arcvista`，生产环境通过服务端 `ADMIN_USER` / `ADMIN_PASSWORD` 覆盖。

![管理员登录](docs/screenshots/admin-login.png)

*图 14 · 管理员登录：默认账号由服务端环境变量配置，登录后写入会话 Cookie。*

#### 2. 组织交付总览

登录后先看总览：已接入系统、已同步系统、进行中需求与风险需求；下方项目矩阵按最近同步排序。

![组织交付总览](docs/screenshots/admin-dashboard.png)

*图 15 · 组织交付总览：接入 / 同步 / 在途需求 / 风险需求，下方是项目接入矩阵。*

#### 3. SDD 工作流

跨项目查看需求负责人、阶段、进度、已开发 / 剩余天数和交付状态（正常 / 有风险 / 已延期 / 已完成）。

![SDD 工作流](docs/screenshots/admin-sdd.png)

*图 16 · SDD 工作流：跨项目的负责人、阶段、进度与交付状态。*

#### 4. 项目详情

点击项目查看真实快照：系统画像、接口、规范、业务 Wiki 与工作流。数据来自插件同步的 payload，平台不直接读取源码。

![项目详情](docs/screenshots/admin-project.png)

*图 17 · 项目详情：由插件同步的真实快照 payload 渲染，平台不读取源码。*

#### 5. 插件管理

按项目查看能力插件的启用状态、已安装 / 最新版本，并执行安装、启用、停用与升级。

![插件管理](docs/screenshots/admin-plugins.png)

*图 18 · 插件管理：按项目安装、启用、停用与升级能力插件。*

完整交互基线：[`design/prototype/index.html`](design/prototype/index.html)（双击打开，零构建）。

## 目录结构

```text
arc-vista/
├─ plugin/               # DSH 插件端，独立 npm 发布（dsh-arcvista@1.0.0）
├─ platform/
│  ├─ web/               # React + Ant Design 管理端
│  └─ server/            # Node.js + Fastify + MySQL 平台后端
├─ design/prototype/     # v1 交互与视觉基线（可交互 HTML）
├─ docs/
└─ package.json          # pnpm workspace
```

## 当前范围

- **DSH 插件端**：原生 / HTML 目录选择、根清单识别、只读扫描、可选模型增强、`.arcvista/` 快照、业务 Wiki、Comet / OpenSpec 工作流识别、SDD 需求提取、GitNexus 代码图谱与接口影响面、Archify 系统架构（异步生成、按快照版本绑定、节点下钻、手动重生成）、平台同步、三套主题与中英文界面、DSH 运行时桥与随包子插件。
- **平台后端**：管理员登录、项目 / 快照 / 需求 / 插件状态 API、版本 diff、同步 ingest、MySQL 存储与交付状态计算。
- **平台前端**：Ant Design 管理端，包含总览、项目接入、SDD 工作流、插件管理、设置（含 DSH 运行时）。
- **与原型基线仍有差距**：插件市场 / 全局安装抽屉、同步中心、系统库，以及原型中的活动流与交付阶段图表；当前由项目矩阵、最近活动、SDD 看板与插件生态页承担对应信息。

## 当前状态

| 模块 | 状态 |
|---|---|
| `design/prototype` | 可交互，已按最新反馈调整（无侧栏、版本切换 / 对比、五插件入口、插件管理迁移） |
| `plugin` | 已实现：项目注册、只读扫描、DSH 模型增强、`.arcvista/` 快照、业务 Wiki、Comet / OpenSpec 工作流识别、SDD 需求、代码图谱、Archify 系统架构与下钻、Git 提交、平台同步、DSH 运行时桥；已在本机 DSH 安装并跑通 |
| `platform/web` | React + Ant Design 管理端：左侧导航、登录、组织交付总览、项目接入、SDD 工作流、插件管理与设置 |
| `platform/server` | 项目 / 快照 / 需求 / SDD 字段同步、版本 diff、同步 ingest、管理员登录 API + MySQL schema/seed；同步流程用注入 DB 测试覆盖 |
| 五类项目视图 | 系统画像 / 接口清单 / 规范 / 业务 Wiki / 工作流均已由真实快照渲染；代码图谱与接口影响面为可选增强 |
| 插件安装 / 升级 | 平台侧支持按项目启停 / 升级，DSH 运行时支持检查更新、启停与受控安装；插件市场 / 全局安装抽屉仍待补 |

**已验证**

- `pnpm test`：插件 26 个测试、平台 6 个测试通过；
- `pnpm build:web`：React 生产构建通过；
- 插件安装到本机 DSH 后，`/arcvista/health`、项目导入、扫描、DSH 模型增强、快照写盘、可选 Git 提交均已实际跑通（用 CloudMall 的 Git archive 副本验证，未修改原仓库）；
- 使用临时 MySQL 8.0.28（独立 datadir，3308）完成真实联调：插件快照 → 平台 ingest → React 项目详情显示真实快照与需求；本机已有 3306 实例未被修改；
- 在 React 平台点击「添加项目」实际走通：填写本地目录 → 插件导入 / 分析 / 同步 → 平台刷新并打开项目；截图 [add-project.png](docs/screenshots/add-project.png)。详见 [验证记录](docs/verification.md)；
- 平台详情读取 MySQL 中的快照 `payload`：架构图、模块结构、架构风险、DDD、接口清单、规范、业务 Wiki 与工作流摘要均可渲染；
- 版本对比覆盖**端点 / 模块 / 风险级**，并汇总变更接口、受影响服务与代码图谱影响单元；
- 插件从 `docs/comet/specs` 提取 SDD 需求，同步负责人、开始 / 最后活动时间、阶段和验收进度；平台计算已开发 / 剩余天数与交付状态；
- 平台设置页是可操作的插件控制台：按项目安装 / 启用 / 停用 / 升级，状态写入 MySQL，并与项目详情的插件面板联动；
- 设置页的 **DSH 运行时** 区通过插件桥读取真实 profile bundle，支持检查更新、升级、启用 / 停用；安装新 bundle 受 `ARCVISTA_DSH_ALLOWLIST` 限制；
- 代码图谱可选接入 GitNexus：有 `.gitnexus/` 索引时，扫描把跨单元 CALLS / IMPORTS 写入结构图并作为架构上下文；项目详情可一键「构建 / 刷新代码图谱」；
- 接口行的「查看」可打开接口级影响面：GitNexus 路由匹配、处理单元、调用方、下游调用与方法级调用链；
- 插件端生成业务 Wiki 并写入 `.arcvista/wiki/`，随快照同步；开启模型分析时，概览 / 接口 / 领域 / 风险 / 工作流会由 DSH 模型改写为更自然的中文，失败自动回退确定性内容；
- 快照完成后在后台用 Archify skill + DSH 模型生成系统架构图并写入 `.arcvista/archify/vNNN/`，记录阶段、耗时、模型与错误；模型失败直接报错不降级，节点下钻生成子架构与职责 / 入口 / 依赖 / 数据 / 风险 / 证据详情；
- 插件设置支持模型输出上限（8k–384k tokens）与调用超时（1–60 分钟），修改后立即用于摘要、Wiki、架构与下钻等所有分析模型调用。

> 本分支是 v1 重写，不把旧分析器直接搬进来。旧版仍可从 `main` 检出。

## DSH 左侧栏入口

插件安装后，DSH 左侧栏底部的面板列表会出现 ArcVista 图标。点击打开 DSH 内的独立 ArcVista 主面板（`sidebar.panellist` + `main` key `arcvista`），可导入项目、逐个项目分析、切换快照，并查看概览 / 系统画像 / 接口 / 规范 / Wiki / 工作流。

面板直接读取插件本地数据，不跳转外部管理端。外部 React 管理端仍可独立访问：

```js
localStorage.setItem("arcvista.platformUrl", "https://your-arcvista.example.com")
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

一次分析生成一份不可变快照（`#18` 按项目递增）。快照先落盘，系统架构图作为独立后台任务运行：读取随包 Archify skill / schema、扫描事实、关键配置与模块文件路径，由当前 DSH 模型输出 candidate，再经 Archify 校验渲染；有源码证据时使用 `finalize`，无证据时使用 `deliver`。

任务状态写入 `.arcvista/archify/vNNN/status.json`，记录 `queued / running / ready / failed / interrupted`、阶段、进度、耗时、模型、尝试次数与错误，并同步到快照 `payload.architecture`。模型调用、输出校验或渲染失败直接标记失败并保留原因，不降级到扫描图。节点下钻沿用同一管线，生成子架构与详情；手动生成弹窗可选择模型、上下文范围与自定义提示词。

### 代码图谱与影响面

代码图谱支持 Graphify / CodeGraph / GitNexus 三种引擎，设置页切换，默认 Graphify。Graphify 与 GitNexus 运行时随插件内置（macOS x64 / arm64），安装 ArcVista 后无需额外安装。手动建 GitNexus 索引：

```bash
node plugin/subplugins/gitnexus/runtime/node_modules/gitnexus/dist/cli/index.js analyze . --index-only --skip-git --name my-project
```

ArcVista 分析时按所选引擎读取图数据，把跨单元调用/导入写入架构与影响面；没有索引时保持结构推断。项目详情提供「代码图谱」按钮，按需执行索引 → 重新分析 → 刷新快照。

内置 GitNexus 使用 PolyForm Noncommercial 1.0.0 许可，许可证与来源说明见 `plugin/subplugins/gitnexus/LICENSE` 和 `NOTICE`；商业使用需自行确认其许可条款。

### 业务 Wiki 与 SDD 需求

确定性的 Wiki 生成器会产出系统概览、接口地图、领域边界、架构风险、交付工作流、前端单元与服务说明，写入 `.arcvista/wiki/` 并随快照同步。开启模型增强后，核心条目由 DSH 模型改写；模型不可用或输出不合法时回退确定性内容。

插件从 `docs/comet/specs` 提取 SDD 需求（负责人、阶段、验收进度、阻塞原因、开始 / 最后活动时间），同步到平台后由平台计算已开发 / 剩余天数与交付状态；工作流视图同时识别 `openspec/changes`、`docs/openspec/changes`、`.comet/changes` 与 `docs/comet/specs` 中的 change 产物。

### 平台同步与 DSH 运行时桥

同步只发送项目摘要、快照指标、需求与模块 / 接口 / 风险等元数据，不发送源码与 README 原文。远程同步在设置中开启，平台地址需以 `http://` 或 `https://` 开头；开启后每 10 秒探测平台 `/api/health`。

插件通过 `ctx.get("pluginManager")` 暴露真实 bundle 操作。安装新包默认拒绝，需配置：

```bash
ARCVISTA_DSH_ALLOWLIST=comet-dsh-plugin,dsh-superpowers
```

随包子插件：Comet（含 Superpowers、OpenSpec）、Archify、CodeGraph（开源 `dsh-codegraph` 0.1.3，vendored）；离线安装包通过 `bundledDependencies` 携带依赖。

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
