# v1.0.0 验证记录

日期：2026-11-25

## 环境

- macOS / Node 22
- DSH profile：`desktop`，ArcVista 插件已安装并重装到最新工作区
- 临时 MySQL 8.0.28：`127.0.0.1:3308`，独立 datadir `/tmp/arcvista-mysql`（未使用本机 3306 实例）
- 测试项目：CloudMall 的 `git archive HEAD` 副本（不修改原仓库）

## 自动化

```bash
pnpm test      # 插件 5/5，平台同步 1/1
pnpm check     # 插件/库语法检查
pnpm build:web # Vite 生产构建
```

## 插件 → 平台 → 前端

1. 通过实时插件 API 注册 CloudMall 副本：
   `POST /arcvista/api/projects` → `created: true`
2. DSH 模型增强分析：
   `POST /arcvista/api/projects/cloudmall-e2e/analyze`
   - `model.provider = deepseek-official`
   - `model.model = deepseek-flash`
   - 调用耗时约 2.7s
   - 快照 `#1`，58 接口、14 模块、4 风险、健康度 68
3. 推送到平台：
   `POST /arcvista/api/projects/cloudmall-e2e/sync`
   - 返回 `projectId: 7`、`snapshotId: 19`
4. 平台 MySQL 查询：
   - `GET /api/projects/cloudmall-e2e` 返回真实快照摘要与技术栈
   - `GET /api/projects/cloudmall-e2e/snapshots` 返回 `#1`
5. React 平台：
   - 启动 `platform/server`（连 3308）+ `platform/web` dev server
   - 项目详情读取真实快照 `#18 / #17 / #16` 与 4 个需求
   - 截图：[platform-mysql.png](screenshots/platform-mysql.png)

## 平台「添加项目」桥

React 平台（5173）中的「添加项目」表单已实际走通：

1. 在平台填写本地目录 `/tmp/arcvista-ui-e2e`；
2. 表单调用本地插件（`127.0.0.1:63771/arcvista`）注册项目；
3. 插件执行确定性扫描（测试时关闭模型开关）；
4. 插件将快照同步到平台（`127.0.0.1:8787`）；
5. 平台刷新项目列表并打开项目详情，显示快照 `#1`、健康度 59、1 个接口、2 个模块。

截图：[add-project.png](screenshots/add-project.png)

该流程同时验证了插件 CORS 对 `http://127.0.0.1:5173` 的放行，以及平台 `POST /api/sync/ingest` 的实时写入。

## 平台真实数据 Tab

新增平台接口 `GET /api/projects/:slug/snapshots/:version` 返回快照完整 payload。React 详情页已实际渲染：

- **系统画像**：统计卡、模块结构表、架构风险、DDD 判定；
- **接口清单**：方法 / 路径 / 服务 / 鉴权；
- **规范**：Java 与 React 规则、得分、证据；
- **工作流**：Comet 规范数量与产物目录；
- **业务 Wiki**：仍为占位（插件端尚未生成条目）。

本次用 `payload-demo` 项目验证：3 个接口、2 个模块、1 条风险、Java 60 / React 65、1 份 Comet spec。

架构图用 CloudMall 副本验证：4 客户端、1 网关、6 服务、4 数据组件；点击 `mall-order-service` 后模块表收敛到该单元。

![平台架构图](screenshots/platform-architecture.png)

截图：

| 系统画像 | 接口清单 |
|---|---|
| ![系统画像](screenshots/platform-portrait.png) | ![接口清单](screenshots/platform-api.png) |

| 规范 | 工作流 |
|---|---|
| ![规范](screenshots/platform-conventions.png) | ![工作流](screenshots/platform-workflow.png) |

## 业务 Wiki

插件端新增 Wiki 生成器，按快照产出 13 个条目；开启模型分析时核心条目会由 DSH 模型改写：

- 系统概览
- 接口地图（按服务分组）
- 领域边界与 DDD 判定
- 架构风险与建议
- 交付工作流
- 接入端与页面单元
- 每个后端服务一条服务说明

产物写入 `.arcvista/wiki/*.md` 与 `index.json`，同时进入快照 payload。平台「业务 Wiki」读取真实条目并渲染列表、段落、引用。

模型增强实测：wiki-model 项目模型调用约 7.3 秒，`source = model+scan`，重写 overview / domain / risks / workflow 四个条目；模型失败时保留 `deterministic-scan`。

![业务 Wiki](screenshots/platform-wiki.png)

## 端点 / 模块级版本对比

平台 `GET /api/projects/:slug/diff` 现在同时返回指标 delta 与结构差异：

- 接口：新增、删除、字段变更（服务 / 鉴权 / 契约）
- 模块：新增、删除、字段变更（类型 / 文件 / 规模 / 覆盖 / 风险）
- 风险：新增、删除、字段变更

用 diff-demo 验证：`#1 → #2` 新增 `GET /api/orders/summary`、删除 `POST /api/orders`、新增 `diff-admin` 前端模块。

![版本对比](screenshots/platform-diff.png)

## 平台插件控制台

平台设置页已接真实 `plugin_catalog` / `project_plugins`：

- 按项目查看 8 个插件；
- 安装缺失插件（代码图谱、可观测性、安全守护）；
- 升级旧版本（系统画像 1.2.0 → 1.4.0）；
- 启用 / 停用；
- 状态写入 MySQL，项目详情插件面板联动。

实测将 CloudMall 的系统画像从 1.2.0 升级到 1.4.0，并安装代码图谱；API 返回 `enabled` 与对应版本。

![插件控制台](screenshots/platform-plugins.png)

## DSH 运行时桥

平台设置页的「DSH 运行时」已通过 ArcVista 插件桥接真实 DSH `pluginManager`：

- 读取已安装 bundle（本机为 `dsh-arcvista@1.0.0`）；
- 检查版本：因当前是本地 link 安装，DSH 返回 `not-updatable`，这是预期结果；
- 支持启用 / 停用（ArcVista 自身按钮标记「当前插件」）；
- 升级与安装走真实 `updateBundle` / `installBundle`；
- 安装默认被拒绝，需要 `ARCVISTA_DSH_ALLOWLIST` 或 `ARCVISTA_DSH_ALLOW_INSTALL=1`。

![DSH 运行时](screenshots/platform-dsh-runtime.png)

## 代码图谱

ArcVista 插件可选读取 GitNexus 索引：

- 给 CloudMall 副本建立索引：4,917 nodes / 11,394 edges / 300 flows；
- 扫描时读取跨单元 CALLS / IMPORTS，过滤跨语言误报后写入 `map.edges`；
- 平台显示「调用链 N 条」和真实索引统计；无索引时仍标注「结构推断」；
- 插件新增 `POST /api/projects/:id/codegraph` 按需建索引。

![代码图谱架构图](screenshots/platform-codegraph.png)

## 一键构建代码图谱

项目详情系统画像提供「构建 / 刷新代码图谱」按钮，实际流程为：

1. `POST /api/projects/:id/codegraph` 建 GitNexus 索引；
2. `POST /api/projects/:id/analyze` 重新生成快照；
3. `POST /api/projects/:id/sync` 推送到平台；
4. 平台自动选择新快照并刷新架构图。

用 `buildgraph` 项目实测：点击后从 `#3` 刷新到 `#4`，按钮变为「刷新代码图谱」。该项目没有跨单元调用，因此仍显示结构推断；CloudMall 索引则显示调用链。

## 架构节点影响面

点击架构图节点后展示：

- 选中单元的模块数、接口数；
- 直接下游调用与调用次数；
- 直接上游依赖；
- 2 跳影响范围（受影响单元列表）；
- 点击依赖单元可跳转选中；
- 没有代码图谱时展示结构上下游并标注「推断」。

![节点影响面](screenshots/platform-impact.png)

## 接口级影响面

接口清单每行提供「影响」按钮：

- 通过 `/api/projects/:id/impact?path=...&method=...` 查询；
- 匹配 GitNexus `Route`，路径参数归一化；
- 返回 `FETCHES` 调用方、`HANDLES_ROUTE` 处理单元、跨文件 `CALLS` 下游；
- 平台弹窗展示处理单元、调用方、下游调用。

用 ArcVista 自身索引验证 `/api/projects`：处理单元 1、调用方 1、下游 0、方法调用 5 条（buildApp → delta / normalizeProject / parsePayload / get / diffItems）。

![接口影响面](screenshots/platform-endpoint-impact.png)

![方法级调用](screenshots/platform-method-impact.png)

## 版本对比的受影响接口

版本对比在结构差异下方增加「本次版本影响」：

- 变更接口数；
- 受影响服务；
- 变更模块数；
- 通过 GitNexus 批量影响查询得到的受影响单元。

用 mock diff + 真实插件批量影响接口验证：

- 3 个变更接口；
- 1 个受影响服务；
- 2 个受影响单元（平台前端 / 平台后端）。

![版本对比影响](screenshots/platform-diff-impact.png)

## DSH 侧栏入口

插件新增 Client half，注册到 `sidebar.footer.action`：

- 宽侧栏显示 ArcVista 名称；
- 折叠栏显示图标；
- 点击切换到 DSH 中央 ArcVista 主面板（`sidebar.panellist` + `main` key `arcvista`），不跳转外部页面、不使用抽屉；
- 主面板提供项目列表、文件夹选择、导入/移除、设置、分析、快照切换、版本对比、代码图谱、接口影响面、平台同步和六类详情视图。
- 面板读取 `/arcvista/api/projects`，支持导入并分析本地项目。

运行时 Slot 检查：`sidebar.footer.action` 的 occupants 包含 `arcvista`，状态 `active`。

## 管理端登录

平台已加单管理员会话：

- 默认账号：`admin` / `arcvista`
- 登录成功后写入 HttpOnly 会话 Cookie
- 所有管理 API（除 health / sync / login）要求登录
- 插件同步继续使用 `SYNC_TOKEN`，不受管理员 Cookie 影响
- 设置页提供退出登录

![管理端登录](screenshots/platform-login.png)

![管理端看板](screenshots/platform-admin-dashboard.png)

## React + Ant Design 管理端

三个独立部分：DSH 插件端（用户本地）、平台后端（API + MySQL）、平台前端（管理员）。平台前端已从深色展示型界面改为 React + Ant Design 管理系统：

- 登录页：管理员登录；
- 左侧导航：总览 / 项目接入 / SDD 工作流 / 插件管理 / 设置；
- 总览：接入、同步、在途需求、风险统计 + 项目接入矩阵；
- 项目详情：Ant Tabs 保留系统画像 / 接口 / 规范 / Wiki / 工作流；
- SDD 工作流：跨项目需求、负责人、阶段、进度、更新时间；
- 插件管理：按项目启停 / 升级。

![管理端总览](screenshots/admin-dashboard.png)

![SDD 工作流](screenshots/admin-sdd.png)

## SDD 需求同步与交付状态

- 插件从 `docs/comet/specs` 提取需求，写进快照 payload；
- 同步时把 requirements 一起发送到平台；
- 平台计算：
  - 已开发天数 = 今天 - `started_at`
  - 剩余天数 = `target_at` - 今天
  - 正常 / 有风险 / 阻塞 / 已延期 / 已完成 / 待设置
- 管理端 SDD 页展示真实字段。

实测 Comet 副本同步 8 条需求；示例 `REQ-2413` 已延期、`REQ-2409` 有风险。

## 其他证据

- 可选 Git 提交：临时 Git 仓库生成 `chore(arcvista): snapshot #3`，只提交 `.arcvista/`。
- 同步隐私：请求 body 不含本地绝对路径、README 原文或 Git 状态；有测试覆盖。
- 平台同步测试使用注入 DB，不依赖本机 MySQL；另有上述真实 MySQL 联调。

## 清理

- 已删除实时测试项目 `live-fixture` / `cloudmall-e2e` 的插件注册项；
- 临时 MySQL 与测试副本位于 `/tmp`，验证后停止并清理；
- 本机已有的 3306 MySQL 实例未被修改。

## 模型驱动的系统架构与下钻（2026-11-30）

- 快照先写入，架构图作为独立后台任务启动；状态文件持续记录 `queued/running/ready/failed/interrupted`、阶段、进度、起止时间、耗时、模型、尝试次数与阶段耗时；
- 架构任务读取随包 Archify skill/schema、扫描事实、关键配置与模块文件路径，由 scoped DSH Agent 通过 `archify` 工具调用官方 CLI（`validate` → `finalize`/`deliver`）；有源码证据时走 `archify finalize --repo-root`，无证据走 `deliver`；Agent 失败、输出校验或渲染失败直接记录 `failed`，错误保留原因，不读取、不引用任何已有图，也不降级到参考图或扫描图；
- 下钻任务沿用同一管线，产出子架构 + 职责/入口/依赖/数据/风险/证据详情，独立状态与耗时；
- 浏览器验证：手动生成弹窗（模型/上下文/自定义提示词）、运行中阶段与实时耗时、完成后 15 组件富架构图、节点下钻子图与详情弹窗均正常；切换节点/版本不会串状态；扫描器补充小程序/Python 后，codespace 识别到 16 个模块，模型上下文关系显示真实模块名；模型失败时状态直接为 failed 并展示原因；设置中的输出上限（最高 384k）与超时（最高 60 分钟）会传入摘要、Wiki、架构与下钻等所有分析模型调用。
- 截图：[plugin-archify.png](screenshots/plugin-archify.png)、[plugin-archify-drilldown.png](screenshots/plugin-archify-drilldown.png)、[plugin-codegraph.png](screenshots/plugin-codegraph.png)、[plugin-graphify-report.png](screenshots/plugin-graphify-report.png)、[plugin-compare.png](screenshots/plugin-compare.png)、[plugin-compare-report.png](screenshots/plugin-compare-report.png)、[plugin-web.png](screenshots/plugin-web.png)；
- 插件测试 129/129 通过（Web Server token/静态资源/API 代理、fake model stream 生成、失败直报、下钻、宿主中断、HTTP 绑定、Graphify 图/报告、版本对比、README 描述、项目状态与移除保护、子插件清单/校验/安装/卸载、架构长标签/上下文限制、Archify schema/tool prompt、阶段输入/输出详情、插件直驱模型工具循环 + Archify 工具（validate/deliver/finalize、诊断迭代、命令白名单、无工具调用回退）、candidate 归一化与 viewBox 清理）；架构画布在 day/night 主题下分别验证为浅色暖纸与深色节点；浏览器版已验证项目列表、系统画像、Graphify 关系图、深链、刷新保留 token、无 token/无效 token 错误页。真实 DSH 模型输出需在应用 Host 中运行验证。

## 项目类型、标签与模块配置（2026-12-08）

- 自动化验证：
  - `pnpm test`：插件 146/146、平台 13/13 通过；
  - `pnpm check`：插件全部 `node --check` 通过；
  - `pnpm build:web`：Vite 生产构建通过。
- 覆盖点：
  - 项目类型/标签归一化、默认模块矩阵、概览强制启用；
  - 项目记录迁移（旧记录按 `type + stack` 推断一次，幂等）；
  - `GET /api/config`、创建项目带类型/标签、`PATCH /projects/:id/config` 四种语义、`needsReanalysis`、关闭代码图谱后 `/codegraph` 409；
  - 分析裁剪：关闭接口/规范/图谱/画像/Wiki 后对应 payload 为空，工作流关闭仍保留需求；
  - 平台 ingest 写入 `project_type / tags / enabled_modules`，读取时解析 JSON，旧客户端缺字段时用 `COALESCE` 保留旧值；
  - 插件同步 payload 带项目类型、标签与启用模块，仍不含本地路径/README。
- 待人工验证：DSH 面板与浏览器版的导入弹框、模块弹层、设置矩阵、平台详情页签需要重启 DSH Host（Host half 改动不会热加载）后走一遍；自动化测试无法覆盖真实 React 渲染。
