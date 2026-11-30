# v1.0.0 执行计划

> 目标：完成可运行的垂直切片——本地目录导入 → 插件扫描 / 可选 DSH 模型增强 → `.arcvista` 快照与 Git 提交 → 平台 API / MySQL 接收 → React 看板显示真实版本与需求。

## 已完成

### 阶段 0 · 结构与版本

- [x] 创建 `v1.0.0` 分支，旧实现保留在 `main`；
- [x] 版本统一为 `1.0.0`：根工作区、插件、平台前端、平台后端；
- [x] 拆分为 `plugin/` + `platform/web` + `platform/server` + `design/prototype`；
- [x] 插件保留 npm 发布配置与本地 DSH 安装能力。

### 阶段 1 · 插件端本地能力

- [x] 项目注册表 `~/.dsh/arcvista/projects.json`；
- [x] 本地目录添加 / 去重 / 更新 / 删除；
- [x] 只读扫描：单元、模块、接口、规范线索、DDD 线索、风险、健康度；
- [x] 可选 DSH 模型增强：摘要、类型、置信度、DDD 描述、补充观察项；
- [x] `.arcvista/profile.json`、`snapshots/vNNN.json`、`manifest.json`；
- [x] 可选 Git 提交（默认关闭）；
- [x] HTTP API + CORS 白名单 + 目录选择器接入；
- [x] 5 个 `node:test` 测试通过（扫描 / 快照 / 模型桥 / API / 同步隐私）。

### 阶段 2 · 平台接收

- [x] MySQL schema：projects / snapshots / requirements / plugin_catalog / project_plugins / sync_tokens；
- [x] seed 数据；
- [x] 项目列表、项目详情、快照列表、版本 diff API；
- [x] `POST /api/sync/ingest`：插件元数据 upsert，支持 `SYNC_TOKEN`；
- [x] 使用注入 DB 的同步测试通过。

### 阶段 3 · 平台前端

- [x] React 项目总看板（无侧栏）；
- [x] 项目详情 + 快照版本切换；
- [x] 版本对比；
- [x] 设置 / 插件管理；
- [x] 后端可用时读取真实快照与需求，不可用回退演示数据；
- [x] 生产构建通过；
- [x] 系统画像：分层架构图 + 单元下钻 + 模块表 / DDD / 风险；
- [x] 接口清单 / 规范 / 工作流读取真实快照 payload；
- [x] 业务 Wiki：插件生成 `.arcvista/wiki/`，平台按条目渲染；
- [x] 业务 Wiki 模型增强：核心条目可读性改写，失败回退确定性内容。
- [x] 添加项目直连本地插件：平台表单 → 插件导入/分析/同步 → 平台刷新；
- [x] 平台插件控制台：按项目安装 / 启用 / 停用 / 升级；
- [x] DSH 运行时桥：列表 / 检查更新 / 启用停用 / 升级 / 受控安装；
- [x] 代码图谱：GitNexus 索引、跨单元 CALLS/IMPORTS、按需索引；
- [x] 项目详情一键构建 / 刷新代码图谱并自动刷新快照；
- [x] 架构节点下钻：下游、上游、2 跳影响面；
- [x] 接口级影响面：Route / FETCHES / HANDLES_ROUTE / CALLS；
- [x] 方法级调用链（处理文件内 CALLS）；
- [x] 版本对比「本次版本影响」：变更接口 / 服务 / 影响单元。
- [x] 每次分析用 Archify 生成系统架构图并绑定快照版本：自定义模板、无 iframe、状态与单独重试；旧的 `.archify` 不入系统画像。
- [ ] 插件离线包与 npm 发布流水线。

## 待办

1. ~~MySQL 联调~~：已完成（临时 3308 实例；projectId 7 / snapshotId 19；React 显示真实快照与需求）。
2. ~~添加项目桥~~：已完成（路径输入 + DSH 模型开关 + Git 开关 + 一键分析/同步）。
3. ~~能力插件深化~~：已完成系统画像 / 接口 / 规范 / Wiki / 工作流数据接入。
4. ~~版本 diff~~：已完成指标 + 端点 / 模块 / 风险级新增、删除、变更。
5. ~~插件平台侧安装/升级~~：逻辑状态与 DSH runtime 桥均已完成；离线包待做。
6. **发布**：npm pack / GitHub release / 内网离线安装包。

## 验证记录

- `pnpm test`：插件 6/6，平台 4/4；
- `pnpm build:web`：通过；
- 本机 DSH 安装：`/arcvista/health` 正常；
- CloudMall 副本分析：7 后端 + 3 公共库 + 3 前端 + 1 小程序，58 接口，14 模块，多项目组合，DSH 模型调用 2 秒返回；
- 可选 Git 提交：临时仓库生成 `chore(arcvista): snapshot #3`；
- 同步隐私测试：请求体不含本地路径、README 原文或 Git 状态（非仓库时）。
