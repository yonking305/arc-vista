# @arcvista/platform-server · 平台后端

Node.js + Fastify + MySQL 的 ArcVista 平台 API 骨架。

## 能力

- `GET /api/health` 健康检查；
- `GET /api/projects` 项目列表（含最新快照摘要、项目类型、标签与启用模块）；
- `GET /api/projects/:slug` 项目详情 + 在途需求；
- `GET /api/projects/:slug/workflow` 项目工作流 change + 项目级月度指标；
- `GET /api/workflow/changes?status=active|archived|all&project=<slug>&limit=100` 工作流 change 列表；
- `GET /api/workflow/metrics?months=6` 平台级 SDD 月度指标（按 `Asia/Shanghai` 聚合）；
- `GET /api/projects/:slug/snapshots` 快照列表；
- `GET /api/projects/:slug/diff?from=#17&to=#18` 版本对比；
- `POST /api/sync/ingest` 接收插件端项目 + 快照 + 需求 + 可选工作流 change 元数据（可配 `SYNC_TOKEN` 校验 `x-arcvista-token`）；
- `POST /api/projects/:slug/snapshots` 接收单个快照。

## 启动

```bash
cd platform/server
cp .env.example .env
# 修改 ADMIN_USER / ADMIN_PASSWORD / AUTH_SECRET
pnpm install
mysql -u root -p < db/schema.sql
mysql -u root -p arcvista < db/seed.sql
pnpm dev          # http://127.0.0.1:8787
```

## 数据模型

见 `db/schema.sql`：`projects` / `snapshots` / `requirements` / `workflow_changes` / `plugin_catalog` / `project_plugins` / `sync_tokens`。

已有数据库升级需求字段：

```bash
mysql -u root -p < db/migrate-requirements-sdd.sql
```

已有数据库新增工作流 change 存储：

```bash
mysql -u root -p < db/migrate-workflow-changes.sql
```

已有数据库新增项目类型、标签与启用模块（只需执行一次）：

```bash
mysql -u root -p < db/migrate-project-config.sql
```

## 测试

```bash
pnpm test        # 使用注入的假 DB 验证 sync ingest、workflow changes、月度指标与项目 workflow API，不需要启动 MySQL
```

平台只存储元数据与快照摘要；源码、文件内容与提交正文不进入平台。
