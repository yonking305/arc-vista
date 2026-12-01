# dsh-arcvista · 插件端

ArcVista 观界在 DSH 内的 Host 插件，独立发布为 npm 包 `dsh-arcvista`。

## 当前能力（1.0.0）

- 注册本地项目目录；
- 只读扫描：单元 / 模块 / 接口 / 规范线索 / DDD 线索 / 风险；
- 可选调用 DSH 当前默认模型补充摘要与观察项；
- 写入项目 `.arcvista/` 快照（profile / snapshot / manifest）；
- 生成业务 Wiki：`.arcvista/wiki/*.md` + `index.json`；开启模型分析时对核心条目做中文改写，失败回退确定性内容；
- 从 `docs/comet/specs` 提取 SDD 需求：负责人、开始时间、验收进度、阶段与阻塞原因；
- 可选 Git 提交（仅 `commit: true`）；
- 快照完成后在后台用「Archify skill + DSH 模型」生成系统架构图（`.arcvista/archify/vNNN/`），记录阶段/耗时/状态并在系统画像中原生渲染；节点下钻同样生成子架构与详情；
- 向平台推送项目、快照与需求元数据（不含源码）。

## 随包子插件

安装 dsh-arcvista 时，bundle 会把以下子插件一起带入 DSH profile：

- Comet（含 Superpowers、OpenSpec 技能）
- Archify（随包 skill）
- CodeGraph（开源 dsh-codegraph 0.1.3，vendored；代码图谱与接口影响面）

依赖在 `bundledDependencies` 中，离线安装包会携带对应 node_modules；`cordis.patch.yml` 同时插入子插件行。插件面板每张卡片底部显示子插件实际目录并可一键复制。

## DSH UI 入口

插件包含 Client half，在 DSH 左侧全局面板列表注册 `sidebar.panellist`，并注册 `main` 中央窗口；同时 Host 启动一个 token 保护的 `127.0.0.1` Web 入口，可在普通浏览器打开完整 ArcVista。点击打开 **DSH 内的独立 ArcVista 主面板**：项目列表、系统原生文件夹选择、根目录清单识别（package.json / pom.xml / go.mod 等，自动填入可编辑名称与描述）、导入后立即进入详情、后台分析进度、移除项目、设置（远程同步 / 10 秒健康心跳 / 模型 / 三主题+跟随系统 / 中英文）、快照切换、版本对比、代码图谱、接口影响面，以及概览 / 系统架构（Archify + DSH 模型后台生成，可缩放、查看上下游与类型过滤，节点下钻生成子架构与详情） / 接口 / 规范 / Wiki / 工作流视图；同步按钮把元数据推送到平台。

## 安装

```bash
dsh plugin --profile web add /absolute/path/to/arc-vista/plugin
```

装好后 DSH Host 会挂载 `/arcvista`。

> 更新插件源码后，刷新页面只会重载 Client half；`/arcvista` API 所在的 Host half 需要重启 DSH（或禁用 / 启用一次 bundle）才会加载新代码。

## HTTP API

```text
GET  /arcvista/health
GET  /arcvista/api/projects
POST /arcvista/api/projects              { path, name? }
POST /arcvista/api/projects/:id/analyze  { useModel?, commit? }
GET  /arcvista/api/projects/:id
GET  /arcvista/api/projects/:id/snapshots
GET  /arcvista/api/projects/:id/snapshots/:version
GET  /arcvista/api/projects/:id/archify?version=%234          # 读取状态/产物
POST /arcvista/api/projects/:id/archify?version=%234          # 后台生成/重试（可带模型、上下文、提示词）
GET  /arcvista/api/projects/:id/archify/drilldown?version=%234&node=...
POST /arcvista/api/projects/:id/archify/drilldown?version=%234&node=...
POST /arcvista/api/projects/:id/sync     { platformUrl?, token?, version? }
POST /arcvista/api/projects/:id/codegraph  # GitNexus 按需索引
GET  /arcvista/api/dsh/bundles
GET  /arcvista/api/dsh/bundles/:name/versions
POST /arcvista/api/dsh/bundles/:name/enabled  { enabled }
POST /arcvista/api/dsh/bundles/:name/update   { version }
POST /arcvista/api/dsh/bundles/install        { spec }  # 需 allowlist
GET  /arcvista/api/directory?path=...
GET  /arcvista/api/capabilities
```

分析默认使用 DSH 当前默认模型；模型不可用时自动退回确定性扫描。`commit` 默认关闭。

## 代码图谱（Graphify / CodeGraph / GitNexus）

Graphify 与 GitNexus 的运行时都随插件内置，CodeGraph 复用已安装的 codegraph CLI。设置页可选择引擎，默认 Graphify。项目详情点「构建代码图谱」即可索引，也可手动执行 GitNexus：

```bash
node plugin/subplugins/gitnexus/runtime/node_modules/gitnexus/dist/cli/index.js analyze . --index-only --skip-git --name my-project
```

ArcVista 分析时会读取 `.gitnexus/`，把跨单元 CALLS / IMPORTS 写入架构图；没有索引时保持结构推断。Graphify 在项目内抽取 AST，图数据写入 `.arcvista/codegraph/graphify.json`；CodeGraph 写入 `.codegraph/`；GitNexus 写入 `.gitnexus/`。内置运行时支持 macOS x64 / arm64；如需使用系统已安装的 GitNexus，可设置 `GITNEXUS_BIN`。

内置 GitNexus 使用 PolyForm Noncommercial 1.0.0 许可，许可证与来源说明见 `subplugins/gitnexus/LICENSE` 和 `NOTICE`；商业使用需自行确认其许可条款。

## DSH 运行时桥

插件通过 `ctx.get("pluginManager")` 暴露真实 bundle 操作。安装新包默认拒绝，需配置：

```bash
ARCVISTA_DSH_ALLOWLIST=dsh-arcvista,other-bundle
# 或仅限开发环境：
ARCVISTA_DSH_ALLOW_INSTALL=1
```

## 快照位置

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

## 发布到 npm

```bash
cd plugin
npm test
npm publish
```

`prepack` 会检查入口与库文件语法。包内只包含 `index.js`、`lib/`、`locale/`、`docs/`、`icon.svg`、DSH patch 与 LICENSE。

## 开发

```bash
npm test
npm run check
```

测试覆盖扫描器、快照、注册表、模型桥与 HTTP API。
