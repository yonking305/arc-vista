# SDD 与 Comet 工作流指南

这份说明面向第一次打开工作流页面的研发、Tech Lead 和项目负责人：先讲清 SDD 与 Comet 的关系，再说明 Native / Classic / OpenSpec / 自定义工作流怎么选、怎么走，最后解释页面、产物预览和平台同步。

**只读约定**：ArcVista 只扫描并渲染项目里的工作流产物。它不会创建、推进、确认或归档 change，也不会修改 `comet-state.yaml`、`verification.md` 等文件。所有推进动作仍在 Comet / OpenSpec 中完成。

## 目录

- [一页看懂](#av-md-一页看懂)
- [怎么选工作流](#av-md-怎么选工作流)
- [总体结构图](#av-md-总体结构图)
- [Native 全流程](#av-md-native-全流程)
- [Classic / OpenSpec 全流程](#av-md-classic-openspec-全流程)
- [产物地图与所有权](#av-md-产物地图与所有权)
- [页面怎么读](#av-md-页面怎么读)
- [同步到平台](#av-md-同步到平台)
- [常见问题与最佳实践](#av-md-常见问题与最佳实践)
- [自定义工作流扩展](#av-md-自定义工作流扩展)

## 一页看懂

SDD（Spec-Driven Development，规格驱动开发）把一句需求拆成可追溯的链路：

**需求 → 规格 → 实现 → 验收 → 归档**

每个阶段都留下文件，而不是只留在对话里。这样跨天、跨会话、跨人接手时，都能回答三个问题：为什么做、做到哪、谁确认过。

Comet 是承载这条链路的可恢复工作流。它把阶段、验收项、阻塞和恢复点写进 change 目录，让 Agent 中断后能接着做；Native 和 Classic 是它两种不同的编排方式。

ArcVista 是这条链路的只读控制台：扫描 `docs/comet`、`openspec`、`.comet`，把 change、阶段、验收、结项和“需要检查”的异常渲染成页面；同步到平台时只发送元数据，不发送源码。

![SDD 生命周期：需求、规格、实现、验收、归档，以及下一轮 change](assets/sdd-lifecycle.svg)

## 怎么选工作流

| 工作流 | 适合什么 | 入口 | 典型产物 |
| --- | --- | --- | --- |
| Native | 单 Agent 的中长任务，目标清楚、验收项能逐条列出；不想维护任务清单 | `/comet`（默认路由）或 `/comet-native` | `brief.md`、`specs/<cap>/spec.md`、`verification.md`、`comet-state.yaml` |
| Classic | 需要先评审需求和技术设计，再拆分任务实施 | `/comet-classic`，并确认 `.comet/config.yaml` 的 `workflows` 含 `classic` | `proposal.md`、`design.md`、`tasks.md`、`verification.md`、`comet-state.yaml` |
| OpenSpec | 团队已经在用 OpenSpec；同一套 delta spec 要合并进正式规格 | 项目先 `openspec init`，在 DSH 用 `/opsx-propose`、`/opsx-apply`、`/opsx-archive` | `proposal.md`、`design.md`、`tasks.md`、`specs/<cap>/spec.md` 或 `delta.yaml` |
| 自定义 | 已有自己的目录约定，或想沿用旧流程 | 代码级适配器，无界面配置 | 目录内至少有 2 个签名文件，如 `brief.md`、`tasks.md`、`verification.md` |

几个容易混淆的点：

- `.comet/config.yaml` 的 `default_workflow` 只决定 `/comet` 默认进入哪一种；能不能用某条工作流，看 `workflows` 列表。
- Native 的产物根由 `native.artifact_root` 决定，默认 `docs`，所以活跃目录是 `docs/comet/changes/<change>/`。
- OpenSpec 同时兼容 `openspec/changes` 和 `docs/openspec/changes`；Classic 也用这套目录布局，靠状态文件区分。
- 同一个目录被多个适配器命中时，按 `native > classic > openspec > custom` 去重；只含零散文档的普通目录不会被误报成需求。

## 总体结构图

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

![总体结构：Comet 产物经适配器进入实时工作流页面，另以元数据同步到平台领导看板](assets/overall-structure.svg)

这条链路有三条边界：

1. **产物是事实来源**：页面实时读取 change 目录，不依赖上一次快照的时间。
2. **快照是轻量摘要**：为离线浏览和平台同步准备，不复制正文。
3. **平台只收元数据**：项目、change、阶段、负责人、时间、进度、验收统计，没有任何源码和文档正文。

## Native 全流程

Native 的主线是 `Shape → Build → Verify → Archive`。它没有 `tasks.md`，一次 change 的完成度由验收项表达，而不是任务勾选。

| 阶段 | 谁做什么 | 产物 | 用户确认 |
| --- | --- | --- | --- |
| Shape（需求收敛） | Agent 和你把目标、范围、验收口径写成简报和规格；Runtime 记录阶段与验收项 | `brief.md`、`specs/<cap>/spec.md`、`comet-state.yaml` | 开工前确认目标；Shape 结束确认验收项 |
| Build（实现） | Agent 按规格实施；Runtime 在每次推进时更新状态 | 代码改动、状态文件 | 中途可暂停、恢复，不需要逐步确认 |
| Verify（验收） | Agent 逐条执行检查并提交结果；Runtime 生成验收报告，失败项回到 Build | `verification.md`（Runtime 生成） | 确认每个验收项的通过或失败 |
| Archive（归档） | Comet 把目录移到归档区，保留完成记录 | `archive/YYYY-MM-DD-<change>/` | `archive_confirmation: automatic` 时通过后自动归档；`required` 时需你确认 |

进度怎么算：

- 只要存在验收项，就按 `passed / total` 计算。
- 还没有验收项时按阶段权重显示：Shape 10、Build 45、Verify 80、Archive 100。这是“走到哪一步”的估算，不是完成度。
- 归档后固定 100%，结项日期优先取归档目录日期。

![Native 产物地图：brief、spec、delta 与 children 由 Agent 编辑；comet-state、verification、capability-association 由 Runtime 维护；正式 specs 不单独扫描](assets/native-artifacts.svg)

## Classic / OpenSpec 全流程

Classic 与 OpenSpec 的主线是 `Open → Design → Build → Verify → Archive`，比 Native 多了“先写提案、再做设计、拆任务”的前置评审。

| 阶段 | 谁做什么 | 产物 | 用户确认 |
| --- | --- | --- | --- |
| Open（需求） | Agent 和你整理背景、目标、范围与验收口径 | `proposal.md` | 确认需求与范围 |
| Design（设计） | Agent 写技术方案、接口与取舍 | `design.md` | 确认设计 |
| Build（实现） | Agent 拆 `tasks.md` 并逐项实施 | `tasks.md`、代码改动 | 按任务节奏推进 |
| Verify（验收） | Agent 对照任务与验收项检查 | `verification.md` | 确认验收结果 |
| Archive（归档） | 归档 change，并由 OpenSpec/Comet 的归档流程把 delta spec 合并进正式规格 | `archive/`、`specs/<cap>/spec.md` | 归档前确认 |

进度怎么算：

- 优先看 `tasks.md` 的 `- [ ]` / `- [x]` 完成率。
- 没有任务项时退回验收通过率；两者都没有就是 0，不猜测。
- 阶段也只在有真实证据时才推断：有验收结果算 Verify，有任务项算 Build，有设计文档算 Design，否则算 Open。

delta spec 用来描述“这次变更对正式规格做了什么”：新增、修改或删除哪条 requirement。它可以在 `specs/<cap>/spec.md`，也可能是 `specs/<cap>/delta.yaml`。合并发生在归档流程里，ArcVista 只把 capability 名作为关联标签展示。

![Classic 与 OpenSpec 产物地图：proposal、design、tasks、delta spec 与 verification，状态文件由 Runtime 维护](assets/classic-artifacts.svg)

## 产物地图与所有权

| 路径 | 内容 | 谁维护 | ArcVista 怎么用 |
| --- | --- | --- | --- |
| `docs/comet/changes/<change>/brief.md` | 目标、范围、验收口径 | Agent 可写 | 作为标题、摘要和需求简报预览 |
| `docs/comet/changes/<change>/specs/<cap>/spec.md` | 本次 change 的完整目标规格 | Agent 可写 | 规格预览、capability 关联 |
| `docs/comet/changes/<change>/specs/<cap>/delta.yaml` | 对已关联 capability 的增量变更 | Agent 可写 | 只用于 capability 关联；详情接口会读取 delta，但页面当前只展示 capability 名，不渲染 delta 正文 |
| `docs/comet/changes/<change>/verification.md` | 实际验收结果的阅读视图 | Runtime 维护 | 只读预览；编辑报告不能推进 Run |
| `docs/comet/changes/<change>/comet-state.yaml` | 阶段、状态、负责人、验收、阻塞、恢复点 | Runtime 维护 | 只解析元数据，不返回正文和恢复点 |
| `docs/comet/changes/<change>/children.yaml` | Supervisor 子任务、依赖与验收覆盖 | Agent 可写 | 关联信息，不渲染正文 |
| `docs/comet/changes/<change>/capability-association.yaml` | capability 关联草稿 | Runtime 维护 | 不解析也不展示；不要手删，撤销用 Comet 命令 |
| `docs/comet/archive/YYYY-MM-DD-<change>/` | 已结项 change | Runtime 维护 | 已归档列表、结项日期、周期 |
| `docs/comet/specs/<cap>/spec.md` | 归档后的正式规格 | 归档流程 | 不单独扫描；capability 标签来自该 change 的 `specs/` |
| `docs/openspec/changes/<change>/proposal.md`、`design.md`、`tasks.md` | 提案、设计、任务 | Agent 可写 | 文档预览与任务进度 |
| `docs/openspec/changes/<change>/verification.md` | 验收报告 | Agent 可写 | 验收统计与预览 |
| `openspec/specs/<cap>/spec.md` | OpenSpec 正式规格 | 归档流程 | 不单独扫描；capability 标签来自该 change 的 `specs/` |

三条规则：

- **活跃、归档、正式规格是三件事**。活跃 change 在 `changes/`，已结项在 `archive/`，正式 spec 是归档后的稳定产物。本版本不把正式 spec 目录单独当作 change 扫描，页面上的 capability 标签只来自 change 自己的 `specs/`。
- **归档不等于 git commit**。归档只是工作流生命周期结束；代码有没有提交、有没有发布，仍由 Git 和发布流程决定。
- **不要手改状态和验收**。Native 的 `comet-state.yaml` 与 `verification.md` 由 Runtime 维护；Classic / OpenSpec 的状态文件同样由 Runtime 维护，验收报告按对应工作流写入。手改状态会与下一次恢复冲突，编辑报告也不会推进 Run。

## 页面怎么读

页面分成四层：顶部标题与动作、五个 KPI、三栏工作区、右侧状态栏。“说明”按钮打开右侧指南；指南开头的目录可以直接跳到对应章节，图片和表格会随抽屉宽度自适应。

![工作流页面结构示意：五个 KPI、左侧 Changes Explorer、中间生命周期/验收/检查、右侧产物与运行状态](assets/workflow-page-map.svg)

- **KPI**：活跃变更、已归档变更、正在执行、失败或阻塞、待验收项。活跃/归档是 change 状态；正在执行只统计 Build/Verify 阶段；失败或阻塞包含 `invalid` 和带阻塞的活跃 change；待验收项是所有未归档 change 的 `pending` 验收和。
- **左侧 Changes Explorer**：全部 / 活跃 / 已归档三个筛选页签，默认“全部”，显示变更数；每行是 workflow + 阶段、标题、状态、验收进度和更新时间。`invalid` change 会保留在“活跃”分组并标为“需检查”，不会被静默丢掉。
- **中间详情**：选中 change 后直接显示，不需要再开抽屉。依次是标题与 `Archive/Active` 状态、生命周期阶段（Shape → Build → Verify → Archive，Classic/OpenSpec 为 Open → Design → Build → Verify → Archive）、验收状态和检查结果。
- **关键产物**：brief、spec、verification 等可点击打开产物预览抽屉；`comet-state.yaml` 只显示元数据，不渲染 `run_checkpoint`。
- **验收状态**：显示 A1..An 的通过/失败/阻塞/待定、文本与原因；百分比按 `passed / total` 计算，归档 change 显示 100%。
- **检查结果**：优先显示结构化检查项（名称、状态、exit code、耗时、说明），完整验收报告折叠在下方，不默认铺开长文。
- **右侧状态栏**：关键产物、循环与恢复、变更范围、阻塞项、任务状态（来源、阶段、执行者、验收结果）、执行历史（轮次、通过/失败、摘要、时间）和 Git 摘要（分支、HEAD、未提交状态）。
- **进度条**：Native 来自验收（或 Shape 阶段权重），Classic/OpenSpec 来自任务或验收，归档为 100%。

![页面示意：左侧 Changes Explorer、中间生命周期与验收、右侧产物与运行状态](assets/workflow-page-demo.svg)

点击“关键产物”中的 brief/spec/verification 会打开右侧预览抽屉：

![产物预览抽屉示意：brief、spec、verification 的 Markdown 内容](assets/change-drawer-demo.svg)

## 同步到平台

点击“同步到平台”时，插件先实时扫描一次工作流目录，把 change 摘要放进同步 payload；平台按 `(project_id, change_key)` 幂等 upsert，不会重复建需求。平台端已经实现 `workflow_changes` 表、`/api/workflow/metrics`、`/api/workflow/changes`、`/api/projects/:slug/workflow` 和 SDD 交付看板；旧库需先执行 `platform/server/db/migrate-workflow-changes.sql`，新库直接使用 `schema.sql`。

![平台同步结构：项目与 change 摘要写入 workflow_changes，经月度聚合 API 进入领导看板](assets/platform-sync.svg)

同步 payload 有两部分，不要混为一谈：

- **顶层 `workflow` 摘要**：由 `workflowSyncSummary` 裁剪，只含 `generatedAt`、`changes`、`metrics`；平台只消费 `changes`，月度指标由平台按库内数据实时聚合。
- **`snapshot.payload.workflow`**：出站同步时会先经过同一个 `workflowSyncSummary` 清洗，再写入 payload；本地快照文件仍保留完整目录摘要。同步请求里的快照摘要只含 `generatedAt`、`changes`、`metrics`，不再包含 `sourcePath`、`warnings`、`workspace`、`children`、`verification`、`blockers`、`artifacts` 或正文。如果实时扫描失败，插件退回本地快照摘要，并在响应 `warnings` 中说明。

顶层 `workflow` 摘要的 change 字段（与 `syncWorkflowChange` 一致）：

| 字段 | 例子 | 用途 |
| --- | --- | --- |
| `key` | `wf_3f2a...` | 跨同步稳定标识，归档后不变 |
| `requirementId` | `WF-...` | 平台展示的需求引用，32 位 |
| `name` / `title` / `summary` | change 名、需求标题、一段摘要 | 列表与详情展示 |
| `workflow` / `status` / `phase` | native / active / verify | 筛选、阶段统计 |
| `owner` | 负责人 | 负责人维度 |
| `startedAt` / `targetAt` / `estimatedFinishAt` / `completedAt` / `archivedAt` / `lastActivityAt` | 时间 | 月度、周期与排序指标 |
| `progress` / `progressSource` | 88 / acceptance | 进度展示 |
| `acceptance` / `tasks` | passed/total、done/total | 验收与任务统计 |
| `blockedReason` | 阻塞原因 | 风险列表 |
| `capabilities` | capability 名 | 关联标签 |

`workflowSyncSummary` 不包含：源码、`brief.md` / `spec.md` / `delta.yaml` 正文、产物路径、warnings、workspace、children、`verification.md` 正文与 `comet-state.yaml` 的恢复点。顶层摘要和出站的快照摘要都走这套规则。

平台端已实现，领导看到的是：

- **总览的“SDD 交付节奏”**：本月启动、本月结项、净增、平均周期、阻塞/超期，近 6 个月柱状图，最近结项和风险需求。
- **SDD 交付页**：项目、需求、工作流、负责人、启动、预计结束、进度、阶段、交付状态、结项时间；已结项行显示周期天数。
- **项目详情的工作流 Tab**：change 列表、阶段、验收、能力标签；不展示正文。产物名称暂不在平台展示（同步契约未包含 `artifacts`），仍在插件端工作流页查看。

月度指标定义：

| 指标 | 定义 |
| --- | --- |
| 进行中 | `status = active` 的 change |
| 结项 | `status = archived` 的 change |
| 本月启动 | `startedAt` 落在本月的 change |
| 本月结项 | `completedAt` 落在本月的 change |
| 本月净增 | 本月启动 − 本月结项，可为负 |
| 平均/中位周期 | 同时有启动和结项时间的已归档 change |
| 按期完成率 | 有 `targetAt` 的结项中 `completedAt <= targetAt` 的比例 |
| 超期 | 进行中且 `targetAt < 当前时间` |
| 阻塞 | 进行中且有阻塞记录（`blockers`）或 `blockedReason` |
| 工作流分布 | 按 native / classic / openspec / custom 分组的进行中 / 已归档数量 |
| 验收通过率 | 所有 change 的验收通过数 / 验收项总数 |

“本月”和月度柱状图按 `Asia/Shanghai` 计算。同步失败时平台保留上一份成功数据，工作流页面的实时数据不受影响。

## 常见问题与最佳实践

- **Native 没有 `tasks.md`**。不要为了“看起来完整”手写任务清单；验收项才是 Native 的完成度来源。
- **不要手改 `comet-state.yaml` 或 `verification.md`**。阶段、验收结果和恢复点由 Runtime 维护；Native 的验收报告由 Runtime 生成，Classic 的报告由验收流程写入。要改就回到对应工作流里改，编辑报告不会推进 Run。
- **验收 ID 要稳定**。A1、A2 这些编号是页面、验收报告和阻塞项的共同引用；中途重排会让历史记录对不上。
- **“预计结束”是估算**。有 `targetAt` 时直接显示目标日期；否则按启动时间和当前进度线性外推，只在进度大于 0 时给出，所以它会随进度变化，不是承诺日期。
- **同名 change 不会串**。`key` 由工作流、名称和创建时间一起决定；重建同名 change 会得到新 key，归档保留原创建时间，所以归档前后身份不变。没有创建时间时改用来源路径区分，移动目录可能得到新 key。
- **新建和归档都在 Comet / OpenSpec 里做**。ArcVista 没有“新建”“推进”“归档”按钮；操作完成后刷新页面或点刷新即可看到变化。
- **归档不等于发布**。它只表示工作流的生命周期结束。
- **“需要检查”不是删除**。它表示状态文件读不出来或解析不安全；条目会保留，点开详情看 warnings，再决定修文件还是重新初始化。
- **多工作流可以共存**。同一个项目里 Native、Classic、OpenSpec 的 change 会一起展示，详情中的生命周期会自动补“设计”。
- **平台同步失败不清空页面**。先检查平台地址和网络，再重试；实时数据仍以项目产物为准。

## 自定义工作流扩展

如果团队已有自己的目录约定，可以新增代码级适配器，不需要改页面和 API。适配器复用统一的文档扫描器 `scanDocumentWorkflow`，主要声明四件事：

| 配置 | 作用 |
| --- | --- |
| `workflow` / `workflowLabel` | 页面标签与统计分组，例如 `custom` / 自定义 |
| `roots` | 候选根目录列表，例如 `docs/comet/changes`、`openspec/changes` |
| `claim(projectRoot, changeDir)` | 判断一个目录是否属于该工作流；默认看签名文件数量 |
| `artifacts` | 可预览的文档列表：文件、key、显示名 |

示例里的 `signatureCount` 与 `scanDocumentWorkflow` 来自同一个模块，新增适配器时一并导入：

```js
import { scanDocumentWorkflow, signatureCount } from '../document.js';
```

```js
scanDocumentWorkflow(root, options, {
  workflow: 'custom',
  workflowLabel: '自定义',
  roots: ['.comet/changes', 'docs/comet/changes', 'openspec/changes', 'docs/openspec/changes'],
  artifacts: [
    { file: 'brief.md', key: 'brief', label: '需求简报' },
    { file: 'proposal.md', key: 'proposal', label: '变更提案' },
    { file: 'tasks.md', key: 'tasks', label: '任务清单' },
    { file: 'verification.md', key: 'verification', label: '验收报告' },
  ],
  includeBrief: true,
  claim: async (projectRoot, changeDir) => (await signatureCount(projectRoot, changeDir)) >= 2,
});
```

边界：

- 自定义工作流是**代码级扩展**，本阶段不提供“用户自定义目录/阶段映射”的配置界面。
- 不要求安装 Comet；只要能解析出阶段、验收或任务，就能进入同一套列表、详情和指标。
- 解析不出来的字段留空，不猜测；目录不满足签名条件就不上报，避免把普通文档目录当成需求。
- 新增适配器后，同步到平台的 `workflow` 字段会带上新类型，平台按同一张表聚合。

ArcVista 的职责始终是“读懂并展示”，不是“驱动流程”。把工作流跑好，页面自然准确。
