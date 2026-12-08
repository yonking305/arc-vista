# 平台数据模型（v1）

```text
projects 1 ─── n snapshots
    │
    ├── n requirements
    └── n project_plugins n ─── 1 plugin_catalog
```

## projects

| 字段 | 说明 |
|---|---|
| `slug` | 项目唯一标识，平台 URL / 同步使用 |
| `name` | 展示名 |
| `kind` | 扫描识别的项目形态（多项目组合 / 后端服务 / 前端应用…） |
| `project_type` | 用户确认的项目类型：`mixed` / `backend` / `frontend`；旧数据为 `NULL` 时前端回退 `kind` |
| `tags` | 用户选择的技术标签 JSON 数组（如 `["React","Vite"]`） |
| `enabled_modules` | 该项目启用的分析模块 id JSON 数组；`NULL` 时视为全部 |
| `owner_name` | 负责人显示名 |
| `status` | `ok` / `warn` / `risk` / `idle` |
| `repo_url` | 可选；平台不存代码 |
| `latest_snapshot_id` | 最新快照指针 |

## snapshots

不可变。每次分析新增一行，`(project_id, version)` 唯一。

| 字段 | 说明 |
|---|---|
| `version` | `#18` |
| `commit_sha` | 快照提交短哈希 |
| `file_path` | 项目内 `.arcvista/...` 路径（仅引用） |
| `health` / `endpoint_count` / `module_count` / `risk_count` / `coverage` | 对比用的摘要指标 |
| `payload` | 扩展 JSON；包含 `units / modules / endpoints / map / risks / wiki` 等，以及分析时的 `config`（项目类型、标签、启用模块） |

## requirements

| 字段 | 说明 |
|---|---|
| `id` | `REQ-2411` |
| `stage` | 分析 / 设计 / 开发 / 评审 / 验收 / 上线 |
| `progress` | 0–100 |
| `owner_name` | 负责人 |
| `started_at` | 工作流开始时间（Comet/git 或人工） |
| `target_at` | 目标完成时间（可空） |
| `estimated_finish_at` | 按进度估算完成时间（目标缺失时） |
| `blocked_reason` | 阻塞原因 |
| `source` | `comet` / `seed` / `manual` |
| `last_activity_at` | 最近活动时间 |

## plugin_catalog / project_plugins

- `plugin_catalog` 是平台可识别的插件清单。
- `project_plugins` 记录某个项目是否启用、版本与配置。
- 插件安装动作本身仍由 DSH / 插件端执行，平台只记录结果。

## sync_tokens

平台签发的同步令牌，只存哈希；用于插件端推送。令牌可撤销。
