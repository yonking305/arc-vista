# ArcVista · 观界

ArcVista 在本地看清系统，在平台让组织看清项目。

## 侧栏入口

安装后 DSH 左侧栏全局面板列表出现 ArcVista 图标，点击切换到 DSH 中央主面板。顶部可以切换快照、打开版本对比、重新分析，并进入插件生态圈与设置；「在浏览器打开 ArcVista」用同一份 UI 在浏览器打开完整面板，只绑定 `127.0.0.1`，用启动时随机 token 校验，支持项目、页签与主题深链。

详情视图：

- 概览：健康度、模块、风险、能力覆盖、代码图谱边数、在途需求与架构风险；
- 系统画像：见「系统画像」；
- 代码图谱：见「代码图谱」；
- 接口清单：方法、路径、服务、鉴权与影响，点「查看」打开接口影响面；没有后端代码的项目自动隐藏该 Tab；
- 规范：按语言给出静态规则得分，展开可看每条规则的判定、证据与建议；
- 业务 Wiki：系统概览、接口地图、领域边界、风险、工作流与各服务说明；
- 工作流：见「工作流」。

## 当前能力

插件端独立发布为 npm 包 `dsh-arcvista`：本地项目注册、只读扫描、可选 DSH 模型增强、`.arcvista/` 快照、业务 Wiki、SDD 工作流与平台同步 API，核心包只保留轻量运行时。

- 导入本地目录（系统原生文件夹选择器），只读识别根清单（`package.json` / `pom.xml` / `go.mod` 等），自动填入可编辑的名称与描述，并推断项目类型与技术栈；
- 只读扫描单元、模块、接口、规范线索、DDD 线索与风险；
- 可选调用 DSH 当前默认模型补充摘要与观察项，并改写业务 Wiki 的核心条目；模型不可用时退回确定性内容；
- 写入项目 `.arcvista/` 快照（profile / snapshot / manifest / wiki），可选 Git 提交（仅 `commit: true`）；
- 快照完成后由后台生成系统架构图，见「系统画像」；
- 业务流程：默认用 Archify 生成流程图（工作流 candidate 经官方 CLI validate/deliver/finalize，产物 `.arcvista/process/archify/<业务id>/flow.html`），也可切换「模型直出」；点节点在浮动弹框里改标题/说明/阶段、加需求或连线；- 业务流程：识别可流程化的业务域（领域模块级），或手动添加业务（名称 + 可选关键领域目录）；模型按固定阶段生成结构化流程图，页面可编辑节点/连线并给节点追加需求条目，重新生成时按标题保留需求；
- 实时扫描 Native / Classic / OpenSpec / 自定义工作流产物，展示 change、阶段、负责人、验收进度、预计结束与归档；
- 向平台推送项目、快照与需求元数据（不含源码），同步时携带清洗后的 workflow change 摘要，平台据此写入 `workflow_changes` 并提供月度指标与 SDD 交付看板。

## 系统画像

初始架构生成和架构下钻由插件直接驱动模型工具循环，不依赖 Host 的 scoped Agent 工具调度：

- 插件把扫描事实、关键配置、模块文件路径（可选再加源码片段）与 README 摘要组成事实包，通过 `llm.stream` 把系统提示词、事实包和唯一的 `archify` 工具 schema 发给当前模型；
- 模型在流里发起 `archify` 工具调用（`candidate` + `command`：`validate` / `deliver` / `finalize`，下钻另带 `detail`）；
- 插件执行官方 Archify CLI，落盘 `candidate.json` 与 `architecture.html`（下钻另有 `detail.json`），把紧凑诊断作为 tool result 回填，模型据此继续调用；
- 最多 8 轮，受架构模型总时长约束；只有模型选择里显式指定 `reasoningEffort` 才传入，否则沿用 DSH/provider 默认值；
- 模型没有完成工具循环时，回退到扫描事实生成的确定性候选（`source: scan-fallback`）并保留失败原因；回退也失败才写 `failed`。

产物写入 `.arcvista/archify/vNNN/`，`status.json` 记录状态（queued/running/ready/failed/interrupted）、阶段与耗时、模型、生成方式、诊断与错误，并同步到快照 `payload.architecture`；前端按快照版本轮询，完成后原生渲染，工具栏标注本次生成方式（「模型作者 + Archify 校验」/「扫描图」）。节点下钻生成子架构与节点详情（职责、入口、数据、依赖、风险、证据），主架构与子架构都能单独重新生成。手动生成可在弹窗里选择模型、上下文范围（扫描事实 / 再加源码片段）与自定义提示词；模型输出上限（最高 384k tokens）与调用超时（最高 60 分钟）在设置里调整，作用于所有分析模型调用。系统画像始终使用模型生成；设置里的「使用模型增强摘要与 Wiki」只控制摘要与 Wiki 是否再调用模型。

## 工作流

工作流视图读取项目内实时产物：`docs/comet/changes`、`docs/comet/archive`、`openspec/changes`、`docs/openspec/changes`、`.comet/changes`，覆盖 Comet Native/Classic、OpenSpec 与自定义工作流，不再把 `docs/comet/specs` 当成 change 列表。页面包含 KPI、Changes Explorer、生命周期 / 产物 / 验收与右侧任务 / Git，并内置 SDD/Comet 说明抽屉（流程图与页面示意）。阶段、验收与归档由 Comet Runtime 维护，页面只读展示；快照只保留轻量摘要，同步时随快照一起推送到平台。

## 代码图谱

Graphify 作为子插件按需安装。项目详情点「构建代码图谱」即可索引：Graphify 在项目内抽取 AST，图数据写入 `.arcvista/codegraph/graphify.json`，不修改源码；ArcVista 分析时读取该文件，把跨单元调用/导入写入架构图，没有索引时保持结构推断。只有该文件真实存在时，代码图谱页才展示索引路径与跨单元关系；快照记录与产物不一致时会提示重新构建，页面内嵌 `GRAPH_REPORT.md`，给出摘要、社区、God Nodes、结构异常与建议问题。

## 生态圈子插件

核心包不再携带重型子插件。首次进入生态圈时，按需从当前平台下载 Comet（bundle：Host 守卫 + Client UI + `rules/`）、Superpowers（Host：技能 + 启动提示词）、OpenSpec（Host：技能 + `/opsx-*` 命令）、Archify（skill + CLI）与 Graphify（代码图谱运行时），校验 SHA-256 后安装到 `~/.dsh/arcvista/packages/<plugin>/<version>/`；Comet 等交给 DSH plugin manager 挂载，Archify / Graphify 作为本地资源注册。卡片显示本地与可用版本，支持安装 / 更新 / 卸载，旧内置资源只隐藏记录、不删除源码目录。概览、规范、业务 Wiki 目前仍是核心内置实现，尚未插件化。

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
GET  /arcvista/api/projects/:id/process                         # 候选 + 业务 + 识别状态
POST /arcvista/api/projects/:id/process/identify                  # 识别业务域（后台 job）
POST /arcvista/api/projects/:id/process/businesses                # 手动添加业务
PUT  /arcvista/api/projects/:id/process/businesses/:bid/graph     # 保存用户编辑的流程图
POST /arcvista/api/projects/:id/process/businesses/:bid/generate  # 生成 / 重新生成流程图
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

分析默认使用 DSH 当前默认模型，模型不可用时自动退回确定性扫描；`commit` 默认关闭。

## 快照与版本对比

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

基准 / 目标版本使用与快照选择器一致的自定义下拉；「开始对比」由当前 DSH 模型生成报告并缓存到 `.arcvista/reports/`，下次可直接打开，报告作为项目子页面展示结论、摘要、关键变化、风险与建议。

## 边界

- 只读扫描，不修改源码；
- `.arcvista/` 之外的 Git 操作只在 `commit: true` 时发生；
- 系统画像始终用当前 DSH 模型生成，模型不可用时回退确定性扫描；摘要与 Wiki 的模型增强可在设置里关闭。模型只接收事实包（README 摘要、文件路径、关键配置、可选源码片段，密钥会脱敏）；
- 平台同步只发送项目摘要、快照指标、需求、模块/接口/风险与工作流 change 元数据，不发送源码、README 原文与本地路径；
- 通过 DSH plugin manager 安装新 bundle 默认被拒绝，需要 `ARCVISTA_DSH_ALLOWLIST`，或仅在开发环境使用 `ARCVISTA_DSH_ALLOW_INSTALL=1`；
- 禁用插件后侧栏入口与 `/arcvista` API 消失，已经写入项目 `.arcvista/` 的产物保留。
