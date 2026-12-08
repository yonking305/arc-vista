# ArcVista 项目类型与模块配置设计

- 状态：已确认设计，待用户评审
- 日期：2026-12-08
- 范围：项目导入时的类型/标签、项目级分析模块增删、设置页只读矩阵、分析按模块裁剪、平台同步
- 相关代码：`plugin/lib/project-config.js`（新增）、`plugin/lib/registry.js`、`plugin/lib/scanner.js`、`plugin/lib/analyzer.js`、`plugin/lib/http.js`、`plugin/client.js`、`platform/server/src/app.js`、`platform/web/src/AdminApp.jsx`

## 1. 背景与目标

ArcVista 目前把 7 个分析页签硬编码在项目详情里，接口清单只靠 `hasBackend` 自动隐藏；项目没有“项目类型”和“技术标签”的显式配置，也不能按项目裁剪分析范围。

本设计要达成：

1. 导入项目时设置项目类型（混合型 / 纯后端 / 纯前端）与技术标签，并由 DSH 模型给出建议、用户确认。
2. 项目类型决定默认启用的分析模块；项目内允许用户增删模块。
3. 模块被删除后同时隐藏页签并跳过对应分析，避免无谓的扫描、模型调用与 Graphify 运行。
4. 插件设置页提供“项目类型与模块关系”只读矩阵。
5. 项目类型、标签、启用模块同步到平台，平台矩阵与详情页保持一致。

## 2. 非目标

- 不新增自定义分析模块类型；模块目录固定为 7 个。
- 不做模块 Agent 架构的补齐或改造；本次只按现有分析管线做开关裁剪。
- 不拆分 `plugin/client.js` 或 `plugin/lib/http.js`；新 UI 仍写在现有单文件内。
- 不在平台设置页放只读矩阵（按已确认选择，只放插件设置页）。
- 不改变源码不出本机的约束；平台仍只接收元数据与快照 payload。

## 3. 决策摘要

| 决策 | 结果 |
|---|---|
| 配置事实源 | 项目记录 `~/.dsh/arcvista/projects.json` |
| 项目类型 | `mixed` / `backend` / `frontend` |
| 默认模块矩阵 | 混合 7；纯后端 7；纯前端 6（无接口清单） |
| 概览 | 固定启用，不可删除 |
| 模块增删 | 页签行右侧“模块”按钮 + 复选弹层，批量应用 |
| 删除语义 | 隐藏页签并跳过对应分析 |
| 类型修改 | 允许；改类型后按新类型重置模块，需确认 |
| 标签 | 固定目录多选 + 自定义输入 |
| 导入建议 | 模型一次调用返回描述/类型/标签，用户可改；失败用确定性检测兜底 |
| 设置矩阵 | 插件设置页只读 |
| 平台同步 | 类型、标签、启用模块都同步并落库 |
| 配置快照 | 分析时写入 `snapshot.payload.config` |
| 旧项目迁移 | 首次读取按 `type/stack` 推断并写回 |

## 4. 术语

- **项目类型**：`projectType`，用户确认的项目形态，只有 3 个值。
- **技术标签**：`tags`，用户选择或输入的技术栈标签，仅作展示与筛选元数据。
- **分析模块**：7 个页签对应的分析能力，id 为 `overview / portrait / codegraph / endpoints / conventions / wiki / workflow`。
- **代码模块**：扫描器识别出的服务/前端单元，仍存放在 `snapshot.payload.modules`，与“分析模块”不是同一概念，本次不改变其识别逻辑。

## 5. 数据模型

### 5.1 项目记录（`projects.json`）

在现有字段基础上新增：

```json
{
  "id": "cloud-mall",
  "name": "CloudMall",
  "path": "/abs/path",
  "projectType": "mixed",
  "tags": ["Java", "Spring Boot", "React", "Vite"],
  "enabledModules": ["overview", "portrait", "codegraph", "endpoints", "conventions", "wiki", "workflow"],
  "configSource": "model",
  "configUpdatedAt": "2026-12-08T03:00:00.000Z"
}
```

约定：

- 现有 `type`（`frontend/backend/fullstack/...`）是扫描推断值，保留不动；`projectType` 才是用户确认值。
- `enabledModules` 始终包含 `overview`，顺序按模块目录顺序。
- `configSource` 取值 `default / model / manual`，仅用于诊断，不影响行为。

### 5.2 快照 payload

`writeSnapshot` 新增 `config` 参数，写入：

```json
{
  "config": {
    "projectType": "mixed",
    "tags": ["Java", "React"],
    "enabledModules": ["overview", "portrait", "..."],
    "source": "model",
    "updatedAt": "2026-12-08T03:00:00.000Z"
  }
}
```

分析时取项目记录里的当前配置；旧快照没有 `payload.config` 时按“包含全部模块”处理。

### 5.3 平台表结构

新增迁移 `platform/server/db/migrate-project-config.sql`：

```sql
ALTER TABLE projects
  ADD COLUMN project_type VARCHAR(16) NULL AFTER kind,
  ADD COLUMN tags JSON NULL AFTER stack,
  ADD COLUMN enabled_modules JSON NULL AFTER tags;
```

`platform/server/db/schema.sql` 同步加入三列，保证新库直接可用。`project_type` 用 `VARCHAR(16)` 而不是 ENUM，便于后续扩展且迁移更稳。

## 6. 配置常量与归一化

新增 `plugin/lib/project-config.js`，导出唯一常量与纯函数：

```js
export const PROJECT_TYPES = [
  { id: 'mixed',    label: '混合型', labelEn: 'Mixed',    description: '多渠道前端 + 后端微服务，代码在同一根目录' },
  { id: 'backend',  label: '纯后端', labelEn: 'Backend',  description: '只有服务端代码' },
  { id: 'frontend', label: '纯前端', labelEn: 'Frontend', description: '只有客户端/页面代码' },
];

export const MODULE_CATALOG = [
  { id: 'overview',    label: '概览',      labelEn: 'Overview',    removable: false, analysis: null },
  { id: 'portrait',    label: '系统画像',  labelEn: 'Portrait',    removable: true,  analysis: 'archify' },
  { id: 'codegraph',   label: '代码图谱',  labelEn: 'Code graph',  removable: true,  analysis: 'graphify' },
  { id: 'endpoints',   label: '接口清单',  labelEn: 'Endpoints',   removable: true,  analysis: 'endpoints', backendOnly: true },
  { id: 'conventions', label: '规范',      labelEn: 'Conventions', removable: true,  analysis: 'conventions' },
  { id: 'wiki',        label: '业务 Wiki', labelEn: 'Business Wiki', removable: true, analysis: 'wiki' },
  { id: 'workflow',    label: '工作流',    labelEn: 'Workflow',    removable: true,  analysis: 'workflow' },
];

export const DEFAULT_MODULES = {
  mixed:    ['overview','portrait','codegraph','endpoints','conventions','wiki','workflow'],
  backend:  ['overview','portrait','codegraph','endpoints','conventions','wiki','workflow'],
  frontend: ['overview','portrait','codegraph','conventions','wiki','workflow'],
};

export const TAG_CATALOG = [
  'Vue','React','Vite','Java','Spring Boot','Spring Cloud','Mini Program','Python',
  'React Native','Taro','TypeScript','Next.js','Angular','Svelte','Node.js','Go',
  'Rust','.NET','PHP','Flutter','FastAPI','Django','Docker','Kubernetes',
];
```

纯函数：

- `normalizeProjectConfig(input, { detected } = {})`：
  - `projectType` 非法或缺失时用 `inferProjectType(detected)`，再退回 `mixed`；
  - `tags` 去空、去控制字符、去重（大小写不敏感、保留首次写法）、每个最长 40 字符、最多 20 个；
  - `enabledModules` 过滤为合法模块 id、按目录顺序、强制补 `overview`；空数组视为默认模块；
  - 返回 `{ projectType, tags, enabledModules, configSource, configUpdatedAt }`。
  - 归一化用于内部迁移与兜底；HTTP API 对显式传入的未知模块仍返回 400，避免调用方悄悄丢配置。
- `inferProjectType(detected)`：
  - `fullstack` → `mixed`；
  - `frontend` → `frontend`；
  - `backend` / `data` → `backend`；
  - `node`：stack 同时含前端与后端标记 → `mixed`，仅后端标记 → `backend`，否则 `mixed`；
  - 其他 → `mixed`。
- `projectTypeLabel(id, lang)`、`moduleLabel(id, lang)`、`moduleIds()`、`isKnownModule(id)`。

客户端不在浏览器里直接 import 该模块，而是通过 `GET /api/config` 获取同一份常量，避免 DSH client 打包限制与前后端漂移。

## 7. HTTP API

### 7.1 配置目录

```text
GET /arcvista/api/config
```

返回：

```json
{
  "version": 1,
  "projectTypes": [
    { "id": "mixed", "label": "混合型", "labelEn": "Mixed", "description": "...", "moduleIds": ["overview", "..."] }
  ],
  "modules": [
    { "id": "overview", "label": "概览", "labelEn": "Overview", "removable": false, "analysis": null }
  ],
  "tags": ["Vue", "React", "..."],
  "defaults": { "mixed": ["..."], "backend": ["..."], "frontend": ["..."] }
}
```

该接口只返回常量，不读项目、不读源码、不包含本地路径。

### 7.2 创建项目

`POST /arcvista/api/projects` body 增加：

```json
{
  "path": "/abs/path",
  "name": "可选",
  "description": "可选",
  "projectType": "mixed",
  "tags": ["React", "Vite"],
  "configSource": "model"
}
```

- 新项目：缺失类型时用 `detectProject` 推断；缺失标签时取检测 stack 与标签目录的交集；`enabledModules` 取类型默认值。
- 重复导入：如果传了 `projectType` 且与原值不同，按新类型重置模块；只传 `tags` 时只更新标签；未传则保留已有配置。
- 返回值沿用 `{ project, created, detected }`，`project` 中包含新字段。

### 7.3 更新项目配置

```text
PATCH /arcvista/api/projects/:id/config
```

body 至少包含 `projectType`、`tags`、`enabledModules` 之一：

```json
{ "projectType": "backend", "tags": ["Java"], "enabledModules": ["overview", "portrait"] }
```

语义：

- 只传 `projectType`：按新类型重置 `enabledModules` 为该类型默认值。
- 同时传 `projectType` 与 `enabledModules`：使用显式模块。
- 只传 `enabledModules`：只更新模块。
- 只传 `tags`：只更新标签。
- 未知模块 id 返回 `400 { error: "unknown_module", module }`；未知类型返回 `400 { error: "invalid_project_type" }`。
- 服务端统一调用 `normalizeProjectConfig`，并写 `configUpdatedAt`。
- 响应：

```json
{
  "project": { "...": "..." },
  "needsReanalysis": ["portrait"],
  "resetModules": true,
  "truncatedTags": false
}
```

`needsReanalysis` = 新启用但最新快照的 `payload.config.enabledModules` 里没有的模块。旧快照没有配置时视为已分析全部模块，返回空数组。`resetModules` 表示本次是否按类型重置了模块。

### 7.4 其他接口

- `GET /api/projects`、`GET /api/projects/:id` 继续返回项目记录，自动带上新字段。
- `POST /api/projects/:id/codegraph`：如果 `enabledModules` 不含 `codegraph`，返回 `409 { error: "module_disabled", module: "codegraph" }`。
- `POST /api/projects/:id/analyze`：分析时使用项目当前 `enabledModules`；body 不需要新增字段。

## 8. 导入流程

现有流程：选目录 → `GET /api/directory` 识别 → `POST /api/directory/describe` 生成描述 → `POST /api/projects`。

改造后：

1. `describeReadme` 的 JSON 契约从 `{description}` 扩展为：

   ```json
   {
     "description": "80-160 字中文描述",
     "projectType": "mixed",
     "tags": ["Java", "Spring Boot", "React", "Vite"]
   }
   ```

   prompt 里加入 3 个类型定义、7 个模块说明和标签目录；要求模型只返回目录内的标签与合法类型。

2. 服务端对模型结果做归一化：类型非法时回退 `inferProjectType(detected)`；标签先与目录交集，模型返回的未知标签丢弃（用户仍可手动添加自定义标签）。

3. 模型不可用、超时或返回非法 JSON 时，不阻塞导入：描述留空或走原有回退，类型/标签用 `detectProject` 的确定性结果。

4. 导入弹框新增两个字段，位于“项目名称/描述”之后：
   - **项目类型**：三个单选卡片，带一句说明；默认选中模型建议。
   - **技术标签**：chips 多选，来自 `GET /api/config` 的标签目录，末尾提供自定义输入；模型建议默认勾选。
   - 用户手动修改后，模型返回不再覆盖（沿用描述字段的 `descriptionTouched` 模式）。

5. 提交 body 增加 `projectType / tags / configSource`；`configSource` 由客户端标记：用模型建议且未改 = `model`，用户改过 = `manual`，没有模型结果 = `default`。

## 9. 项目信息编辑与类型变更

- 项目头部显示：类型徽标 + 标签 chips；标签为空时回退展示扫描技术栈。
- 类型/标签旁提供“编辑项目信息”按钮，打开弹框：
  - 类型三选一；
  - 标签目录多选 + 自定义；
  - 保存时若类型变化，先弹确认：“将按新类型重置模块配置，是否继续？”确认后 `PATCH` 且不传 `enabledModules`，让服务端重置为默认。
- 保存后刷新项目详情；如果响应 `needsReanalysis` 非空，提示重新分析（见 11.4）。

## 10. 模块管理弹层

页签行右侧新增：

```text
[概览] [系统画像] ... [工作流]                         [模块 7 ▾]
```

- 按钮文案为“模块”+ 当前启用数量；点击打开弹层。
- 弹层内容：
  - 标题“模块管理”，副标题“取消勾选会隐藏页签并跳过对应分析”；
  - 7 行复选：`label` + 一句模块说明；`overview` 显示锁标识且不可取消；
  - 底部：“恢复默认”（按当前项目类型重置勾选）、“取消”、“应用”。
- 勾选状态先存本地 draft，点“应用”才发 `PATCH /api/projects/:id/config`，避免逐项请求。
- 应用成功后：
  - 页签立即按新列表渲染；
  - 当前页签被移除时回落到 `overview`；
  - 若响应 `needsReanalysis` 非空，弹出“已启用 N 个模块，需要重新分析补齐数据”，提供“立即分析 / 稍后”；只删除模块不提示。
- 若项目正在分析，模块按钮禁用并提示等待完成，避免分析范围中途变化。

## 11. 分析按模块跳过

### 11.1 入口

- `analyzeProject` 从项目记录读取 `enabledModules`（先 `normalizeProjectConfig`），传给 `scanProject` 与后续步骤。
- `scanProject(root, { projectId, enabledModules })` 内部按开关决定是否执行对应采集。

### 11.2 模块与分析的对应关系

| 模块 | 关闭后跳过的分析 | 快照字段 |
|---|---|---|
| `overview` | 不可关闭；基础扫描（walk、units、code modules、map、git、readme、risks、health）始终执行 | 全量基础字段 |
| `portrait` | 不调用 `startArchitectureJob`；不写排队中的 architecture 占位 | `payload.architecture = null` |
| `codegraph` | 不调用 `loadGraphify`；不读取 `graphify-out` / `.arcvista/codegraph` | `payload.codeGraph = null` |
| `endpoints` | 不调用 `collectEndpoints` 与接口中文名补全 | `payload.endpoints = []` |
| `conventions` | 不调用 `makeConventions` | `payload.conventions = null` |
| `wiki` | 不调用 `buildWiki` 与 `llm.enrichWiki` | `payload.wiki = null` |
| `workflow` | 不调用 `scanWorkflows`（change 列表） | `payload.workflow = null`，`payload.comet = { detected: false, counts: null }` |

补充规则：

- `extractRequirements` 仍执行，因为平台 SDD 交付页依赖需求数据；它不属于工作流页签的 change 列表。若后续要连需求一起跳过，需要把“需求”独立成模块，另行设计。
- `hasTests`、覆盖率、README/lockfile 检测属于健康度基础扫描，始终执行；关闭规范只跳过规范报告，不影响测试风险判断。
- `workflow` 关闭时不再用 `comet.detected` 生成“没有工作流产物”风险，避免误报；检测到 `docs/comet` 目录仍可写入 signals。
- `endpoints` 关闭时 `counts.endpoints = 0`；概览与平台接口列显示 0 或“—”。
- 关闭模块不会删除旧快照里的历史数据；只是本次分析不生成，UI 按当前配置隐藏。
- `scan.modules`（代码模块）不受 7 个分析模块开关影响，始终按扫描结果生成。

### 11.3 进度与快照

- `analyzeProject` 的 `onProgress` 阶段按启用模块动态组合；跳过的阶段不出现，进度仍单调到 100。
- `writeSnapshot` 增加 `config` 参数并写入 `payload.config`；`profile.json` 也带一份 `project.config`，便于人工排查。
- 快照仍是完整快照，不使用 `partial`；`partial` 只留给模块 Agent 的部分提交语义。

### 11.4 重新分析提示

- `PATCH config` 返回 `needsReanalysis`，规则见 7.3。
- 客户端在模块弹层“应用”后、项目信息“类型变更”后检查该字段。
- 点击“立即分析”复用现有后台分析接口；点击“稍后”只在页面上保留提示，不自动分析。
- 首次导入还没有快照时不提示，因为第一次分析会按当前配置生成。

## 12. 设置页只读矩阵

插件设置页新增面板“项目类型与模块”：

```text
项目类型       概览  系统画像  代码图谱  接口清单  规范  业务 Wiki  工作流
混合型          ●      ●        ●        ●        ●      ●          ●
纯后端          ●      ●        ●        ●        ●      ●          ●
纯前端          ●      ●        ●        —        ●      ●          ●
固定映射，项目内可在此基础上增删；概览固定启用。
```

- 数据来自 `GET /api/config`，与后端同一份常量，不在客户端硬编码矩阵。
- 面板只读，不提供编辑控件；下方可展示标签目录 chips 和一句“标签可在导入或项目信息中修改”。
- 加载失败时显示错误与重试，不显示可能过期的本地矩阵。
- 文案全部走现有 `tr(zh,en)`。

## 13. 平台同步与展示

### 13.1 同步 payload

插件 `syncSnapshot` 的 `safeProject` 增加：

```js
projectType: project.projectType || null,
tags: project.tags || [],
enabledModules: project.enabledModules || [],
```

快照 payload 里的 `config` 原样保留（分析时配置），平台可追历史。

### 13.2 ingest

`POST /api/sync/ingest`：

- `UPDATE projects SET ... project_type = ?, tags = ?, enabled_modules = ? ...`
- `INSERT INTO projects (... project_type, tags, enabled_modules) VALUES (...)`
- 值分别用 `project.projectType || null`、`JSON.stringify(project.tags || [])`、`JSON.stringify(project.enabledModules || [])`。
- 旧客户端不带字段时写 NULL，不报错。

### 13.3 读取与回退

- `GET /api/projects`、`GET /api/projects/:slug` 返回新列。
- 旧行 `project_type` 为 NULL 时：前端按 `kind/stack` 显示“未设置”，模块按全部 7 个处理；不强制回写。
- 平台前端 `mapProject` 增加 `projectType / tags / enabledModules` 映射。

### 13.4 平台 UI

- 项目矩阵“类型”列：优先显示 `projectType` 的中文标签；为空时回退现有 `kind`。
- “技术栈”列：优先展示 `tags`，为空时回退 `stack`。
- 项目详情头部：类型徽标 + 标签 chips。
- 项目详情页签按 `enabledModules` 过滤，映射关系：
  - `overview` → 概览
  - `portrait` → 系统画像
  - `endpoints` → 接口清单
  - `conventions` → 规范
  - `wiki` → 业务 Wiki
  - `workflow` → 工作流
  - `codegraph` 在平台没有对应页签，忽略
- 过滤顺序：项目当前 `enabledModules` → 快照 `payload.config.enabledModules` → 全部；`overview` 始终保留。
- 平台设置页不加矩阵（按已确认范围）。

## 14. 错误处理与边界

- 未知模块 id、非法类型：400，并返回具体字段，不静默丢弃。
- `enabledModules` 为空：归一化为类型默认值；API 层仍返回重置后的结果。
- `PATCH` 时项目正在分析：允许修改配置，但客户端禁用入口；服务端不强制拒绝，避免后台任务与配置锁死。
- 标签超限：截断到 20 个 / 40 字符，返回 `truncatedTags: true` 供 UI 提示。
- 模型建议标签不在目录内：丢弃，不写入自定义标签；自定义标签只来自用户输入。
- 旧快照缺 `payload.config`：视为全部模块已分析，`needsReanalysis` 为空。
- 旧项目缺配置字段：注册表初始化时迁移；迁移失败不阻塞列表，读取时按默认值兜底。
- 关闭 `portrait` 时已有架构产物保留在磁盘，不删除；重新启用后可直接读取旧产物，或重新分析生成新的。

## 15. 迁移与兼容

### 15.1 插件端

`ProjectRegistry.init()` 加载 `projects.json` 后：

- 对缺少 `projectType` 的项目执行一次 `normalizeProjectConfig`：
  - `projectType = inferProjectType(project)`；
  - `tags = project.stack ∩ TAG_CATALOG`（保留检测到的已知标签）；
  - `enabledModules = DEFAULT_MODULES[projectType]`；
  - `configSource = 'default'`。
- 统一 `save()` 一次，避免逐条写盘。
- 迁移是幂等的；已有配置的项目不覆盖。

### 15.2 平台端

- 新库：`schema.sql` 直接包含三列。
- 旧库：执行 `migrate-project-config.sql`；迁移文件可重复执行前需人工确认（MySQL 8 不支持 `ADD COLUMN IF NOT EXISTS`），文档里注明只执行一次。
- 旧数据：三列为 NULL，读取时回退；不自动回填，避免误判历史项目类型。

### 15.3 版本

- 插件版本 `1.0.2` → `1.0.3`；根仓库版本不变。
- `CHANGELOG.md` 增加“项目类型与模块配置”条目。

## 16. 测试与验收

### 16.1 单元测试

- `plugin/tests/project-config.test.js`：
  - 三种类型的默认模块；
  - 归一化：非法类型回退、标签去重/截断、未知模块过滤、概览强制保留、空模块回默认；
  - `inferProjectType` 各分支。
- `plugin/tests/registry.test.js`（或现有注册表测试）：
  - 创建时带类型/标签/默认模块；
  - 重复导入只更新传入字段；
  - 旧记录迁移一次且幂等。
- `plugin/tests/arcvista.test.js` / `http` 测试：
  - `GET /api/config` 形状；
  - `POST /api/projects` 带类型/标签；
  - `PATCH /api/projects/:id/config` 四种语义与 400；
  - `needsReanalysis` 计算；
  - 禁用 codegraph 时 `/codegraph` 返回 409。
- 新增分析裁剪测试（临时目录）：
  - 关闭 `endpoints/conventions/wiki/codegraph/portrait/workflow` 后对应 payload 为空；
  - 关闭 workflow 不产生“没有工作流产物”风险误报；
  - `payload.config` 写入正确。

### 16.2 平台测试

- `platform/server/test/sync.test.js` 扩展：
  - ingest 写入 `project_type/tags/enabled_modules`；
  - 旧 payload 不带字段时写入 NULL；
  - `GET /api/projects` 返回新字段；
  - 项目详情返回配置。

### 16.3 手工验证

- 导入一个混合型项目（如 CloudMall 副本）：模型建议类型/标签，确认后默认 7 个模块。
- 导入一个纯前端项目：默认 6 个模块，接口清单不在页签中。
- 在项目里删除“系统画像”并应用：页签消失；重新分析后不启动 Archify。
- 删除“代码图谱”后点击构建：返回 409，UI 隐藏构建入口。
- 重新启用一个从未分析过的模块：出现“需要重新分析”提示。
- 修改项目类型：确认重置模块，页签按新默认变化。
- 插件设置页矩阵与代码常量一致。
- 同步到平台：平台矩阵显示类型/标签，项目详情页签与插件一致。

### 16.4 命令

```bash
pnpm test
pnpm check
pnpm build:web
```

UI 变更需在 DSH 面板与浏览器版各验证一次；Host half 改动需重启 DSH 后验证。

## 17. 实施顺序

1. 常量与纯函数：`project-config.js` + 单测。
2. 注册表：新字段、归一化、旧记录迁移 + 单测。
3. API：`GET /api/config`、创建/`PATCH` 配置、`needsReanalysis`、codegraph 409 + 测试。
4. 导入 UI：类型卡片、标签选择、模型建议接入、提交字段。
5. 项目信息编辑：类型/标签弹框、类型变更确认。
6. 模块弹层：勾选、恢复默认、应用、重新分析提示。
7. 设置页只读矩阵。
8. 分析裁剪：scanner/analyzer 开关、payload.config、进度调整 + 测试。
9. 平台：迁移、ingest、API、前端展示与页签过滤 + 测试。
10. 文档、版本号、验证记录。

## 18. 风险与取舍

- `plugin/client.js` 已 5,386 行，本功能预计再增 400–600 行；本次不拆分，避免范围失控，但会把新逻辑集中在少量函数内，便于下一轮抽取。
- 模型建议的类型/标签可能不稳定；确定性兜底和用户确认是必须的，模型结果不能直接落库而不经用户。
- 关闭模块会改变健康度相关信号（如规范、工作流风险）；已通过“基础扫描始终执行”和“抑制误报”控制，但仍需在验证记录里说明指标可能变化。
- 平台旧库迁移只执行一次；迁移前需备份，文档与 CHANGELOG 注明。
- 旧项目迁移按 `type/stack` 推断，可能把“Node 工具库”判成 `mixed`；用户可在项目信息里改，类型变更会重置模块。
- `enabledModules` 与分析范围绑定后，历史快照的模块范围可能不同；`payload.config` 让对比可解释，但版本对比暂不展示“模块范围变化”，留作后续。

## 19. 验收标准

- 导入时可设置类型/标签，模型建议可见且可改；模型不可用不阻塞导入。
- 三种类型的默认模块与矩阵一致；概览不可删除。
- 项目内可增删模块，页签即时变化；删除后重新分析确实跳过对应分析。
- 设置页只读矩阵正确且不可编辑。
- 平台能接收并展示类型、标签、启用模块；页签与插件一致。
- 旧项目与旧平台数据不报错，按默认值回退。
- `pnpm test`、`pnpm check`、`pnpm build:web` 全部通过。
