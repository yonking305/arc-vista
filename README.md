# ArcVista · 观界

> 插件端在本地看清系统，平台端让组织看清项目。

**v1.0.0** — 代码库从旧版单插件重写为「插件端 + 平台端」。旧实现保留在 `main` 分支；本分支不保证向后兼容。

![管理端总览](docs/screenshots/admin-dashboard.png)

## 三个独立部分

```text
DSH 插件端（用户）  →  平台后端 API + MySQL  →  平台前端（管理员）
```

- **DSH 插件端**：用户在 DSH 内导入本地项目、分析、生成快照，并通过同步按钮把元数据推送到平台。
- **平台后端**：接收插件同步的项目、快照、SDD 需求与插件状态，写入 MySQL；不直接读取用户源码。
- **平台前端**：管理员登录后查看所有已接入系统、同步状态、SDD 工作流与交付健康度。

插件端的 DSH 面板是本地操作工具；平台前端是跨系统管理视图，两者不互相嵌套。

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

- **DSH 插件端**：本地项目导入、扫描、可选模型增强、`.arcvista/` 快照、Git、SDD 需求提取、同步按钮；DSH 内中央主面板，按设计原型采用暖夜色 / 黄铜分隔线 / 衬线标题的视觉系统。
- **平台后端**：管理员登录、项目/快照/SDD 需求/插件状态 API、MySQL 存储。
- **平台前端**：Ant Design 管理端，包含总览、项目接入、SDD 工作流、插件管理、设置。
- **暂未完整对齐原型**：插件市场/安装抽屉、同步中心、系统库、导入向导、版本对比、主题切换、原型中的活动流/交付阶段图表。

原型的交互和视觉仍是目标基线，但当前实现不是逐项完整还原。

完整交互基线：[`design/prototype/index.html`](design/prototype/index.html)（双击打开，零构建）。

| 项目详情 | 版本对比 |
|---|---|
| ![项目详情](design/prototype/preview/project.png) | ![版本对比](design/prototype/preview/compare.png) |

## 当前状态

| 模块 | 状态 |
|---|---|
| `design/prototype` | 可交互，已按最新反馈调整（无侧栏、版本切换/对比、五插件入口、插件管理迁移） |
| `plugin` | 已实现：项目注册、只读扫描、可选 DSH 模型增强、`.arcvista/` 快照、可选 Git 提交、平台同步 API；已在本机 DSH 安装并跑通 |
| `platform/web` | **React + Ant Design 管理端**：左侧导航、登录、组织交付总览、项目接入、SDD 工作流、插件管理与设置；SDD 页显示负责人、阶段、进度、已开发天数、剩余天数、正常/风险/延期；项目详情保留系统画像 / 接口 / 规范 / Wiki / 工作流数据 |
| `platform/server` | 项目/快照/需求/SDD 字段同步、版本 diff、同步 ingest、管理员登录 API + MySQL schema/seed；同步流程用注入 DB 测试覆盖 |
| 五类能力插件 | 系统画像 / 接口清单 / 规范 / 业务 Wiki / 工作流：入口已定，深度规则与产品化仍在后续 |
| 插件安装/升级 UI | 插件已可安装到 DSH；插件的平台侧安装/升级控制台待后续 |

**已验证**

- `pnpm test`：插件 5 个测试 + 平台同步 1 个测试通过；
- `pnpm build:web`：React 生产构建通过；
- 插件安装到本机 DSH 后，`/arcvista/health`、项目导入、扫描、DSH 模型增强、快照写盘、可选 Git 提交均已实际跑通（用 CloudMall 的 Git archive 副本验证，未修改原仓库）；
- 使用临时 MySQL 8.0.28（独立 datadir，3308）完成真实联调：插件快照 → 平台 ingest → React 项目详情显示真实快照与需求；本机已有 3306 实例未被修改。
- 在 React 平台点击「添加项目」实际走通：填写本地目录 → 插件导入/分析/同步 → 平台刷新并打开项目；截图 [add-project.png](docs/screenshots/add-project.png)。详见 [验证记录](docs/verification.md)。
- 平台详情已读取 MySQL 中的快照 `payload`：架构图、模块结构、架构风险、DDD、接口清单、规范、业务 Wiki 与工作流摘要均可渲染。
- 版本对比已扩展到**端点 / 模块 / 风险级**：新增 / 删除 / 变更，字段变化（服务、鉴权、文件数、覆盖、严重度等）逐条展示。
- 版本对比新增「本次版本影响」：变更接口、受影响服务、代码图谱影响单元。
- 插件从 `docs/comet/specs` 提取 SDD 需求，同步负责人、开始/最后活动时间、阶段和验收进度；平台计算已开发/剩余天数与交付状态。
- 平台设置页已是可操作的插件控制台：按项目安装 / 启用 / 停用 / 升级，状态写入 MySQL，并与项目详情的插件面板联动。
- 设置页新增 **DSH 运行时** 区：通过插件桥读取真实 profile bundle，支持检查更新、升级、启用 / 停用；安装新 bundle 受 `ARCVISTA_DSH_ALLOWLIST` 限制。
- 代码图谱可选接入 GitNexus：有 `.gitnexus/` 索引时，架构图用跨单元 CALLS / IMPORTS 边替换部分结构推断，并显示真实索引统计。
- 项目详情提供「构建 / 刷新代码图谱」按钮：按需索引 → 重新分析 → 同步 → 刷新到最新快照。
- 点击架构节点显示该单元的下游调用、上游依赖、2 跳影响范围和模块 / 接口计数；没有代码图谱时回退为结构上下游。
- 接口清单支持接口级影响面：GitNexus 路由匹配、处理单元、调用方、下游调用与方法级调用链。
- 插件端生成业务 Wiki：系统概览、接口地图、领域边界、风险、工作流、前端单元与后端服务说明，写入 `.arcvista/wiki/` 并随快照同步；开启模型分析时，概览 / 接口 / 领域 / 风险 / 工作流会由 DSH 模型改写为更自然的中文，失败自动回退确定性内容。
- 架构图的数据来自插件扫描：客户端 / 网关 / 服务 / 数据层，网关路由与服务归属是**结构推断**；代码图谱插件接入后再补真实方法级依赖。
- 快照完成后在后台用 Archify skill + DSH 模型生成系统架构图并写入 `.arcvista/archify/vNNN/`，记录阶段、耗时与状态；提取 authored SVG 用 ArcVista 模板原生绘制（无 iframe），节点下钻同样生成子架构与详情。

> 本分支是 v1 重写，不把旧分析器直接搬进来。旧版仍可从 `main` 检出。

## DSH 左侧栏入口

插件安装后，DSH 左侧栏底部 Settings 旁会出现 ArcVista 图标 / 名称，点击打开 DSH 内的独立 ArcVista 主面板（中央窗口），可导入项目、逐个项目分析、切换快照并查看概览 / 系统画像 / 接口 / 规范 / Wiki / 工作流。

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

## 架构与数据

- [架构说明](docs/architecture.md)
- [平台数据模型](docs/data-model.md)

## 版本策略

- 仓库版本：`1.0.0`。
- 插件包版本：`dsh-arcvista@1.0.0`，独立发布。
- 平台前端 / 后端各自 1.0.0，共用工作区。
- 项目快照版本按项目递增（`#18`），与仓库版本无关。

## 下一步

1. 在 Comet state 中补充人工目标日期后的 ETA 校准。
2. 代码图谱增量刷新与端点级影响面。
3. 离线包与 npm 发布流水线。


## 名字

产品名确定为 **ArcVista · 观界**。不再纠结候选名。
