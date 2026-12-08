# ArcVista 业务流程模块（process）设计

- 日期：2026-12-08
- 状态：已确认，进入实现
- 范围：DSH 插件端完整可用；平台端只读展示

## 1. 目标

在 ArcVista 里新增「业务流程」模块，从**业务方向**而不是代码结构看系统：

1. 识别这个系统有多少可流程化的**业务域**（领域模块级粒度）；
2. 用户可以手动添加业务（弹框输入业务名称 + 可选「关键领域目录」，目录用于让模型定位相关代码）；
3. 由模型基于代码事实生成该业务域的**结构化流程图**；
4. 流程图生成后用户可编辑：改节点文本、增删节点与连线、调顺序/阶段、给节点追加需求条目；
5. 两个页面：业务列表/卡片页 + 流程图页；
6. 平台项目详情新增只读「业务流程」页签。

非目标（本期不做）：

- 流程图节点下钻到子流程（`subflow` 节点 v1 只是标签）；
- 平台端编辑流程图、反向写回插件；
- 自由拖拽画布（位置由自动布局计算，用户可改结构而非坐标）；
- 从流程图自动生成 Comet/SDD change。

## 2. 关键决策

| 决策 | 选择 | 理由 |
|---|---|---|
| 编辑形态 | 结构化步骤 + 自动布局 | 数据即「阶段/节点/连线」，画布只负责渲染；编辑简单、图永远可读 |
| 业务粒度 | 领域模块级（订单域、支付域） | 用户确认；与关键领域目录天然对齐 |
| 域与图 | 一个域 = 一张主流程图 | 页面保持两层；域内多条流程用 `subflow` 节点或分支表达 |
| 持久化 | `.arcvista/process/`，用户编辑优先 | 快照不可变；重新分析不覆盖人工编辑，覆盖需显式「重新生成」 |
| 需求 | 节点级需求条目 | 填补模型未识别到的业务规则/期望/待确认项 |
| 触发 | 按需：先识别清单，再逐个生成流程图 | 成本可控，避免一次分析烧 N 次模型 |
| 范围 | 插件端 + 平台只读 | 平台只读能立即产生组织价值，写回通道复杂度太高 |

## 3. 产物布局

```text
<project>/.arcvista/process/
├─ index.json                  # 候选清单 + 业务摘要 + 识别状态
└─ businesses/
   ├─ order.json               # 一个业务域 = 一个文件 = 一张主流程图
   └─ payment.json
```

`index.json`：

```json
{
  "schema": 1,
  "updatedAt": "…",
  "identify": {
    "status": "idle | queued | running | ready | failed | interrupted",
    "startedAt": "…", "finishedAt": "…", "durationMs": 1234,
    "model": { "provider": "…", "model": "…" },
    "stages": [], "error": null, "candidateCount": 4
  },
  "candidates": [
    {
      "key": "order", "name": "订单", "summary": "…",
      "domainPaths": ["src/main/java/com/shop/order"],
      "evidence": [{ "path": "…", "label": "…" }],
      "confidence": 0.8,
      "state": "new | adopted | dismissed",
      "businessId": "order",
      "createdAt": "…", "updatedAt": "…"
    }
  ],
  "businesses": [
    {
      "id": "order", "name": "订单", "source": "model | manual",
      "flowStatus": "idle | queued | running | ready | failed | interrupted",
      "nodeCount": 7, "edgeCount": 8, "requirementCount": 2,
      "createdAt": "…", "updatedAt": "…"
    }
  ]
}
```

业务记录 `businesses/<id>.json`：

```json
{
  "schema": 1,
  "id": "order",
  "name": "订单",
  "summary": "从加购到下单、取消的订单生命周期",
  "source": "model | manual",
  "domainPaths": ["src/main/java/com/shop/order"],
  "evidence": [{ "path": "…", "label": "…" }],
  "createdAt": "…", "updatedAt": "…",
  "flow": {
    "status": "idle | queued | running | ready | failed | interrupted",
    "revision": 3, "editedAt": "…", "generatedAt": "…",
    "generator": "model | manual",
    "model": { "provider": "…", "model": "…" },
    "durationMs": 12345, "attempts": 1, "error": null,
    "stages": [{ "key": "collect", "label": "收集事实", "status": "done", "startedAt": "…", "finishedAt": "…", "durationMs": 800 }]
  },
  "graph": { "nodes": [], "edges": [] }
}
```

节点：

```json
{
  "id": "n3",
  "type": "start | step | decision | end | subflow",
  "stage": "trigger | validate | process | persist | notify | respond",
  "title": "库存是否充足",
  "detail": "…",
  "owner": "src/main/java/com/shop/inventory",
  "evidence": [{ "path": "…", "label": "…" }],
  "requirements": [
    { "id": "r1", "text": "库存不足时应提示可预约", "kind": "rule | expectation | question", "createdAt": "…" }
  ]
}
```

连线：

```json
{ "id": "e4", "from": "n3", "to": "n5", "label": "充足", "kind": "normal | failure | async" }
```

约定：

- **阶段固定 6 个**：`trigger / validate / process / persist / notify / respond`。模型只能选不能自造，保证布局、筛选、平台只读图三处一致。
- **坐标不入库**：`layoutGraph` 按阶段分列、按遍历序排行，把 `x/y/w/h` 算出来给渲染层。换布局算法不需要迁移数据。
- `graph` 上限：60 节点、120 连线、每节点 20 条需求；标题 80 字、详情 600 字。
- 业务 id 从名称生成 slug，中文名回退 `biz-<hash>`，冲突加序号；id 只允许 `[a-z0-9-]`。

## 4. 识别链路

`POST /process/identify` 启动后台 job（内存 Map + `index.json.identify` 持久化）：

1. 取最近快照的扫描事实（units / modules+路径 / endpoints / frameworks / readme 摘要 / risks）；
2. `llm.callJson` 一次调用，要求输出业务域候选：
   `{"businesses":[{"name","summary","domainPaths":[],"evidence":[{"path","label"}],"confidence":0-1}]}`；
3. 归一化：去重（同名/同目录）、最多 20 个、路径必须是项目内相对路径、confidence 夹到 0–1；
4. 与已有候选按 key 合并：已 `adopted`/`dismissed` 的保持原状态，不重新变 `new`；
5. 写回 `index.json`，状态 `ready`。

模型不可用时 job 失败并记录 `error`，页面显示重试；不静默降级成臆造清单。

## 5. 流程图生成 job

`POST /process/businesses/:id/generate`：

1. 组事实包：业务名称/说明/domainPaths/证据 + 该项目模块与接口 + 该领域目录下的文件清单（可选源码片段，`contextMode: facts | sources`）；
2. 提示词要求输出 `{"nodes":[…],"edges":[…]}`，节点 type/stage 必须在枚举内；
3. `llm.callJson(maxTokens)`，超时沿用设置页的模型超时；
4. 归一化与校验（`normalizeGraph` + `validateGraph`）：无 `start` 时补一个、悬空连线丢弃、自环丢弃、非法枚举回退默认；
5. **需求重挂载**：只按 `node.title` 精确匹配（不按 node id：重生成会重新编号，按 id 匹配会把需求挂到名字不同的步骤上）；匹配不到的进 `orphanRequirements`（存业务记录，页面侧栏「未挂载需求」）；
6. 写入业务文件：`graph`、`flow.status = ready`、`revision + 1`、`generatedAt`、`durationMs`、阶段耗时；
7. 失败：`flow.status = failed` 并保留旧 `graph` 不破坏现场。

生成期间画布只读并轮询状态；完成后自动加载新图。

## 6. 两个页面

**业务列表页（卡片）**

- 顶部：业务数 / 已生成流程图 / 待采纳候选 / 未挂载需求 四个指标；
- 「识别可流程化业务」按钮 → 触发识别 job，按钮进入运行态并显示阶段；
- 候选区：识别出的候选卡片，显示名称、说明、领域目录、证据条数、置信度；操作「采纳并生成 / 仅采纳 / 忽略」；
- 业务区：业务卡片，显示名称、说明、流程图状态（未生成/生成中/已就绪/失败）、节点数、需求数、更新时间；点击进入流程图页；
- 右上「添加业务」：弹框输入**业务名称**（必填）、**关键领域目录**（可选，多行，用于让模型定位相关代码）、业务说明（可选），选择「添加后立即生成流程图」。

**流程图页**

- 面包屑「所有项目 / 项目 / 业务流程 / 业务名」；
- 画布：按 6 阶段分列，节点/连线 / 边标签（成功、失败、异步），缩放与平移沿用系统画像的 SVG 交互；
- 右侧节点详情：类型、阶段、标题、详情、所属目录、证据；下方「需求」列表可增删（类型 rule/expectation/question）；
- 编辑：双击改标题、节点详情可改文本、增删节点与连线、改节点阶段/类型；结构化编辑在右侧面板完成，画布只做选择与高亮；
- 工具栏：重新生成（确认后替换结构、保留需求）、导出 JSON、状态与生成元信息（模型、耗时）；
- 未挂载需求：侧栏单独区块，可指派到节点或删除。

## 7. API

```text
GET   /arcvista/api/projects/:id/process                          # 候选 + 业务 + 识别状态
POST  /arcvista/api/projects/:id/process/identify                 # 启动识别 job
GET   /arcvista/api/projects/:id/process/identify                 # 识别状态轮询
POST  /arcvista/api/projects/:id/process/candidates/:key/adopt    { name?, domainPaths?, generate? }
POST  /arcvista/api/projects/:id/process/candidates/:key/dismiss
POST  /arcvista/api/projects/:id/process/businesses               { name, summary?, domainPaths?, generate? }
GET   /arcvista/api/projects/:id/process/businesses/:bid          # 含 graph + 未挂载需求
PATCH /arcvista/api/projects/:id/process/businesses/:bid          { name?, summary?, domainPaths? }
DELETE /arcvista/api/projects/:id/process/businesses/:bid
PUT   /arcvista/api/projects/:id/process/businesses/:bid/graph    { nodes, edges }   # 用户保存
POST  /arcvista/api/projects/:id/process/businesses/:bid/generate { modelSelection?, contextMode?, customPrompt?, maxTokens?, modelTimeoutMs? }
GET   /arcvista/api/projects/:id/process/businesses/:bid/generate # 生成状态轮询
```

错误一律 `{ error, message }` + 4xx/5xx；删除项目时 `.arcvista` 一并清理（已由现有 `remove` 覆盖）。

## 8. 平台端只读

- 分析时写 `payload.process` = 业务摘要 + 每个业务的 graph；
- **同步时重新读一次 store** 覆盖 `payload.process`（与工作流"同步时重扫"一致），这样改完流程直接同步即可，不必重新分析；
- `platform/web` 项目详情新增「业务流程」页签：左侧业务列表，右侧按阶段分列只读渲染流程图 + 节点详情 + 需求条目；
- 平台不新增表：走现有 `snapshots.payload`。

## 9. 错误处理

| 场景 | 行为 |
|---|---|
| 模型不可用 | job `failed` + 明确错误，页面给重试；不臆造 |
| 模型返回非法 JSON / 枚举越界 | 归一化修复到合法子集；修不出一张合法图则 job 失败，保留旧图 |
| 生成中用户重复触发 | 返回 409 `generating`，不并发 |
| 编辑期间生成完成 | 画布只读期间禁止保存；完成后以新图为准 |
| 业务文件损坏 | 读取时回退为空图并标记 `flow.status = failed`，不抛 500 |
| id 冲突 | 追加序号，不覆盖已有业务 |
| 目录不存在 | 承认用户输入，不校验存在性；事实包生成时按现有文件过滤 |

## 10. 测试

- `tests/process-flow.test.js`：归一化（枚举越界、悬空连线、自环、超限）、阶段布局坐标、需求重挂载（id/标题/未挂载）、摘要计数。
- `tests/process-store.test.js`：CRUD、原子写、id 冲突、候选合并保持状态、payload 摘要、损坏文件回退。
- `tests/process-api.test.js`：路由 200/400/404/409、识别 job 状态机（注入假 llm）、生成 job 落盘、用户保存 graph 后 revision 增长。
- 平台：`platform/server` ingest 测试覆盖 payload 透传；`platform/web` 构建通过。

验收：`pnpm --filter dsh-arcvista test` 全绿、`pnpm check` 通过、`pnpm build:web` 通过、本机 DSH 面板实际走通「识别 → 采纳 → 生成 → 编辑 → 加需求 → 同步」。
