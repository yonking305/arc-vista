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
- 快照完成后在后台用 Archify skill + DSH 模型生成系统架构图，写入 `.arcvista/archify/vNNN/`，记录阶段/耗时/状态；节点下钻生成子架构与详情；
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
GET  /arcvista/api/projects/:id/archify/drilldown?version=%234&node=...
POST /arcvista/api/projects/:id/archify/drilldown?version=%234&node=...
POST /arcvista/api/projects/:id/archify?version=%234
GET  /arcvista/api/projects/:id/impact?path=...&method=...
POST /arcvista/api/projects/:id/codegraph
POST /arcvista/api/projects/:id/sync    { platformUrl?, token?, version? }
GET  /arcvista/api/dsh/bundles
```

## 系统画像

快照写入后，系统架构作为独立后台任务运行：读取随包 Archify skill/schema 与扫描事实、关键配置、模块文件路径，由当前 DSH 模型输出 candidate，再经 Archify 校验渲染；有源码证据时使用 `finalize`，无证据时使用 `deliver`；模型调用或渲染失败直接写 `failed`，保留错误原因，不回退扫描图。任务持续写入 `status.json`（queued/running/ready/failed/interrupted、阶段、进度、耗时、模型、阶段明细、错误），并同步到快照 `payload.architecture`。前端按快照版本轮询状态，完成后原生渲染；节点下钻自动启动同样的子任务，产出子架构和职责/入口/依赖/数据/风险/证据详情。Host 还会启动一个仅绑定 `127.0.0.1` 的完整 Web 入口，使用启动时随机 token，复用同一套 `client.js` 和 API；从 DSH 顶部的「浏览器打开」进入，支持项目/页签/主题深链。手动生成可弹窗选择模型、上下文范围和自定义提示词；模型输出上限（最高 384k）与调用超时（最高 60 分钟）可在设置中动态调整，作用于所有分析模型调用。

## 边界

- 只读扫描，不修改源码；
- `.arcvista/` 之外的 Git 操作只在 `commit: true` 时发生；
- 平台同步只发送项目摘要、快照指标、需求、模块/接口/风险等元数据，不发送源码与 README 原文。
