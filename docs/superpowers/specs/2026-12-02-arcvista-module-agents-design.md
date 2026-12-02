# ArcVista 模块 Agent 架构设计

- 状态：已确认设计，基础实施计划已拆
- 日期：2026-12-02
- 范围：把 ArcVista 的 7 个分析模块改为「项目级 Supervisor + 模块子 agent」

## 1. 目标

把每个模块从「后台 job 中的一个函数」升级为独立的、可持续的 agent：

- 每个模块拥有自己的 DSH 子会话、上下文和工具权限；
- 模块可以单独触发，也可以由项目 Supervisor 统一调度；
- 模块 agent 可以进入会话继续追问、继续分析；
- 模块只产出隔离结果，由 Supervisor 校验后合并到项目快照；
- 未来新增模块只需增加模块注册项，不修改 Supervisor 调度逻辑。

目标模块：

```text
概览
系统画像
代码图谱
接口清单
规范
业务 Wiki
工作流
```

## 2. 非目标

- 不把 7 个模块做成 7 个独立 DSH 根会话；它们始终是项目 Supervisor 的子 agent。
- 不让模块 agent 直接写项目源码或最终快照。
- 不在本阶段实现「模块市场」或跨项目共享 agent。
- 不在本阶段改变平台端的数据模型；平台仍接收同步后的快照。
- 不要求浏览器版 ArcVista 提供 DSH 原生会话；浏览器版只展示结果和状态。

## 3. 决策摘要

| 决策 | 结果 |
|---|---|
| 总体形态 | 方案 C：每个模块一个独立 agent |
| 主 agent 生命周期 | 每个项目一个常驻/可恢复 Supervisor |
| 模块 agent 生命周期 | 按需创建，后续复用同一会话 |
| 模块产物 | 写隔离目录，Supervisor 合并 |
| 触发入口 | ArcVista 面板 + DSH 主 agent 工具 |
| 模块会话 | 跳转 DSH 原生会话追问 |
| 确定性模块 | 也必须走一次模型 agent |
| 确定性模块模型 | 默认 fast 模型；系统画像 / Wiki 等默认 strong 模型 |
| 事实来源 | 确定性工具提供事实，模型只做分析/归纳/解释 |
| 部分提交 | 默认不提交；用户显式确认后允许提交部分快照 |
| 大规模调度 | 模块超过容量时启用两级调度（Supervisor → Group Lead → 模块） |
| 项目移除 | 停止 Supervisor 树，dispose live agent，并归档 DSH 会话 |

## 4. 运行时架构

```text
DSH Host
  ├─ ArcVista Host Service
  │   ├─ Project Registry / Snapshot Store
  │   ├─ Module Registry
  │   ├─ Shared Read-only Tools
  │   └─ Merge Writer
  │
  ├─ Supervisor Agent（每个项目一个，root session）
  │   ├─ 概览 agent
  │   ├─ 系统画像 agent
  │   ├─ 代码图谱 agent
  │   ├─ 接口清单 agent
  │   ├─ 规范 agent
  │   ├─ 业务 Wiki agent
  │   └─ 工作流 agent
  │
  └─ DSH native session UI（用于进入模块会话）
```

- Supervisor 是 DSH root agent，由 Host 通过 `ctx.agents.create()` 创建，或通过 `ctx.agents.resume()` 恢复。
- 模块 agent 是 Supervisor 的 local continuable 子 agent，由 `ctx.subagents.startActivation()` 创建；实现使用当前 profile 的 spawn provider，provider 不可用时明确失败而不是降级为串行 job。
- 模块 agent 只读源码；所有工具由 Host 提供，写操作只发生在模块隔离产物目录，模块没有任意文件系统权限。
- 当前 DSH 的 `maxDepth` 默认是 1，扁平模式是 Supervisor → 模块一层；启用两级调度时需要把 `maxDepth` 调到 2，并同步调大 `maxActiveSubagents`。
- 默认 `maxActiveSubagents` 为 8；当前 7 个模块在扁平模式可以放下，模块超过容量时切换到两级调度。

## 5. 模块注册表

模块不是写死在 Supervisor prompt 里的。Host 启动时注册模块定义：

```js
{
  id: 'endpoints',
  label: '接口清单',
  description: '扫描 Controller、路由、鉴权与模块归属',
  group: 'contract',
  skill: 'arcvista-endpoints',
  input: 'endpoint-collector',
  tools: ['scanEndpoints', 'readSnapshot', 'readSource'],
  outputSchema: EndpointResultSchema,
  merge: mergeEndpoints,
  model: 'fast',          // fast | strong | inherit
  required: true
}
```

约定：

- `id` 稳定，用作目录名和会话映射键；
- `skill` 是模块专属提示词/技能，可以随插件发布；
- `input` 是 Host 预采集器；模块 agent 不重复扫描；
- `tools` 是允许模块调用的只读工具；
- `outputSchema` 是结构化结果契约；
- `merge` 是 Supervisor 合并到快照的适配器；
- `required` 决定全量分析是否要求该模块成功。

新增模块 = 增加一条注册项 + 对应 skill + collector + schema + merge，不需要改 Supervisor 代码。

## 6. 模块 Agent 契约

### 6.1 输入

Host 在每个模块运行前写入一份只读输入：

```json
{
  "runId": "run-20261202-001",
  "projectId": "cloud-mall",
  "projectRoot": "/path/to/project",
  "version": "#3",
  "moduleId": "endpoints",
  "collected": {
    "data": {},
    "factsHash": "sha256:...",
    "generatedAt": "2026-12-02T..."
  },
  "previous": {
    "version": "#2",
    "result": {}
  },
  "changeSummary": "snapshot #2 -> #3 的主要变化"
}
```

### 6.2 输出

模块 agent 必须返回符合 `outputSchema` 的结构化结果：

```json
{
  "moduleId": "endpoints",
  "version": "#3",
  "status": "ready",
  "summary": "当前快照包含 184 个端点，集中在 gateway、order、payment 三个服务。",
  "facts": {
    "endpointCount": 184,
    "services": ["gateway", "order", "payment"]
  },
  "findings": [
    { "title": "支付服务缺少鉴权标注", "detail": "...", "severity": "medium" }
  ],
  "evidence": [
    { "path": "order/src/main/java/...", "line": 42, "label": "路由定义" }
  ],
  "warnings": []
}
```

规则：

- `facts` 必须来自 Host 预采集数据；Supervisor 校验 `facts` 与 `factsHash` 对应关系；
- 模型只能生成 `summary`、`findings`、`warnings` 等解释字段，不能改写事实数字和端点清单；
- 失败时返回 `status: "failed"`、`error`、`evidence`，或由 Host 记录失败；
- 模块不直接写最终快照；Host 将结果写入隔离目录。

### 6.3 隔离产物

```text
<project>/.arcvista/
  runs/
    <runId>/
      input/<moduleId>.json
      modules/<moduleId>/
        result.json
        artifacts/...
```

全部 required 模块成功，或用户显式确认提交部分快照后，Supervisor 通过 Merge Writer 生成快照版本，并把需要的模块产物发布到：

```text
<project>/.arcvista/modules/<moduleId>/vNNN/
```

## 7. Supervisor 契约

Supervisor 只负责编排、校验、合并和失败处理，不直接分析模块内容。

### 7.1 Supervisor 工具

注册在 Supervisor agent 的 scoped context（`agentCtx`）上：

- `arcvista_list_modules`：读取模块注册表；
- `arcvista_run_module({ moduleId, reason? })`：创建或复用模块子 agent，等待结果；
- `arcvista_run_all({ modules? })`：按注册表和并发策略跑全部/指定模块；
- `arcvista_merge_run({ runId, partial? })`：校验结果并写快照；`partial` 只能由用户显式确认；
- `arcvista_status({ runId? })`：读取当前运行状态。

### 7.2 调度规则

1. UI 或 DSH 主 agent 向 Supervisor 发送 `run_all` / `run_module`。
2. Supervisor 读取模块注册表，决定本次要跑的模块。
3. Supervisor 调 `arcvista_run_all` 或 `arcvista_run_module`。
4. Host 运行共享 collector，写入每个模块的输入。
5. Host 通过 `ctx.subagents.startActivation()` 创建或复用模块子 agent。
6. Supervisor 收到结构化结果，检查 schema、factsHash、证据和必填字段。
7. 全部 required 模块成功后，Supervisor 调 `arcvista_merge_run` 写快照。
8. 任一 required 模块失败时，保留 run 产物，Supervisor 决定重试；默认不写最终快照。
9. 用户可以显式选择「提交部分快照」；只有用户确认后，Supervisor 才用 `partial: true` 调合并工具，失败模块在快照中标记为 unavailable。

### 7.3 并发与两级调度

- 默认并发 3 个模块 agent，可配置；
- 模块之间不共享可变状态；
- 共享 collector 只跑一次，结果广播给模块；
- 并发上限受 DSH `maxActiveSubagents` 约束；
- Supervisor 自己不占子 agent 槽位。

模块数超过容量（默认 8）时自动启用两级调度：

```text
Supervisor
├─ discovery lead
│  ├─ 概览
│  ├─ 系统画像
│  └─ 代码图谱
├─ contract lead
│  ├─ 接口清单
│  └─ 规范
└─ knowledge lead
   ├─ 业务 Wiki
   └─ 工作流
```

- Group Lead 也是常驻/可恢复的 DSH 子 agent，负责组内模块调度和结果汇总；
- Group Lead 向 Supervisor 汇报，不直接写快照；
- 模块注册项增加 `group` 字段；新模块自动挂到对应组；
- 两级模式需要 `maxDepth >= 2`，并相应调大 `maxActiveSubagents`；
- 模块数回到容量以内时，可继续使用扁平调度。

## 8. 触发与 UI

### 8.1 ArcVista 面板

- 项目详情顶部「分析项目」：向 Supervisor 发送 `run_all`；
- 每个模块卡片：显示状态（idle/queued/running/ready/failed），提供「单独分析」；
- 每个模块卡片提供「进入会话」，跳转 DSH 原生模块子会话；
- 全量分析时显示 Supervisor 和各模块的实时状态；
- 失败模块显示错误、重试按钮和修复建议（沿用现有架构失败建议模式）；
- required 模块失败时，提供「提交部分快照」按钮，必须二次确认；
- 部分快照在项目详情中标注缺失模块和失败原因。

### 8.2 DSH 主 agent

注册 agent 工具：

- `arcvista_analyze({ projectId, modules? })`
- `arcvista_run_module({ projectId, moduleId })`
- `arcvista_status({ projectId })`

工具和面板按钮调用同一个 Host Service，不维护两套逻辑。

### 8.3 浏览器版

- 展示模块结果、状态和失败原因；
- 不展示/不跳转 DSH 原生模块会话；
- 明确提示「进入 agent 会话请使用 DSH 面板」。

## 9. 会话与生命周期

### 9.1 映射持久化

Host 在项目级数据目录保存：

```json
{
  "projectId": "cloud-mall",
  "supervisorSessionId": "session-...",
  "groups": {
    "discovery": { "sessionId": "session-..." },
    "contract": { "sessionId": "session-..." },
    "knowledge": { "sessionId": "session-..." }
  },
  "modules": {
    "endpoints": { "sessionId": "session-...", "lastVersion": "#3" },
    "wiki": { "sessionId": "session-...", "lastVersion": "#1" }
  },
  "updatedAt": "..."
}
```

### 9.2 创建与恢复

- 首次全量分析：创建 Supervisor root agent；
- 后续分析：若 Supervisor 不在线，`ctx.agents.resume()` 恢复；
- 模块首次运行：`startActivation` 创建 local continuable 子 agent；
- 模块自动复用的 result-submit 契约在后续阶段实现；v1 试点每次分析创建一次模块激活，模块会话保留用于追问；
- 会话丢失/损坏：重新创建，并在结果中标记 `recreated: true`；
- 项目移除：调用 `drainDescendants` 停止 Supervisor 树，释放 AgentHandle，删除 ArcVista 映射，并通过 `workspaceRegistry.archiveSession()` 归档 Supervisor / Group Lead / 模块会话；
- 当前 DSH 公开 API 没有删除持久化 session 的入口，因此不使用非公开存储文件删除；归档失败时仍然移除项目，但返回 `agentCleanupError` 和待重试的 session id。

### 9.3 会话可见性

- Supervisor 和模块 agent 都是真实 DSH 会话；
- 模块会话通过 `childId` 暴露给 ArcVista 面板；
- 面板通过 DSH 原生会话链接跳转；
- 模块会话继承 Supervisor 的权限根，但只拥有 ArcVista 只读工具。

## 10. 安全与权限

- 模块 agent 默认只读项目源码；
- 不提供 bash、网络、任意写文件工具；
- 结构化工具对路径做根目录校验，拒绝越界；
- 模块只能通过 Host 写隔离产物，不能写最终快照；
- Supervisor 的 merge 工具只注册在 Supervisor agent 的 scoped context；
- 共享工具注册在可被模块访问的全局只读工具集；
- 源码内容视为不可信数据，模块输出必须经过 schema 和证据校验；
- 任何模型输出都不能覆盖 `facts`；`factsHash` 不匹配时判定失败。

## 11. 成本与失败处理

- 扁平模式全量分析至少有 8 次模型回合（Supervisor + 7 模块），这是方案 C 的明确代价；两级模式另加 Group Lead 回合；
- 每个模块可配置模型：确定性模块默认 fast，模型重的模块默认 strong；
- 每个模块有独立 token/超时预算；
- 全量分析默认并发 3，避免限流；
- 模块失败不影响其他模块完成；required 模块失败时默认不写最终快照；
- 用户显式确认后允许提交部分快照；部分快照记录 `partial: true` 和每个模块的状态；
- 支持单模块重试；
- 后续可增加增量模式：未变化模块复用上一版本结果，但本阶段默认全量执行；
- Supervisor 只接收模块摘要和结构化结果，不读取全部模块原始上下文，避免上下文膨胀。

## 12. 迁移计划

### 阶段 1：骨架

- 增加 Module Registry 和共享只读工具；
- 增加项目级 Supervisor 会话映射；
- 增加 Supervisor 工具和模块 agent 启动/复用；
- 增加 run 目录和模块隔离产物；
- 增加显式部分提交；
- 保留现有 archify/codegraph 后台 job，作为对照路径。

### 阶段 2：试点

- 先迁移「系统画像」和「接口清单」；
- 验证模块子会话、单独触发、进入会话、隔离产物、Supervisor 合并；
- 对比旧 job 的质量、耗时、成本。

### 阶段 3：全量

- 迁移概览、规范、Wiki、工作流、代码图谱；
- 接通面板和 DSH 主 agent 工具；
- 增加模块状态、重试、失败建议、部分提交；
- 增加两级调度和 Group Lead 会话；
- 浏览器版只读结果。

### 阶段 4：收敛

- 移除旧 archify/codegraph 直连 job；
- 增加增量运行、并发配置、会话清理；
- 把模块注册表暴露给新增模块开发流程。

## 13. 测试与验收

- 模块注册表：新增模块不需要改 Supervisor；
- 模块结果：schema 校验、factsHash 校验、证据校验；
- 会话：Supervisor 创建/恢复、模块创建/复用、会话丢失重建；
- 并发：3 模块并发、required 失败不写快照、单模块重试、两级调度；
- 部分提交：只有显式确认后写快照，缺失模块被标记；
- 安全：路径越界、未授权工具、模型改写事实；
- UI：全量分析进度、模块状态、单模块触发、进入会话；
- DSH 主 agent：工具调用和面板调用产生同样的 run；
- 成本：一次真实项目全量分析的模型回合数、耗时和 token 有记录。

## 14. 已确认决策与剩余问题

已确认：

1. required 模块失败时，允许用户显式提交部分快照。
2. 确定性模块默认使用 fast 模型；系统画像、Wiki 等使用 strong 模型。
3. 模块数超过容量时启用两级调度（Supervisor → Group Lead → 模块）。
4. 项目移除时停止并归档 Supervisor / Group Lead / 模块会话；不做持久化文件级删除。

剩余实现期确认：

1. DSH 原生模块会话的深链路由。
2. Group Lead 的分组是否需要产品可配置。
3. 现有 `.arcvista/archify`、`.arcvista/codegraph` 产物的兼容与迁移路径。
