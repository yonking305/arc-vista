# SDD 与 Comet 工作流指南

## SDD 是什么

SDD（规格驱动开发）把一次需求拆成可追溯的链路：需求 → 规格 → 实现 → 验收 → 归档。每一步都留下文件产物，因此即使任务跨天、跨会话，也能回答“为什么做、做到哪、谁验收”。

## Comet 是什么

Comet 是可恢复的长程任务工作流：它把阶段、验收项和恢复点写进变更目录，让 Agent 在中断后继续工作。ArcVista 只读渲染这些产物，不会修改 Comet 状态，也不会返回状态文件正文或 `run_checkpoint` 内容。

## Native 全流程

Native 适合单 Agent 长任务，阶段为 Shape → Build → Verify → Archive。核心产物是 `brief.md`、`specs/<capability>/spec.md`、`verification.md` 和由 Runtime 维护的 `comet-state.yaml`。

## Classic / OpenSpec 全流程

Classic 与 OpenSpec 适合需要先评审设计与规格的变更，阶段为 Open → Design → Build → Verify → Archive。它们使用 `proposal.md`、`design.md`、`tasks.md`、`specs/<capability>/spec.md`（或 delta spec）和 `verification.md`。

## 自定义工作流

没有匹配内置签名的目录不会被误报成需求。自定义工作流通过适配器声明根目录、文件签名与阶段映射，可复用同一套目录、详情和指标接口。

## 产物地图

活跃变更位于各工作流的 `changes/` 目录，归档变更位于 `archive/YYYY-MM-DD-*`。正式规格可能位于 `specs/` 或 OpenSpec 的 `openspec/specs/`。Agent 可以写需求、设计和验收文档；`comet-state.yaml` 等状态文件由 Runtime 维护，不要手改。

## 工作流页面怎么读

页面顶部是 KPI（进行中、本月启动、本月结项、验收通过率、阻塞）和阶段条；左侧是变更列表，右侧是近 6 个月节奏、最近结项和工作流分布。点击变更打开详情抽屉，可查看验收项、关联和产物预览。

## 同步到平台

点击“同步到平台”后，ArcVista 只同步 change 的稳定 key、需求 ID、标题、摘要、工作流、状态、阶段、负责人、启动/目标/结项/最近活动时间、进度、验收与任务统计、阻塞原因和 capability 名；不会上传源码、完整 brief/spec 正文、产物路径、warnings、workspace、children 或验收摘要。平台保留上一份成功数据，失败时页面数据不受影响。

## 常见误区

- Native 没有 `tasks.md`，进度主要来自验收项，不是任务清单。
- Archive 表示工作流归档，不等同于 git commit 或发布。
- 不要手改状态文件和验收结果，否则下次恢复会与产物冲突。
- 同名 change 依靠稳定 key 与来源路径区分，移动目录不会改变身份。
