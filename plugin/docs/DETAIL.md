# ArcVista · 观界

ArcVista 在本地看清系统，在平台让组织看清项目。

## 侧栏入口

安装后 DSH 左侧栏全局面板列表出现 ArcVista 图标。点击切换到 DSH 中央主面板：查看项目、打开系统原生文件夹选择器、识别根目录清单并解析项目名/类型/技术栈、导入/移除、设置、分析、快照切换、版本对比、代码图谱、接口影响面、平台同步和六类详情视图。

## 当前版本（1.0.0）

插件端提供本地项目注册、只读扫描、可选 DSH 模型增强、`.arcvista/` 快照、SDD 需求提取与平台同步 API。

- 导入本地目录；
- 扫描单元、模块、接口、规范线索、DDD 线索与风险；
- 从 `docs/comet/specs` 提取 SDD 需求、负责人与时间；
- 可选调用 DSH 当前默认模型补充摘要与 Wiki；
- 快照写入项目 `.arcvista/`，可选 Git 提交；
- 每次分析用 Archify 生成系统架构图，写入 `.arcvista/archify/vNNN/` 并绑定快照版本与状态；
- 通过平台 API 同步项目、快照与需求元数据（不含源码）。

## 接口

插件挂载在 `/arcvista`：

```text
GET  /arcvista/health
GET  /arcvista/api/projects
POST /arcvista/api/projects            { path, name? }
POST /arcvista/api/projects/:id/analyze { useModel?, commit? }
GET  /arcvista/api/projects/:id
GET  /arcvista/api/projects/:id/snapshots
GET  /arcvista/api/projects/:id/snapshots/:version
GET  /arcvista/api/projects/:id/diff?from=...&to=...
GET  /arcvista/api/projects/:id/archify?version=%234
POST /arcvista/api/projects/:id/archify?version=%234
GET  /arcvista/api/projects/:id/impact?path=...&method=...
POST /arcvista/api/projects/:id/codegraph
POST /arcvista/api/projects/:id/sync    { platformUrl?, token?, version? }
GET  /arcvista/api/dsh/bundles
```

## 系统画像

每次分析在写完扫描、需求、规范与 Wiki 后，用 Archify 为对应快照生成一次系统架构图，写入 `.arcvista/archify/vNNN/`（`candidate.json`、`architecture.html`、`status.json`），并把 `status/version/generatedAt` 写入快照 `payload.architecture`。前端按当前快照版本读取该版本产物，用 ArcVista 模板原生渲染：缩放、拖拽、节点高亮、上下游、类型过滤、节点查找与有向路径追踪。未生成、生成中或失败时显示对应状态和单独重试入口；不会读取未绑定版本的 `.archify/` 目录。

## 边界

- 只读扫描，不修改源码；
- `.arcvista/` 之外的 Git 操作只在 `commit: true` 时发生；
- 平台同步只发送项目摘要、快照指标、需求、模块/接口/风险等元数据，不发送源码与 README 原文。
