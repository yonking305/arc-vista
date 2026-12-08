# ArcVista · 观界

ArcVista 在本地看清系统，在平台让组织看清项目。

## 侧栏入口

安装后 DSH 左侧栏全局面板列表出现 ArcVista 图标。点击切换到 DSH 中央主面板：所有项目与导入（系统原生文件夹选择器、根目录清单识别并自动填入名称、类型、技术栈与可编辑的描述）、移除、后台分析与进度、设置（远程同步、10 秒健康心跳、模型、主题、中英文）、快照切换、版本对比与对比报告、插件生态圈，以及概览 / 系统画像 / 代码图谱 / 接口清单 / 规范 / 业务 Wiki / 工作流七个详情视图；接口清单只在项目里解析到后端代码时出现。顶栏的「在浏览器打开 ArcVista」用同一份 UI 在浏览器打开完整面板：只绑定 `127.0.0.1`，用启动时随机 token 校验 API 与健康检查，复用同一套 `client.js` 与 API，支持项目、页签与主题深链。

## 当前版本（1.0.2）

插件端提供本地项目注册、只读扫描、可选 DSH 模型增强、`.arcvista/` 快照、业务 Wiki、SDD 工作流与平台同步 API。核心包保持轻量：Comet、Superpowers、OpenSpec、Archify、Graphify 作为生态圈子插件按需从平台下载，校验 SHA-256 后安装到 `~/.dsh/arcvista/packages/`。

- 导入本地目录，只读识别根清单（`package.json` / `pom.xml` / `go.mod` 等）；
- 扫描单元、模块、接口、规范线索、DDD 线索与风险；
- 可选调用 DSH 当前默认模型补充摘要与观察项，并改写业务 Wiki；模型不可用时保留确定性内容；
- 快照写入项目 `.arcvista/`（`profile.json`、`manifest.json`、`wiki/`、`snapshots/vNNN.json`），可选 Git 提交；
- 快照完成后在后台生成系统架构图，见下一节；
- 实时读取 Comet Native/Classic、OpenSpec 与自定义工作流产物，展示 change、阶段、验收与归档，内置 SDD/Comet 说明抽屉；
- 通过平台 API 同步项目、快照、需求与工作流 change 摘要（不含源码、README 原文与本地路径）。

## 系统画像

快照写入后，架构图作为独立后台任务运行。插件先把扫描事实、关键配置与模块文件路径（可选再加源码片段）组成事实包，再由当前 DSH 模型真正编写 candidate：插件通过 `llm.stream` 提供唯一的 `archify` 工具，模型经它提交 candidate 与命令，插件执行官方 Archify CLI（`validate` → `deliver` / `finalize`）并把紧凑诊断回填为工具结果，模型据此迭代，最多 8 轮，整体受模型超时约束；只有显式选择时才传递 `reasoningEffort`。

成功后产物写入 `.arcvista/archify/vNNN/`（`candidate.json`、`architecture.html`），`status.json` 记录状态（queued/running/ready/failed/interrupted）、阶段与耗时、模型、生成方式、诊断与错误，并同步到快照 `payload.architecture`；前端按快照版本轮询，完成后原生渲染。模型没有完成工具循环时回退到确定性扫描图并标记 `source: scan-fallback`，回退也失败才写 `failed`。节点下钻用同样的工具循环生成子架构与节点详情（职责、入口、数据、依赖、风险、证据），主架构与子架构都可单独重新生成。手动生成可在弹窗里选择模型、上下文范围（扫描事实 / 再加源码片段）与自定义提示词；模型输出上限（最高 384k tokens）与调用超时（最高 60 分钟）在设置里调整，对所有分析模型调用生效。工具栏会标注本次的生成方式（「模型作者 + Archify 校验」或「扫描图」），点击可看实际来源、模型、阶段耗时、诊断与产物路径。

## 工作流

工作流视图读取项目内实时产物（`docs/comet/changes`、`docs/comet/archive`、`openspec/changes`、`docs/openspec/changes`、`.comet/changes`），不再把 `docs/comet/specs` 当作 change 列表。阶段、验收与归档由 Comet Runtime 维护，页面只读展示；快照只保留轻量摘要，同步时随快照一起推送。

## 接口

插件挂载在 `/arcvista`，主要路由：

```text
GET  /arcvista/health
GET  /arcvista/api/platform/health
GET  /arcvista/api/capabilities
GET  /arcvista/api/projects
POST /arcvista/api/projects                        { path, name?, description? }
GET  /arcvista/api/projects/:id
DELETE /arcvista/api/projects/:id                  { remove?: [".arcvista" | ".comet" | "graphify-out"] }
POST /arcvista/api/projects/:id/analyze            { useModel?, commit?, modelSelection?, maxTokens?, modelTimeoutMs? }
GET  /arcvista/api/projects/:id/snapshots
GET  /arcvista/api/projects/:id/snapshots/:version
GET  /arcvista/api/projects/:id/workflow           ?refresh=1
GET  /arcvista/api/projects/:id/workflow/change    ?id=...
GET  /arcvista/api/projects/:id/workflow/guide
GET  /arcvista/api/projects/:id/workflow/assets/:file
GET  /arcvista/api/projects/:id/archify            ?version=%234
POST /arcvista/api/projects/:id/archify            { version?, modelSelection?, contextMode?, customPrompt?, maxTokens?, modelTimeoutMs? }
GET  /arcvista/api/projects/:id/portrait           ?version=%234
GET  /arcvista/api/projects/:id/archify/drilldowns ?version=%234
GET|POST /arcvista/api/projects/:id/archify/drilldown  ?version=%234&node=...&path=[...]
POST /arcvista/api/projects/:id/artifacts/open     { version }
GET  /arcvista/api/projects/:id/diff               ?from=...&to=...
GET  /arcvista/api/projects/:id/compare-reports
GET|POST /arcvista/api/projects/:id/compare-report ?from=...&to=...
GET|POST /arcvista/api/projects/:id/codegraph
GET  /arcvista/api/projects/:id/graphify/graph
GET  /arcvista/api/projects/:id/graphify/report
POST /arcvista/api/projects/:id/graphify/open
POST /arcvista/api/projects/:id/sync               { platformUrl?, token?, version? }
GET  /arcvista/api/directory                       ?path=...
GET  /arcvista/api/directory/native
POST /arcvista/api/directory/describe              { path, name? }
POST /arcvista/api/open-web                        { projectId?, tab?, theme? }
GET  /arcvista/api/models
POST /arcvista/api/models/check                    { modelSelection?, timeoutMs? }
GET  /arcvista/api/dsh/bundles
GET  /arcvista/api/dsh/bundles/:name/versions
POST /arcvista/api/dsh/bundles/install             { spec }（需 allowlist）
POST /arcvista/api/dsh/bundles/:name/enabled       { enabled }
POST /arcvista/api/dsh/bundles/:name/update        { version }
GET  /arcvista/api/subplugins                      ?packageUrl=...
POST /arcvista/api/subplugins/install              { ids, packageUrl }
GET  /arcvista/api/subplugins/install/:jobId
POST /arcvista/api/subplugins/uninstall            { ids }
```

## 边界

- 只读扫描，不修改源码；
- `.arcvista/` 之外的 Git 操作只在 `commit: true` 时发生；
- 模型只接收事实包（README 摘要、文件路径、关键配置、可选源码片段，密钥会脱敏），且只有开启模型分析或生成架构图时才发起模型请求；
- 平台同步只发送项目摘要、快照指标、需求、模块/接口/风险与工作流 change 元数据，不发送源码、README 原文与本地路径；
- 禁用插件后侧栏入口与 `/arcvista` API 消失，已写入项目 `.arcvista/` 的产物保留。
