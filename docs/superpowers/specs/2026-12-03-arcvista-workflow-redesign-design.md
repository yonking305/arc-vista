# ArcVista 工作流重做设计

- 日期：2026-12-03
- 状态：已确认，进入实施
- 范围：插件端工作流页面、Comet 产物适配、说明文档抽屉、平台端 SDD 交付看板

## 1. 背景与目标

当前工作流页面把 `docs/comet/specs` 下的已发布 capability 当成 change，使用 `proposal/design/tasks` 模型读取进度。Comet Native 0.5.7 的实际产物是 `docs/comet/changes/<change>/` 与 `docs/comet/archive/`，状态和验收在 `comet-state.yaml` / `verification.md`，没有 `tasks.md`。结果是：

- Native 的进行中 change 不可见；
- 归档 capability 被误当成 change；
- 进度、阶段、负责人、结项日期都不准确；
- 平台收到的需求数据无法反映真实 SDD 交付节奏。

目标：

1. 在 ArcVista 项目内直接渲染 Comet 产物，不要求用户再打开 Comet Dashboard。
2. 统一 Native、Classic、OpenSpec、自定义/未知工作流的 change 模型。
3. 建立项目 → change → spec/验收/产物 → 平台需求的引用关系。
4. 工作流页面增加 SDD/Comet 简介与可展开的说明文档抽屉，文档包含理论、所有工作流类型的用法、流程图和页面示意截图。
5. 同步到平台后，领导能看到产品、需求、负责人、启动/预计结束、进度、结项，以及本月/近 6 个月的 SDD 工作流变化。

## 2. 非目标

- 不在 ArcVista 内创建、推进、确认或归档 Comet change；工作流页面只读。
- 不启动、嵌入或代理 Comet Dashboard。
- 不依赖 Comet CLI；自定义工作流也不要求安装 Comet。
- 不提供“用户自定义工作流目录/阶段映射”的配置界面；先提供代码级适配器接口。
- 不修改 Comet 的正式产物文件，不写入 `comet-state.yaml`、`verification.md` 或 `capability-association.yaml`。
- 不在本阶段实现平台端的权限细分、导出、通知。

## 3. 总体结构

```text
Comet 产物（docs/comet、openspec、.comet）
        │
        ▼
插件端 workflow 适配器（Native / Classic / OpenSpec / 通用）
        │
        ├─ 实时 API → 工作流页面（状态、详情、产物预览、说明抽屉）
        │
        └─ 快照摘要 → 同步到平台
                          │
                          ▼
                   workflow_changes + 月度聚合 API
                          │
                          ▼
                   领导看板（总览 / SDD 交付）
```

原则：

- 工作流页面实时读取项目产物，不依赖快照时间；
- 快照只保存轻量摘要，供离线浏览和平台同步；
- 需求以 change 为单位，capability/spec 作为关联标签；
- 读取失败降级展示，不静默丢失 change；
- 平台只收元数据，不收源码。

## 4. 插件端数据层

### 4.1 模块划分

新增 `lib/workflow/`：

```text
lib/workflow/
├─ index.js          scanWorkflows(root)、详情读取
├─ adapters/native.js
├─ adapters/classic.js
├─ adapters/openspec.js
├─ adapters/generic.js
├─ state.js          轻量 YAML 字段/验收解析
├─ metrics.js        项目级月度指标
└─ ids.js            稳定 changeKey / requirementId
```

`lib/comet.js` 保留为兼容入口，内部委托 `scanWorkflows` 并继续返回旧字段，避免 `scanner.js` 和既有测试一次性断裂。新代码使用 `scanWorkflows`。

### 4.2 统一 change 模型

```js
{
  id,                 // 稳定 UI 标识，如 native:sample-change
  key,                // 稳定跨同步标识，见 4.5
  workflow,           // native | classic | openspec | custom
  workflowLabel,
  name,
  title,
  summary,
  status,             // active | archived | invalid
  phase,              // shape | open | design | build | verify | archive | unknown
  stageLabel,
  archived,           // boolean
  archivedAt,
  createdAt,
  updatedAt,
  completedAt,
  owner,
  targetAt,
  estimatedFinishAt,
  progress,           // 0..100
  progressSource,     // acceptance | tasks | phase | archived
  acceptance: { total, passed, failed, blocked, pending },
  tasks: { total, done, open, progress },   // Classic/OpenSpec
  specs: [{ capability, operation, title, path }],
  artifacts: [{ key, label, path, type, exists, size, updatedAt, previewable }],
  blockers: [{ owner, reason, acceptanceIds }],
  verification: { result, verdict, assurance, summary, completedAt } | null,
  children: [{ name, status, covers, dependsOn }],
  sourcePath,          // 项目相对路径
  requirementId,       // 平台稳定 ID
}
```

`title` 优先级：brief 的 Outcome/目标 → 第一条 spec 的 Requirement 标题 → change name。`summary` 取 brief 首段或 spec Purpose，去掉标题标记，最多 240 字。

### 4.3 适配器

**Native**

- 从 `.comet/config.yaml` 读取 `native.artifact_root`，默认 `docs`；根目录为 `<root>/comet`。
- 活跃：`<root>/comet/changes/<name>/`；归档：`<root>/comet/archive/YYYY-MM-DD-<name>/`。
- 读取 `comet-state.yaml`（phase/status/created_at/workspace/acceptance/verification/blockers/children），`brief.md`，`specs/<cap>/spec.md`，`verification.md`。
- 进度：`acceptance.passed / acceptance.total`；`shape` 无验收时按阶段权重（shape 10、build 45、verify 80、archive 100）并标记 `progressSource: 'phase'`。
- 结项时间：归档目录日期优先，其次 `verification.completed_at`。
- 预计结束：有 `targetAt` 用它；否则由 `createdAt`、当前进度线性估算，仅当 `progress > 0`。
- 归档 change 的 `completedAt` 来自归档目录日期，`progress=100`。

**Classic**

- 根目录按 OpenSpec 布局：`docs/openspec/changes` 或 `openspec/changes`。
- 读取 `proposal.md`、`design.md`、`tasks.md`、`specs/<cap>/spec.md`、`verification.md`、`.openspec.yaml`/`comet-state.yaml`。
- 阶段按 open/design/build/verify/archive；进度优先 tasks 完成率，其次验收。
- 保留 `.comet/changes` 兼容路径，识别为 custom/legacy。

**OpenSpec**

- 保留现有 `openspec/changes`、`docs/openspec/changes` 扫描；
- 若同一 change 同时被 Classic/OpenSpec 命中，按优先级 `native > classic > openspec > custom` 去重，并在 `sources` 记录实际命中。

**通用/自定义**

- 在已知候选根目录中，若目录含 `brief.md`、`proposal.md`、`tasks.md`、`spec.md`、`verification.md`、`comet-state.yaml` 中至少两个，按 `custom` 识别。
- 字段能解析多少展示多少；不能解析的保持 `null`。
- 适配器接口允许后续新增目录/文件签名；本阶段不做用户配置 UI。

### 4.4 解析与安全

- 不引入 YAML 依赖；`state.js` 只解析 Comet 生成状态所需的标量、列表和 acceptance 块。解析失败时保留 change，`status='invalid'`。
- 所有路径必须位于项目根内；拒绝 `..`、符号链接逃逸和超大文件（默认 512KB）。
- 文件读取失败不抛全局错误；记录 `warnings`。
- 同一 change 多适配器命中时按优先级去重。

### 4.5 稳定 ID

- `key = sha256(workflow + ':' + name + ':' + (createdAt || 'no-created-at'))` 前 24 位，前缀 `wf_`。同一 change 从 active 到 archived 保持不变（归档保留 `created_at`）；重建同名 change 会得到新 key；没有 `createdAt` 时按 workflow+name 稳定。
- `id = workflow + ':' + name` 用于页面内引用；同一项目内若重名，追加 key 前 6 位。
- `requirementId = 'WF-' + sha256(projectId + ':' + key) 前 29 位`，总长 32，满足平台 `VARCHAR(32)` 且跨项目唯一。
- 平台唯一键使用 `(project_id, change_key)`，不使用 requirementId 作为唯一性来源。

### 4.6 项目级指标

`metrics.js` 输出：

```js
{
  active,
  archived,
  startedThisMonth,
  completedThisMonth,
  netThisMonth,
  previousMonth: { started, completed },
  delta: { started, completed },
  acceptanceRate,
  blocked,
  overdue,
  avgCycleDays,
  medianCycleDays,
  onTimeRate,          // 仅对设置 targetAt 的结项
  byWorkflow: [{ workflow, active, archived }],
  byPhase: [{ phase, count }],
  months: [{ month, label, started, completed }]  // 近 6 个月
}
```

- “本月”按 `Asia/Shanghai` 计算；时间戳内部用 ISO，聚合时转换。
- `started` 按 `createdAt` 归属月份；`completed` 按 `completedAt`；没有日期的 change 不参与月度计数，但在 `active/archived` 中保留。
- `netThisMonth = startedThisMonth - completedThisMonth`，可为负。
- `avg/medianCycleDays` 只统计同时有 `createdAt` 和 `completedAt` 的归档 change。
- `overdue` 只对 active 且有 `targetAt` 的 change。
- 指标为空时返回 0/null，不伪造日期。

## 5. 插件端 API

### 5.1 工作流目录

`GET /arcvista/api/projects/:id/workflow?refresh=1`

```json
{
  "ok": true,
  "generatedAt": "...",
  "catalog": {
    "version": 1,
    "detected": true,
    "sources": [{ "workflow": "native", "root": "docs/comet", "detected": true }],
    "changes": [],
    "counts": { "total": 1, "active": 1, "archived": 0 },
    "phases": {},
    "metrics": {}
  },
  "guide": { "available": true, "updatedAt": "..." }
}
```

- 只读、无副作用；
- 同一 Host 进程内按项目路径缓存 15 秒，`refresh=1` 绕过；
- 项目不存在返回 404；无产物返回 `detected:false` 和空 changes。

### 5.2 change 详情

`GET /arcvista/api/projects/:id/workflow/change?id=<encoded id>`

返回目录中的 change、`details`：

```json
{
  "ok": true,
  "change": {},
  "acceptance": [],
  "artifacts": [{ "key": "brief", "label": "需求简报", "path": "brief.md", "content": "...", "truncated": false }],
  "specs": [{ "capability": "order", "content": "..." }],
  "verification": { "markdown": "...", "result": "pass" }
}
```

- 只预览 `brief.md`、`spec.md`、`delta.yaml`、`verification.md`；
- `comet-state.yaml` 只返回元数据，不返回 `run_checkpoint` 正文；
- 路径越界返回 400，change 不存在返回 404；
- 内容按需读取，单文件最多 256KB，超出截断。

### 5.3 说明文档

`GET /arcvista/api/projects/:id/workflow/guide`

返回：

```json
{ "ok": true, "markdown": "...", "assetsBase": "/arcvista/api/projects/<id>/workflow/assets" }
```

- Markdown 源文件：`plugin/docs/workflow-guide.md`；
- 图片源目录：`plugin/docs/workflow-assets/`；
- `GET /workflow/assets/:file` 只允许 `[a-z0-9._-]+\.(svg|png|webp)`，且必须位于资产目录内；
- 文件缺失时返回 200 + 内置简短说明，不阻断页面。

### 5.4 同步

`POST /arcvista/api/projects/:id/sync` 在现有 payload 中增加：

```json
{
  "workflow": {
    "generatedAt": "...",
    "changes": [],
    "metrics": {}
  }
}
```

- 同步时实时扫描一次，不依赖快照中的旧 `comet` 字段；
- 扫描失败时退回快照摘要，并在响应中给出 warning；
- 快照 payload 仍写入 `workflow` 摘要，供离线查看；
- 不把源码、完整 brief/spec 正文同步到平台，只同步标题、摘要、状态、进度、时间、owner、capability 名。

## 6. 工作流页面

### 6.1 布局

```text
[WORKFLOW · SDD CONTROL]
[标题 + 2-3 句 SDD/Comet 介绍]                 [说明] [同步到平台] [刷新]
[进行中] [本月启动] [本月结项] [验收通过率] [阻塞]
[需求] [设计] [开发] [验收] [归档]
┌──────────────────────────────┬──────────────────────┐
│ 变更列表（进行中 / 已归档）   │ 近 6 个月节奏        │
│                              │ 最近结项             │
│                              │ 工作流分布           │
└──────────────────────────────┴──────────────────────┘
```

- 页面在 `tab='workflow'` 时请求实时 API；切换项目或点击刷新重新请求。
- 首次加载显示骨架/加载态；失败显示内联错误和重试按钮。
- 无产物时显示“未检测到工作流产物”，保留说明入口。
- 阶段条按实际出现的 workflow 动态显示：Native-only 显示 4 段，Classic 出现时补“设计”；不伪造 0 值。
- KPI 支持 `0` 和 `—` 区分：没有数据用 `—`，真实为零用 `0`。

### 6.2 change 列表

每行：

- 工作流标签：Native / Classic / OpenSpec / 自定义；
- 阶段标签：需求/设计/开发/验收/归档；
- 标题、负责人、更新时间；
- 验收进度（`passed/total`）或 tasks 进度；
- 产物标签：brief、spec、verification 等，点击进入详情。

点击行打开详情抽屉：

- 概览：标题、workflow、阶段、owner、启动/预计结束、结项、摘要；
- 验收：A1..An 的通过/失败/待定与原因；
- 关联：capabilities/specs、Supervisor children、blockers；
- 产物：brief/spec/verification 的 Markdown 预览，切换 tab；不渲染 `run_checkpoint`；
- 平台引用：requirementId 和“已同步/未同步”状态（若平台配置可用）。

### 6.3 归档

- 进行中/已归档分段或 tab；
- 归档 change 显示结项日期、周期天数、最终验收结果；
- 默认只展开进行中；归档数量多时折叠。

### 6.4 同步按钮

- 页面头部“同步到平台”调用现有 sync，带上实时 workflow；
- 同步中禁用并显示状态；成功显示版本/时间；失败显示错误，不清空页面数据；
- 平台未配置时按钮禁用并提示配置方式。

## 7. 说明文档抽屉

### 7.1 交互

- 页面头部“说明”按钮打开右侧抽屉；
- 宽度 `min(680px, 92vw)`，全高，遮罩点击/Esc 关闭；
- 顶部标题“SDD 与 Comet 工作流指南”、更新时间、关闭按钮；
- 左侧/顶部目录锚点，正文滚动；移动端单列；
- 文档内链接可跳到对应 section；图片自适应宽度；
- 文档加载失败显示内置 3 段摘要和重试。

### 7.2 文档内容

文件：`plugin/docs/workflow-guide.md`。章节：

1. SDD 是什么：需求 → 规格 → 实现 → 验收 → 归档，为什么需要可追溯。
2. Comet 是什么：可恢复长程任务工作流；Native 与 Classic 的差异；ArcVista 只读渲染。
3. 怎么选工作流：Native / Classic / OpenSpec / 自定义的适用场景。
4. Native 全流程：Shape → Build → Verify → Archive；每阶段谁做什么、产物是什么、用户何时确认。
5. Classic / OpenSpec 全流程：Open → Design → Build → Verify → Archive；proposal/design/tasks/delta spec。
6. 产物地图：活跃、归档、正式 spec；哪些文件 Agent 可改，哪些由 Runtime 维护。
7. 工作流页面怎么读：KPI、阶段条、change 列表、详情抽屉、验收进度、预计结束。
8. 怎么同步到平台：同步什么、领导看到什么、为什么没有源码。
9. 常见误区：Native 没有 tasks.md；Archive 不等于 git commit；不要手改状态/验收；同名 change 的 key 规则。
10. 自定义工作流怎么扩展：适配器接口、文件签名、后续可加的配置。

### 7.3 图表与截图

至少包含：

- 总体结构图（本 spec 第 3 节）；
- SDD 生命周期图；
- Native 产物地图；
- Classic/OpenSpec 产物地图；
- 工作流页面结构示意图；
- 平台同步与月度指标图。

实现方式：

- 优先使用 `plugin/docs/workflow-assets/*.svg` 手工绘制的流程图/结构图；
- 页面完成后用无头 Chromium 截取真实工作流页面、change 详情抽屉、平台 SDD 页面，保存为 `*.png`；
- 若截图环境不可用，提供同尺寸、同布局的 SVG 页面示意图，并在文档中标注“示意图”；
- MarkdownLite 增加图片语法 `![alt](url)` 和表格语法；图片使用 `assetsBase` 解析；
- 文档图片必须有 alt 文本，避免只有装饰图。

## 8. 平台端

### 8.1 数据表

新增 `workflow_changes`：

```sql
CREATE TABLE IF NOT EXISTS workflow_changes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id BIGINT UNSIGNED NOT NULL,
  change_key VARCHAR(200) NOT NULL,
  requirement_id VARCHAR(32) NOT NULL,
  name VARCHAR(160) NOT NULL,
  title VARCHAR(240) NOT NULL,
  workflow VARCHAR(32) NOT NULL,
  status ENUM('active', 'archived') NOT NULL DEFAULT 'active',
  phase VARCHAR(32) NOT NULL DEFAULT 'unknown',
  owner_name VARCHAR(64) NOT NULL DEFAULT '',
  started_at DATETIME NULL,
  target_at DATETIME NULL,
  completed_at DATETIME NULL,
  last_activity_at DATETIME NULL,
  progress TINYINT UNSIGNED NOT NULL DEFAULT 0,
  acceptance_total INT UNSIGNED NOT NULL DEFAULT 0,
  acceptance_passed INT UNSIGNED NOT NULL DEFAULT 0,
  blocked_reason VARCHAR(500) NULL,
  capabilities JSON NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_workflow_changes_project_key (project_id, change_key),
  KEY idx_workflow_changes_status (status),
  KEY idx_workflow_changes_started (started_at),
  KEY idx_workflow_changes_completed (completed_at),
  CONSTRAINT fk_workflow_changes_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE
) ENGINE = InnoDB;
```

迁移文件：`platform/server/db/migrate-workflow-changes.sql`，同时更新 `schema.sql`。旧库需执行迁移；文档写明。

### 8.2 同步 ingest

`POST /api/sync/ingest` 新增 `workflow` 可选字段：

- `workflow.changes[]` 按 `(project_id, change_key)` upsert；
- 字段缺失用 null/0，不覆盖已有非空值时应谨慎：本次设计采用“同步快照为准”，空值写空；
- 旧 payload 没有 `workflow` 时行为不变；
- `requirements` 继续兼容旧客户端，但新插件以 workflow 为主；
- 事务内同时写项目、快照、requirements、workflow_changes。

### 8.3 API

`GET /api/workflow/metrics?months=6`

```json
{
  "generatedAt": "...",
  "months": 6,
  "summary": {
    "activeChanges": 0,
    "activeProjects": 0,
    "startedThisMonth": 0,
    "completedThisMonth": 0,
    "netThisMonth": 0,
    "previousMonth": { "started": 0, "completed": 0 },
    "delta": { "started": 0, "completed": 0, "startedPercent": null, "completedPercent": null },
    "avgCycleDays": null,
    "medianCycleDays": null,
    "onTimeRate": null,
    "blocked": 0,
    "overdue": 0
  },
  "monthly": [{ "month": "2026-12", "label": "12 月", "started": 0, "completed": 0 }],
  "byWorkflow": [],
  "byProject": [],
  "byOwner": [],
  "recentCompleted": [],
  "activeChanges": []
}
```

- 月度在服务端按 `Asia/Shanghai` 用 JS 聚合，不依赖 MySQL 时区表；
- `recentCompleted` 最多 10 条，`activeChanges` 最多 50 条；
- 百分比在基数为 0 时返回 null，不返回 `Infinity`。

`GET /api/workflow/changes?status=active|archived|all&project=<slug>&limit=...`
`GET /api/projects/:slug/workflow` 返回项目级 changes + metrics。

### 8.4 平台 UI

**总览**

新增“SDD 交付节奏”区块：

- 卡片：本月启动、本月结项、本月净增、平均周期、阻塞/超期；
- 近 6 个月启动/结项柱状图（纯 CSS/SVG，不引入图表库）；
- 最近结项 5 条；
- 风险需求（超期/阻塞）列表。

**SDD 交付页**

- 顶部 4-5 个指标 + 月度图；
- 筛选：项目、工作流类型、状态（进行中/已结项/全部）；
- 表格：产品、需求、工作流、负责人、启动、预计结束、进度、阶段、交付状态、结项时间；
- “预计结束”有 target 时显示日期；否则显示“预计 YYYY-MM-DD”并带说明；
- 已结项行显示周期天数。

**项目详情工作流 Tab**

- 用 workflow API 替换当前的“Comet / SDD”描述卡；
- 展示 change 列表、阶段、验收、产物名称（不显示正文）；
- 链接到平台需求引用，不展示源码。

### 8.5 宏观指标定义

- 产品：`projects` 表；
- 需求：一条 `workflow_changes` 记录；
- 进行中：`status='active'`；
- 结项：`status='archived'`；
- 本月启动：`started_at` 落在本月；
- 本月结项：`completed_at` 落在本月；
- 月度变化：本月 vs 上月，显示绝对值和百分比；
- 平均周期：已结项 change 的 `completed_at - started_at` 平均值/中位数；
- 按期完成率：有 `target_at` 的结项中 `completed_at <= target_at` 的比例；
- 超期：active 且 `target_at < now`；
- 阻塞：active 且有 `blocked_reason`；
- 本月 SDD 工作流：按 `workflow` 分组的启动数与结项数。

## 9. 错误、安全与性能

- 解析失败：change 标记 `invalid`，展示可读原因，不阻塞其他 change。
- 缺字段：返回 null，前端显示 `—`，不推断不存在的数据。
- 路径安全：所有文件读取限制在项目根和资产目录内，拒绝符号链接逃逸。
- 大小限制：详情单文件 256KB，超限截断并标记。
- 缓存：目录扫描 15 秒缓存；详情按 change 读取，不缓存正文。
- 平台同步失败：返回 502，保留本地页面数据；平台保留上次成功数据。
- 平台 SQL 参数化；所有列表限制上限。
- 无 Comet 项目：`detected:false`，说明入口仍可用。

## 10. 测试与验收

### 10.1 自动化测试

插件：

- Native 活跃 change：brief/spec/acceptance/verification/artifacts 正确；
- Native 归档 change：归档日期、completedAt、progress=100、spec 发布路径；
- Native 配置了非默认 `artifact_root`；
- Classic/OpenSpec change；
- 自定义/通用签名；
- 损坏 `comet-state.yaml` 降级；
- 月度指标跨月、空数据、0 基数；
- `/workflow`、`/workflow/change`、`/workflow/guide`、`/workflow/assets` 路由；
- 同步 payload 含 workflow。

平台：

- ingest upsert workflow_changes；
- 无 workflow 的旧 payload 兼容；
- metrics 聚合、环比、空数据、百分比 null；
- changes 筛选；
- 项目 workflow API。

页面：

- `pnpm check`；
- 插件客户端构建；
- 平台 web `pnpm build`；
- 手动/无头浏览器验收：工作流页、详情抽屉、说明抽屉、平台总览与 SDD 页。

### 10.2 验收标准

1. 一个有 Native active change 的项目，工作流页能立即看到该 change，进度按验收项显示。
2. 归档后 change 移到已归档，显示结项日期和 100%。
3. 一个有 `docs/comet/specs` 但没有 change 的项目，不再把每个 capability 当成 change。
4. 说明抽屉能打开，包含至少 6 张流程图/截图，内容覆盖 Native、Classic、OpenSpec、自定义。
5. 同步后平台能看到该项目的 change；月度指标和近 6 个月数据可读。
6. 没有工作流产物时页面给出引导，不报错。
7. 旧 OpenSpec/Classic 项目仍能显示。
8. 所有新增文件不写入 Comet 正式产物目录。

## 11. 实施顺序

1. 数据层：`lib/workflow/`、适配器、指标、兼容层、测试。
2. 插件 API：workflow/change/guide/assets、sync payload、测试。
3. 工作流页面：实时数据、KPI、阶段条、列表、详情抽屉。
4. 说明文档：Markdown、SVG 流程图、截图、抽屉、图片/表格渲染。
5. 平台：schema/迁移、ingest、metrics/changes API、UI。
6. 回归与文档：README、测试、构建、真实项目验收。
