# ArcVista · 观界

> 插件端在本地看清系统，平台端让组织看清项目。

**v1.0.0** — 代码库从旧版单插件重写为「插件端 + 平台端」。旧实现保留在 `main` 分支；本分支不保证向后兼容。

![所有项目](design/prototype/preview/overview.png)

## 两端

```text
arc-vista/
├─ plugin/               # DSH 插件端，独立 npm 发布（dsh-arcvista@1.0.0）
├─ platform/
│  ├─ web/               # React + Vite 平台前端
│  └─ server/            # Node.js + Fastify + MySQL 平台后端
├─ design/prototype/     # v1 交互与视觉基线（可交互 HTML）
├─ docs/
└─ package.json          # pnpm workspace
```

- **插件端**：在 DSH 内运行，负责本地目录、只读分析、`.arcvista/` 快照、Git 提交与平台同步；保留独立 npm 发布能力。
- **平台端**：React 前端 + Node/MySQL 后端，接收项目、快照、需求与插件状态等元数据，不接触源码。

## 这一版对齐的产品需求

- 没有左侧工作台，**进入即所有项目总看板**；右上角是「添加项目」+「系统设置」。
- 项目详情页支持**版本切换**与**版本对比**（基线/对比、健康度/接口/模块/风险/覆盖 delta、变更摘要）。
- 项目能力固定为五个插件入口：
  - 系统画像（包含模块结构、分层下钻、漂移）
  - 接口清单
  - 规范（按语言提供）
  - 业务 Wiki
  - 工作流（Comet / SDD 产物）
- 插件安装、启用、升级、配置迁移到**设置 → 插件管理**；项目里只显示插件缺口与入口。
- 移除旧的「能力」业务 Tab 与「模块结构」独立 Tab。

完整交互基线：[`design/prototype/index.html`](design/prototype/index.html)（双击打开，零构建）。

| 项目详情 | 版本对比 |
|---|---|
| ![项目详情](design/prototype/preview/project.png) | ![版本对比](design/prototype/preview/compare.png) |

## 当前状态

| 模块 | 状态 |
|---|---|
| `design/prototype` | 可交互，已按最新反馈调整（无侧栏、版本切换/对比、五插件入口、插件管理迁移） |
| `plugin` | v1 基础：DSH Host 路由 + npm 发布配置；**分析能力按插件后续迁入** |
| `platform/web` | React 骨架：项目看板、项目详情、版本切换/对比、设置/插件；插件数据 Tab 暂为占位 |
| `platform/server` | 可运行 API 骨架 + MySQL schema/seed：项目、快照、需求、插件状态、版本 diff |
| 插件安装 / 模型分析 / 同步鉴权 | 待后续版本 |

> 本分支先定结构与需求，不把旧分析器直接搬进来。旧版仍可从 `main` 检出。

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

安装后 DSH Host 会挂载 `/arcvista`（v1 基础健康面）。发布 npm：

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

1. 插件端：目录导入 + 扫描 + 模型分析 + `.arcvista/` + Git。
2. 平台：同步令牌、快照接收、项目/需求写入。
3. 五个能力插件依次接入；每个插件独立版本、可安装/升级。
4. 版本对比补端点级 / 模块级 diff。
5. 内网离线安装与 npm 发布流水线。

## 名字

产品名确定为 **ArcVista · 观界**。不再纠结候选名。
