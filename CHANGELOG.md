# Changelog

## Unreleased

### Comet 依赖与 Dashboard

- 修复安装 Comet 后打开 Dashboard 报 `subprocess-local: command "comet" was not found on PATH`，以及启动日志里的“Comet 缺少官方 dsh-hooks-claude-code 依赖”：平台的 Comet tar 包只带了插件代码，而 ArcVista 以 `link:` 方式安装解压目录，pnpm 不会安装被链接包的依赖，导致 `@rpamis/comet`（自带 CLI）与 `@deepseek-ai/dsh-hooks-*` 都不可解析，Comet 只能回退到 PATH。
- 把 Comet 的生产依赖 vendoring 到 `platform/subplugins/comet/node_modules`，重新构建后 `comet-0.5.7.tgz` 自包含依赖（7 MB → 29.8 MB），解压安装即可用自带 CLI，不再需要全局 `comet` 或联网装依赖。
- `build-subplugins` 增加依赖校验：`dsh-bundle` 声明的依赖不在源码 `node_modules` 里时直接报错，并给出 `npm install --omit=dev --ignore-scripts` 提示；补充对应测试，插件测试 190/190。
- `platform/subplugins/README.md` 补充打包前安装依赖的说明。

### 子插件卸载恢复

- 修复卸载 Comet 等 DSH bundle 时状态卡住的问题：卸载前先确认 DSH 是否仍跟踪该 bundle；DSH 已移除依赖时只清理本地副本与记录，不再报错。
- DSH 返回失败但依赖已经消失时（例如 pnpm 已删除、reload 失败），继续完成本地清理并标记 `recovered`；确实无法卸载时把 DSH 的错误码/诊断带出来（如 bundle 仍在运行、需重启 DSH），不再只有一句“DSH 插件卸载失败”。
- 新增 4 个卸载回归测试（DSH 已不再跟踪、仍在跟踪被拒绝、诊断透出、失败后依赖已消失），插件测试 189/189。

### 业务流程默认适应宽度与产物条

- 打开业务或重新生成后，画布默认按「适应宽度」渲染（如 1440px 视口下 6 列布局为 78%），不再默认 100% 而需要横向滚动；「复位视图」也回到适应宽度。
- 手动画布缩放后不会被自动覆盖，只有切换业务或布局宽度变化时才重新适配。
- 画布底部新增产物条：显示 Archify 产物相对路径（`.arcvista/process/archify/<业务id>/flow.html`，超长省略、悬停看全路径），右侧「用浏览器打开」按钮与工具栏按钮同一动作。

### 修复：进入 Archify 生成的业务流程页白屏

- 根因：流程图工具栏的「打开 Archify HTML」按钮引用了 `openArtifact`，但上一轮插入该处理函数时锚点（`onWheel`）已被删除，替换静默未生效，函数从未定义；渲染到该按钮时抛出 `ReferenceError: openArtifact is not defined`，整页白屏。宿主日志已记录同一错误（19:02–19:03）。
- 修复：在 `ProcessPanel` 中补齐 `openArtifact`（调用 `POST /process/businesses/:id/open`，失败写入 `saveError`）。
- 回归测试：新增「带 Archify 产物与警告的流程图页可渲染」用例——渲染会求值 `onClick` 标识符，缺函数即失败；插件测试 185 个通过。
- 验证：用插件自带 Web 版（同一份 client.js）在真实浏览器里打开带 `flow.artifact` 的业务流程页，工具栏正常出现「打开 Archify HTML」、生成方式开关与退回提示，控制台与页面均无异常。

### 业务流程新增 Archify 生成方式

- 流程图生成支持两种方式：**Archify（默认）** 与模型直出。工具栏「生成方式」切换，选择记在 localStorage；重新分析和业务卡片不受影响。
- Archify 方式：模型按 Archify `workflow` schema 写 candidate（lanes 固定为 6 个阶段，`tag` 用来携带节点类型），再由官方 CLI `finalize` 完成 validate → deliver → check → browser-check，产物写到 `.arcvista/process/archify/<业务id>/flow.html`，candidate 同时留档。
- 校验失败会自动带着诊断让模型修正，最多重试 2 轮；仍失败则报错并给出诊断，不静默降级。
- 校验通过的 candidate 会映射回可编辑流程图 DSL：lane → 阶段、tag → 节点类型（缺失时按出入度推断）、`variant=security/dashed` → 失败/异步边；用户编辑与需求挂载逻辑不变。
- 未安装 Archify 子插件时自动退回模型直出，并在流程图页顶部提示「已退回模型直出」。
- 流程图页新增「打开 Archify HTML」按钮（调用系统默认浏览器打开产物），并显示生成方式与警告。
- 新增 `lib/process/archify-flow.js` 与 5 个测试（candidate 归一化、DSL 映射、形状推断、Archify 生成落盘、Archify 缺失回退）；插件测试 184 个通过。

### 业务流程模块

- 新增「业务流程」页签：按业务域（领域模块级）组织系统视图，支持识别候选业务域、手动添加业务、模型生成结构化流程图，并在生成后编辑与补充需求。
- 识别与生成都是后台 job：进页面点「识别可流程化业务」先拿到候选清单（名称、说明、关键领域目录、证据、置信度），采纳后再逐个生成流程图；两者都有阶段进度、中断检测与失败原因。
- 手动添加业务弹框：业务名称（必填）+ 关键领域目录（可选，一行一个，用来让模型只在这些目录里找依据）+ 业务说明（可选）；添加后可立即生成。
- 流程图是结构化 DSL：6 个固定阶段（触发 / 校验 / 领域处理 / 数据变更 / 通知 / 响应）、5 种节点（开始 / 步骤 / 判断 / 结束 / 子流程）、3 种连线（普通 / 失败 / 异步）；坐标由分层自动布局算出，不入库。
- 编辑全部走结构化面板：改标题、类型、阶段、说明、所属目录；增删节点与连线；给节点追加需求条目（规则 / 期望 / 待确认）。保存会即时写回项目内 `.arcvista/process/`。
- 重新生成只按节点标题重新挂载你添加的需求（不按节点 id，避免挂到名字不同的步骤上），挂不上的进入「未挂载需求」，可手动指派到节点或删除，不会静默丢失。
- 业务与流程图存项目内 `.arcvista/process/index.json` + `businesses/<id>.json`，用户编辑优先：重新分析不会覆盖；快照 `payload.process` 记录摘要与图，同步时重新读取一次，改完流程直接同步即可上平台。
- 平台端项目详情新增只读「业务流程」页签：左侧业务列表、右侧按 6 阶段分列的 SVG 流程图、节点详情与需求条目；服务端 ingest 原样透传 `payload.process`，并补了对应测试。
- 新增 `lib/process/{flow,store,facts,prompts,jobs}.js`；插件测试 179 个通过（新增业务流程相关 31 个：流程 DSL、存储、API、客户端渲染、默认模块迁移），平台 15 个测试与前端构建通过。

### 业务流程卡片 UI

- 候选卡片改为等高布局：候选标签 + 业务名 + 置信度进度条（含百分比）、两行说明、关键领域目录 chip、证据列表（路径在上、说明在下，超长省略并带 title），操作按钮固定在卡片底部，忽略按钮降级为无边框。
- 业务卡片改为等高布局：名称 + 状态标签（生成中带脉冲点）、两行说明、节点/连线/需求/未挂载指标（大字号数字）、底部虚线分隔的更新时间与「打开 →」；生成中不再显示「0 节点 0 连线」，改为生成提示。
- 卡片网格放宽到 300px 起、间距 14px，卡片内边距与字号上调，悬停有描边与轻微投影；候选卡保留左侧 3px 强调边。

### 业务流程流程图可读性

- 流程图改为**按真实像素尺寸渲染 + 画布滚动**：不再用 viewBox 把 6 列压进容器宽度，窄窗口下节点标题也不会被缩成小字；拖拽平移改为拖动画布滚动。
- 节点字号提升（标题 14px、类型/阶段 10.5px、证据与需求标记 10px），节点高度 88px，阶段列头与连线标签同步放大；右侧节点面板字号与输入框一并放大。
- 画布工具栏新增「− / + / 适应宽度 / 复位视图」，并显示当前缩放百分比；切换业务时自动复位视图与缩放。
- 画布高度从 420px 提升到 560px（宽屏最高 760px），右侧详情面板宽度 320→348px。
- 右侧节点面板改成**画布上的浮动弹框**：只有选中节点时出现，画布独占整宽；面板固定在画布右上角、宽度 384px、最大高度贴合画布，标题栏与底部操作栏固定、中间内容区独立滚动。
- 弹框支持右上角 × 或 Esc 关闭；「删除节点」移到面板底部（危险色描边），底部右侧显示「改完失焦自动保存」。
- 画布提示文案从右下角移到左下角，避免被弹框盖住。

### 弹框按钮间距

- 修复「编辑项目信息」与「下钻提示词」两个弹框底部按钮组没有间距、取消与保存贴在一起的问题：按钮组统一 8px 间距；其余弹框底部按钮组（8–10px）保持不变。

### 项目类型、标签与模块配置

- 导入项目时支持选择项目类型（混合型 / 纯后端 / 纯前端）与技术标签；DSH 模型根据 README 建议类型和标签，用户可修改，模型不可用时回退清单检测。
- 三类项目拥有默认分析模块矩阵：混合型与纯后端 7 个，纯前端 6 个（不含接口清单）；概览固定启用。
- 项目详情页签右侧新增“模块”管理弹层，可批量增删模块；删除模块会隐藏页签并跳过对应分析（系统画像、代码图谱、接口、规范、Wiki、工作流）。
- 插件设置页新增只读“项目类型与模块”矩阵，数据来自 `GET /arcvista/api/config`。
- 设置页矩阵重做对齐：固定列宽，模块表头与状态点同列居中；统一行高与列宽比例，说明文字和标签目录对齐左缘，标签之间留出间距；启用点/未启用横线统一尺寸，并补上状态的无障碍标签。
- 项目记录新增 `projectType / tags / enabledModules / configSource / configUpdatedAt`，旧项目首次读取时自动迁移；快照写入 `payload.config`。
- 平台新增 `projects.project_type / tags / enabled_modules` 三列与迁移脚本，ingest 写入并在项目矩阵、详情页签展示。
- 新增 `project-config` / 注册表 / 分析裁剪 / 平台同步测试；插件 146 个、平台 13 个测试通过。

### 系统画像改为 scoped Agent + Archify CLI

- 「深度分析」的提示词入口改为紧凑图标按钮：滑杆图标 + 「提示词」，28px 描边、hover 变锈色，title/aria 仍为“查看 / 调整下钻提示词”。

- 系统画像与下钻不再由插件生成一次性 candidate，也不再强制分层布局：scoped DSH Agent 自己编写 candidate，并通过唯一的 `archify` 工具调用官方 CLI（`validate` → `deliver` / `finalize`）。
- 工具把 candidate 落盘到 `.arcvista/archify/vNNN/`，返回紧凑诊断；Agent 按诊断自行迭代修复，插件不覆盖 `pos/size`。
- 删除一次性模型流程（`lib/archify-model.js`）与 `portrait.js` 的 `buildCandidate` / `applyLayeredLayout` / `generateArchitectureArtifact`。
- candidate 归一化补强：过滤 schema 之外的组件/连接字段，校验 icon/brand/pos/size，清理非法边界与连接路由，并删除 `meta.viewBox`。
- 新增 scoped Agent 测试：真实 Archify CLI 校验、诊断迭代、命令白名单、无 Agent 回退、validate-only 回退、下钻 detail 落盘；插件测试 129/129。
- 当前 DSH Host 不会调度插件注册的 scoped Agent 工具（schema 可见但不会调用）。系统画像改为插件直接驱动 `llm.stream` 工具循环：模型发起 `archify` 工具调用，插件执行官方 CLI 并回填诊断，从而真正走通模型作者链路；模型未完成工具循环时仍回退到确定性扫描候选（`source: scan-fallback`）。
- 系统画像工具栏新增生成方式标签（模型作者 + Archify 校验 / 扫描图），点击打开详情弹框：扫描范围、模型与尝试次数、阶段耗时与诊断、产物路径，数据来自 `.arcvista/archify/status.json`。
- 修复 Windows 原生目录选择器中文路径乱码与「分析找不到路径」：PowerShell 选择结果改为 UTF-8/base64 经 stdout 传回，脚本用 `-EncodedCommand`（UTF-16LE）传入，避开控制台 OEM 代码页；服务端再校验所选目录存在，乱码路径不会再被写入项目。
- - 修复进入子架构后节点右上角的下钻徽标消失：下钻状态改为按当前 `nodePath` 读取并过滤，下钻中/已下钻的节点在子图里继续显示 spinner/对勾。
- 修复子架构下钻徽标仍未显示：状态列表的 key 带祖先前缀（如 `core--orders`），而 SVG 徽标按当前视图节点 id 查找；现在按当前路径过滤后改用节点 id 建索引，子图节点也能显示下钻中/已下钻徽标。
- 子架构中的节点若同一模块已在主架构下钻完成，现在直接显示「进入已有子架构」链接并复用结果，不再提供重复分析；节点徽标也会标记主架构已下钻。
- 节点右上角的绿色「已下钻」徽标现在可以直接点击进入子架构；橙色「下钻中」/失败徽标点击则选中节点查看进度。
- 系统画像的模型请求不再强制 `reasoningEffort=off`：只有模型选择里显式指定时才传递，否则沿用 DSH/provider 默认值。
- 子架构页面顶部会显示当前子架构的生成方式（来源/模型/阶段），并提供「重新生成」入口；主架构与子架构共用的重新生成弹框会显示当前模块（子架构显示模块名和路径），子架构重新生成只提交该节点的 drilldown，完成后回到上层显示下钻进度。
Windows 原生目录选择器改用现代 `IFileOpenDialog`（Explorer 风格，与 VS Code 一致），带 Quick Access、面包屑和「选择此文件夹」按钮；COM 不可用时回退到现代 `OpenFileDialog` 并推导父目录，替换旧的 WinForms `FolderBrowserDialog` 树形弹框。
- 移除「ReAct 自检」按钮与 `/api/react/test`：它探测的是 scoped Agent 工具调用，而系统画像已改为插件直接驱动的 `llm.stream` 工具循环；保留会给出与真实链路无关的误导结果。

## 1.0.0

v1 重写分支。

- 名字确定为 **ArcVista 观界**。
- 代码库拆分为 **插件端** 与 **平台端**。
- 插件端保留独立 npm 发布能力（`dsh-arcvista`）。
- 平台端分为 React 前端与 Node.js + MySQL 后端。
- 新增 `design/prototype`，作为 v1 的交互与视觉基线：
  - 无左侧工作台，进入即所有项目总看板；
  - 添加项目、系统设置收进右上角；
  - 项目详情支持快照版本切换与版本对比；
  - 项目能力固定为：系统画像、接口清单、规范、业务 Wiki、工作流；
  - 插件安装与配置迁移到全局「插件管理」。
- 插件端打通垂直切片：本地项目注册 → 只读扫描 → 可选 DSH 模型增强 → `.arcvista/` 快照 → 可选 Git 提交；
- 插件端 HTTP API：项目/分析/快照/目录/能力/平台同步；
- 平台端新增 `POST /api/sync/ingest`，接收项目、快照与需求元数据；
- 平台前端接入真实快照/需求数据（后端不可用时回退演示数据）；
- 插件 5 个 node:test、平台同步 1 个注入 DB 测试、React 生产构建均通过；
- 旧版实现保留在 `main` 分支，本分支不保证向后兼容。

### 继续执行

- 平台前端「添加项目」直连本地插件：路径输入 → 导入 → 分析 → 同步 → 刷新并打开项目；
- 验证插件 CORS 与平台实时 ingest；
- 新增 `docs/verification.md`、MySQL 实时截图、添加项目截图。

### 平台详情数据

- 新增 `GET /api/projects/:slug/snapshots/:version`，返回快照 payload；
- React 系统画像 / 接口清单 / 规范 / 工作流读取真实快照数据；
- 插件扫描新增推断架构图：客户端 / 网关 / 服务 / 数据层与单元下钻；
- 业务 Wiki 仍待插件端生成。

### 架构图与下钻

- 插件 scanner 生成 `map` 层：客户端、网关、服务、公共库、数据组件；
- React 平台渲染分层架构 SVG，点击服务/客户端可下钻过滤模块与接口；
- 网关路由与服务归属标为结构推断，等待代码图谱插件补真实依赖。
- 系统画像节点显示下钻状态图标：已完成（绿色箭头）、分析中（锈色进度环）、失败/中断（红色感叹号），悬停可查看状态；

### 代码图谱

- 代码图谱内置 **Graphify**（AST 抽取、导入/调用与社区聚类），构建结果写入 `.arcvista/codegraph/`；
- 构建任务后台执行，逐阶段展示进度与耗时，并由模型生成图谱解读；
- 移除 GitNexus 与 CodeGraph 引擎、设置项、运行时、生态圈卡片，以及接口影响面入口与 API。

### 接口清单

- 按 Controller 分组：模块名取自类注释，接口名取自方法注释，缺注释时按方法名/路径翻译成中文；
- 顶部统计接口数、模块数、公开接口数与方法分布；支持关键词搜索（名称/路径/模块/服务）、方法筛选、只看公开、全部展开 / 收起；
- 每行支持一键复制路径，悬停显示源码文件与行号；
- 旧快照在打开时按需解析控制器补齐分组与中文名，无需重新分析；快照缺失源码时回退到路径分组。


### 业务 Wiki

- 插件端新增确定性 Wiki 生成器：概览、接口地图、领域、风险、工作流、前端单元、服务说明；
- 产物写入 `.arcvista/wiki/`，随快照 payload 同步；
- 平台业务 Wiki Tab 渲染真实条目与引用。

### 版本 diff

- `/api/projects/:slug/diff` 返回端点、模块、风险级新增/删除/变更；
- React 版本对比展示三组结构差异与字段变化；
- 指标 delta 保留。

### 插件控制台

- 新增 `GET /api/plugins`、`GET /api/projects/:slug/plugins`；
- 新增项目插件安装 / 启用 / 停用 / 升级 API；
- 平台设置页读取真实插件目录与项目状态，支持安装与升级；
- 项目详情插件面板读取真实状态并跳转管理。

### DSH 运行时桥

- ArcVista 插件新增 `/api/dsh/bundles` 等端点，桥接真实 `pluginManager`；
- 平台设置页新增 DSH 运行时区：列表、检查更新、启用/停用、升级、受控安装；
- 安装使用 allowlist，避免平台任意执行 profile 变更。

### 代码图谱

- 可选接入 GitNexus：读取 `.gitnexus/` 的 CALLS / IMPORTS 跨单元边；
- 架构图显示真实调用链与公共库层，过滤跨语言误报；
- 新增 `POST /api/projects/:id/codegraph` 按需索引端点；
- 修复扫描器后端/公共库单元 ID 冲突。

### 一键代码图谱

- 项目详情新增「构建 / 刷新代码图谱」；
- 自动执行索引 → 分析 → 同步 → 刷新；
- 刷新后自动选中新快照。

### 架构节点影响面

- 点击客户端 / 网关 / 服务 / 公共库节点显示单元详情；
- 展示直接上下游、2 跳影响范围、模块与接口计数；
- 依赖单元可继续点击下钻；无代码图谱时回退结构上下游。

### 接口级影响面

- 插件新增 `/api/projects/:id/impact`，匹配 GitNexus Route；
- 返回处理单元、调用方与下游调用；
- 平台接口清单增加「影响」弹窗。

### 方法级调用链

- 接口影响面新增处理文件内 CALLS 方法链；
- 展示调用方、被调用方、所属单元与调用次数；
- 接口影响弹窗补充方法调用统计。

### 版本对比影响

- 新增批量影响接口 `/api/projects/:id/impact/batch`；
- 版本对比汇总变更接口、受影响服务与代码图谱影响单元。

### 业务 Wiki 模型增强

- 开启模型分析时，概览 / 接口 / 领域 / 风险 / 工作流条目由 DSH 模型改写；
- Wiki 快照记录 `source=model+scan` 与模型元信息；
- 模型不可用或输出不合法时回退确定性 Wiki。

### DSH 侧栏入口

- 新增 Client half 注册 `sidebar.footer.action`；
- 注册 `sidebar.panellist` + `main`，点击打开 DSH 中央独立主面板；
- 主面板支持项目列表、导入/分析、快照切换与六类详情视图；
- 不使用抽屉、不跳转外部管理端。

### 管理端登录

- 新增单管理员登录 `/api/auth/login` 与 HttpOnly 会话；
- 管理 API 默认要求登录；
- 登录页与退出登录；
- 默认 `admin` / `arcvista`，由环境变量覆盖。

### React + Ant Design 管理端

- 平台前端改为 React + Ant Design；
- 登录、侧边导航、组织交付总览、项目接入、SDD、插件管理、设置；
- 移除旧的深色展示型前端入口。

### SDD 交付字段

- requirements 新增开始/目标/预计完成/阻塞/来源/最近活动字段；
- 插件从 Comet specs 提取需求并同步；
- 平台计算已开发天数、剩余天数与交付状态；
- 管理端 SDD 页展示正常/有风险/阻塞/延期/完成。

### 三端边界

- DSH 插件面板只做本地项目导入、分析、快照与同步；
- 平台后端负责接收元数据并写 MySQL；
- 平台前端只做管理员跨系统查看，不直接读取用户本地目录。

### DSH 插件完整操作面板

- 项目移除、模型/Git 选项、平台 API 配置；
- 版本对比、代码图谱构建、接口影响面、平台同步状态；
- 本地快照 diff API。

### DSH 插件原型视觉

- DSH 主面板按原型改为暖夜色、黄铜分隔线、衬线标题和仪器感等宽标签；
- 项目矩阵、KPI、详情 tabs、架构图、版本对比、接口影响面统一到原型视觉系统；
- 保留原生 DSH 主面板，不使用抽屉或外部页面。

### 插件文件夹选择与设置

- DSH 插件面板通过 `/arcvista/api/directory` 打开目录浏览器；
- 支持原生目录选择器（native）与 Web 浏览式选择器（browse）；
- 新增插件设置页：平台 API、DSH 模型、Git 提交；
- 分析选项持久化到 localStorage。

### DSH 面板样式作用域

- 样式改为随主面板一起渲染，兼容 DSH 的 Shadow DOM；
- 修复样式写在 document.head 时插件面板不生效、看起来像默认 HTML 的问题。

### 插件总览对齐原型

- 总览改为原型式项目矩阵：类型、覆盖率条、风险、接口、快照；
- 增加「需要关注 / 最近活动」侧栏；
- KPI 改为已接入 / 快照 / 接口 / 架构风险；
- 主标题与引导文案对齐原型。

### 根目录清单识别

- 导入前识别 package.json / pom.xml / build.gradle / go.mod / Cargo.toml / pyproject.toml / requirements.txt / composer.json / pubspec.yaml / csproj；
- 从清单解析项目名、版本、类型与技术栈；
- 文件夹选择器实时显示当前目录的识别结果；
- 已有项目在列表加载时补齐缺失的技术栈信息。

### 系统原生文件夹选择

- 新增 `/arcvista/api/directory/native`，由本地 Host 调用 macOS / Windows / Linux 原生目录对话框；
- 添加项目时优先使用原生对话框，绝对路径直接交给扫描器；
- 原生对话框不可用时保留 HTML file 输入和 DSH 目录浏览器作为回退。

### 后台分析与即时详情

- 导入项目后立即进入详情页，不等待分析完成；
- 分析在本地 Host 后台运行，退出页面不会中断；
- 详情页轮询 analysisStatus / analysisProgress，显示阶段和进度条；
- 项目列表显示「分析中 / 分析失败」状态。

### 插件设置

- 远程同步开关与服务器地址；未开启或地址无效时，详情页隐藏同步按钮；
- DSH 模型目录与按分析选择模型，分析快照记录 provider/model；
- 分析范围、产物目录保留；
- 三套主题（夜航 / 日间 / 墨蓝）与跟随系统；
- 中文 / English 界面切换。

### 平台健康心跳

- 远程同步配置有效后，每 10 秒探测平台 `/api/health`；
- 设置页显示在线 / 离线 / 延迟与手动检测；
- 顶栏同步状态显示平台在线、平台离线或检测中。

### 导入项目元信息

- 移除「最近使用」列表；
- 选择目录后立即读取根目录清单与 README，自动填入项目名称和描述；
- 名称与描述在导入弹窗中可编辑，并随项目写入 registry；
- 项目详情展示描述。

### 插件面板与随包子插件

- 新增 DSH ArcVista「插件」页，展示 Comet / Superpowers / OpenSpec / Archify / CodeGraph 状态；
- dsh-arcvista 通过 dependencies + bundledDependencies 随包安装子插件；
- bundle patch 插入 Comet、Superpowers、OpenSpec 行；
- Archify skill 随包注册到 skills 服务；
- 外部 dsh-codegraph 0.1.3 与 DSH 0.2.2-rc.5 不兼容，改为 vendored 开源代码（MIT，保留 LICENSE/NOTICE），通过子路径 row 注册；
- 插件卡片显示实际目录并提供复制。

### 系统画像 · Archify

- 系统画像使用随包 Archify 生成总体架构 HTML；
- 架构节点来自源码扫描的 client / gateway / service / library / data 图；
- 详情页内嵌 Archify 图，点击节点下钻查看模块类型、技术与接口；
- 生成结果按快照版本写入项目 `.arcvista/archify/vNNN/`，并记录生成状态。

### 架构图原生渲染

- 系统画像不再使用 Archify HTML iframe；
- 后端返回 Archify architecture JSON，前端用 React + SVG 原生渲染；
- 架构节点点击直接下钻，无跨 iframe 事件问题；
- 保留 Archify HTML 端点供“浏览器打开”使用。

### Archify 产物原生渲染

- 每次分析都用 Archify 生成系统架构图，写入 `.arcvista/archify/vNNN/`，与快照版本一一绑定；
- 产物记录 `status.json`：`pending` / `ready` / `failed`，并同步到快照 `payload.architecture`；
- 后端提取 authored SVG 与语义：组件、关系、标注与要点卡片；
- 前端以自定义模板原生渲染，不使用 iframe；配色、字体与工具条对齐 ArcVista 暖纸 / 黄铜视觉；
- 支持缩放、拖拽平移、节点悬停高亮、点击查看上下游、类型过滤、节点查找与有向路径追踪；
- 切换快照版本时只读取该版本的产物；未生成 / 生成失败显示状态与单独重试入口，不再读取未绑定版本的 `.archify/` 目录；
- 重新分析会重跑扫描、需求、规范、Wiki 与系统架构图，不复用上一版本产物；
- 系统画像先只保留系统架构图：移除旧的分层架构画布、节点下钻、模块结构表与 DDD 判定入口；这些数据仍保留在快照 payload 中。

### 模型驱动的系统架构与下钻

- 分析快照先完成；系统架构图改为独立后台长任务，不阻塞概览、接口、规范与 Wiki；
- 架构任务读取随包 Archify skill、schema 与官方示例，并注入扫描结构、关键配置/清单、模块文件路径（手动模式可选源码片段），由当前 DSH 模型输出 candidate；
- 有源码证据时使用 `archify finalize` 做校验与渲染，无证据时使用 `deliver`；模型调用或渲染失败直接写 `failed` 并展示原因，不回退扫描图；
- `status.json` 记录 `queued / running / ready / failed / interrupted`、阶段、进度、起止时间、耗时、模型、尝试次数、阶段耗时与错误，并同步到快照 `payload.architecture`；
- 前端轮询展示阶段、进度、实时耗时、模型与阶段 chips；完成后显示总耗时、模型、来源和产物路径；
- 节点下钻自动启动同逻辑子任务：生成聚焦子架构 + 职责/入口/依赖/数据/风险/源码证据详情，独立状态与耗时，弹窗展示；
- 手动“生成 / 重新生成”弹窗支持选择模型、上下文范围（扫描事实 / 加源码片段）和自定义提示词；自动分析使用默认方案；
- 宿主重启后遗留的 running 任务会被识别为 interrupted，可重试；
- 修复 Host LLM 桥接缺少 `stream` 导致模型任务误报“没有可用模型”；LLM/默认模型服务改为调用时延迟解析，默认模型缺失时回退到首个可用模型，健康检查暴露 `llm.available`；
- 插件测试扩展到 23 个（生成、失败回退、下钻、宿主中断、HTTP 绑定、Host LLM 桥接）。

### 架构丰富度与模型预算修复

- 扫描器补充小程序（project.config.json / app.json+pages）与 Python（requirements.txt / pyproject.toml）模块识别，codespace 现在能识别 6 个前端/小程序、8 个后端（含 new-bie）；
- 模型上下文只包含事实包与随包 Archify skill/schema，把关系里的 `svc-*` / `ui-*` 映射为真实模块名；不读取、不引用任何项目已有架构图或 candidate；
- 架构 prompt 约束 12–18 个组件、18–28 条主干关系、基础设施合并为平台节点、禁止自行输出 fromSide/toSide/route/via；渲染失败时先去除 routing 并按客户端/网关/服务/平台自动重排，再进入模型修复；
- 模型输出预算和超时可在设置「模型输出上限 / 模型调用超时」动态调整（8k–384k、1–60 分钟），对摘要、Wiki、架构、下钻等所有分析模型调用立即生效；模型调用失败（含 max-tokens、输出不合法、渲染校验失败）直接写 `failed`，错误里保留模型/阶段原因，不再降级到参考图或扫描图；
- 模型候选缺少布局时自动补分层布局，仅修复渲染输入，不替换模型内容；
- 源码证据行号会按文件实际行数裁齐或丢弃，避免模型给出 EOF 之外的行导致 Archify 校验失败；
- 修复布局失败时保留原始 Archify 渲染错误，再附加模型修复错误，便于定位
- 模型失败时不再显示扫描图或项目参考图；失败状态直接展示模型/渲染错误与重试入口。
- 插件测试扩展到 29 个（失败直报、布局注入、无参考图上下文、扫描识别、全局模型参数、源码行号裁齐、仓库 provider 校验）。
- 仓库 provider 只接受 Archify schema 允许的 github/gitee/gitlab 且 revision 必须是 40 位 SHA；不支持的 remote 会丢弃 sources/repository 元数据，避免 `/meta/repository/provider` 校验失败。

### 完整浏览器版 ArcVista

- Host 启动仅绑定 `127.0.0.1` 的 Web Server，提供完整 ArcVista；端口持久化，token 每次启动随机生成；
- Web 版复用现有 `client.js`：React 18 UMD + 最小 `__ModuleLoader__`/slot shim，不复制 UI；
- `/arcvista/api/*` 与 health 必须带 `x-arcvista-token`；token 存在 sessionStorage，并从地址栏移除；
- 从项目详情点击「浏览器打开」会深链到当前项目、页签和主题；Web 版内隐藏该按钮避免递归；
- Host 关闭后 Web URL 失效；Web 版依赖 DSH 的扫描/模型/插件管理能力；
- 修复初始项目列表加载完成前把 lastView 标记为已恢复、导致深链无法落到项目详情的问题。


### 系统画像跟随主题

- 架构画布、SVG 节点、文字、连线和网格点改为使用 `--av-af-*` 主题变量；day / night / ink 三套皮肤下 canvas 与原生 SVG 一起切换，不再出现深色页面里固定暖纸画布；
- 日间主题的 Archify `c-region` / `c-lane` 分组底色改用主题浅色描边混合，修复浅色画布上出现整块黑色分组背景。
