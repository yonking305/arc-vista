# ArcVista 完整浏览器版设计

- 状态：已确认设计，待实现计划
- 日期：2026-12-01
- 范围：ArcVista DSH 插件的完整浏览器入口

## 1. 目标

在 DSH 运行期间，用普通浏览器打开与 DSH 面板功能一致的 ArcVista：

- 项目导入/移除、后台分析、快照切换与对比；
- 系统画像、接口、规范、业务 Wiki、工作流；
- 设置：模型、输出上限、超时、主题、语言、隐私；
- 平台同步、插件管理、代码图谱；
- 从项目详情页打开 Web 版时直接落到当前项目和页签。

Web 版是 ArcVista 的另一个前端入口，不是独立后端。Host 能力仍由当前 DSH 进程提供。

## 2. 非目标

- 不支持局域网或远程浏览器访问；
- 不提供独立于 DSH 的扫描/模型/插件管理后端；
- 不复制一套 ArcVista UI；
- 不实现 DSH 侧边栏、主面板 slot 等 DSH shell 集成；
- 不把 Web 版做成 PWA、离线应用或公网服务。

## 3. 安全模型

- Web Server 只绑定 `127.0.0.1`；首选端口持久化在 `web-port.json`，端口冲突时回退到系统分配端口。稳定端口用于保留 Web 版 localStorage。
- 每次插件启动生成 32 字节随机 token（hex）。
- 访问 URL：`http://127.0.0.1:<port>/?token=<token>`。
- HTML 和静态资源无需 token；`/arcvista/api/*` 与 `/arcvista/health` 必须携带 `x-arcvista-token`，缺失或不匹配返回 401。
- token 从 URL 读取后存入 `sessionStorage`，并立即用 `history.replaceState` 从地址栏移除。
- token 只存在内存/sessionStorage，不写日志、不写文件、不通过 CORS 暴露给其它 origin。
- Web Server 校验 token 使用 timing-safe 比较。
- 所有响应带 `x-content-type-options: nosniff`、`referrer-policy: no-referrer`、`x-frame-options: DENY`。
- 旧 Web URL 在 DSH 重启、token 轮换、端口变化后失效；重新点击「浏览器打开」获取新 URL。

## 4. 架构

```text
DSH Host
  ├─ 现有 /arcvista/api handler
  └─ 本地 Web Server (127.0.0.1:随机端口)
        ├─ GET /                          → web/index.html
        ├─ GET /arcvista/web/shell.js     → token/fetch/深链 shim
        ├─ GET /arcvista/web/render.js    → React/slot shim 挂载
        ├─ GET /arcvista/web/client.js    → 现有 client.js
        ├─ GET /arcvista/web/standalone.css
        ├─ GET /arcvista/web/vendor/*     → React 18 UMD + license
        └─ /arcvista/api/* + health       → token 校验后调用现有 handler
```

### 4.1 Web Server（新增 `lib/web.js`）

职责：

- 生成 token；
- 监听 `127.0.0.1:0`；
- 提供静态入口；
- 提供 `urlFor({ projectId, tab, theme })` 生成带 token 和深链参数的 URL；
- 对 API 路径做 token 校验后直接调用现有 handler；
- 暴露 `close()`。

静态资源采用**白名单**，不得按任意路径读取插件目录：

- `/` → `web/index.html`
- `/arcvista/web/shell.js`
- `/arcvista/web/render.js`
- `/arcvista/web/client.js`（内容来自插件根 `client.js`）
- `/arcvista/web/standalone.css`
- `/arcvista/web/vendor/react.production.min.js`
- `/arcvista/web/vendor/react-dom.production.min.js`
- `/arcvista/web/vendor/LICENSE.react`

路径穿越、其它文件、目录请求一律 404。MIME 类型按扩展名固定。

### 4.2 启动与生命周期（`index.js`）

```js
let handler = null;
const web = await startArcVistaWeb({
  root: PLUGIN_ROOT,
  getHandler: () => handler,
});
handler = createArcVistaHandler({ registry, llm, dataDir, picker, dsh, web });
ctx.effect(() => () => web.close(), 'arcvista:web');
```

- Web Server 启动失败时记录 warning，ArcVista 的 DSH 面板继续工作；
- `open-web` 在 Web 不可用时返回 503；
- 插件 dispose 时关闭 Web Server。

## 5. 独立 HTML shell

### 5.1 `web/index.html`

- 加载 React 18 UMD（本地 vendor）；
- 加载 `shell.js`；
- 加载 `/arcvista/web/client.js`；
- 加载 `render.js`；
- 只提供 `#root` 和必要 meta，不内联业务逻辑。

### 5.2 `web/shell.js`

顺序执行：

1. 读取 `token`：URL query 优先，否则 `sessionStorage`；
2. 无 token：显示明确的无效链接页面，不加载 UI；
3. 写入/清除 sessionStorage；
4. `history.replaceState` 移除 URL 中的 token，保留 `project/tab/theme`；
5. 安装 `window.__ModuleLoader__` shim，保存 `dsh-arcvista` factory；
6. 安装 fetch wrapper：只对以 `/arcvista/` 开头的 URL 加 `x-arcvista-token`；
7. 深链 seed（调用现有 client 前）：
   - `project` → `localStorage.arcvista.lastView = {"page":"detail","projectId":"..."}`；
   - `tab` → `localStorage.arcvista.projectTab`；
   - `theme` 合法值 → `localStorage.arcvista.themeMode`；
8. 设置 `window.__ARCVISTA_STANDALONE__ = true`。

fetch wrapper 需要支持 string URL 和 Request 两种输入；不要修改非 `/arcvista/` 请求。

### 5.3 `web/render.js`

- 取 `window.__ARC_DEF__`；
- `factory(require)`，只映射 `react` 到全局 React；
- 提供最小假 ctx：
  - `effect(fn)` 执行但不保留清理；
  - `slots.inject(name, cb)` 直接执行；
  - `slots.register(spec, component)` 捕获 `spec.name === 'main'` 的组件；
- `plugin.apply(ctx)`；
- `ReactDOM.createRoot(#root).render(h(Main))`；
- 任一步失败显示可读错误，不白屏。

### 5.4 `web/standalone.css`

- `html/body/#root` 全屏、无外边距；
- body 背景跟随主题；
- 将 UI 使用的 `--dsw-alias-*` 映射到 ArcVista `--av-*`：
  - `bg-base`、`bg-layer-1/2`、`border-l1`、`brand-primary`、`label-primary/secondary`、`state-error/success/warn`；
- 保留现有 `.av-page` 全高滚动；
- 不覆盖 `PageStyle` 注入的 ArcVista 主题变量。

## 6. 浏览器打开流程

### 6.1 Host 接口

`POST /arcvista/api/open-web`（沿用现有 handler 路由、同源和 JSON 限制）：

请求：

```json
{ "projectId": "codespace", "tab": "modules", "theme": "day" }
```

- `projectId` 可选，最大 200 字符；
- `tab` 只接受已知项目页签字符串；
- `theme` 只接受 `day|night|ink|system`；
- 生成 `web.urlFor(...)`；
- 调用系统 `open`/`xdg-open`/`start` 打开默认浏览器；
- 成功返回 `{ ok: true, url }`；
- Web 不可用：503 `{ error: "web_unavailable" }`；
- 打开失败：500 `{ error: "open_failed", url }`。

旧 `/api/open` 的项目产物/路径打开逻辑被本接口取代；客户端按钮不再打开 `architecture.html`。

### 6.2 Client

- TopBar「浏览器打开」调用 `/arcvista/api/open-web`；
- 项目详情页带当前 `project.id`、`localStorage.arcvista.projectTab`、当前 `theme`；
- 非项目页只带 token URL；
- 失败时如果响应带 `url`，客户端尝试 `window.open(url, '_blank', 'noopener,noreferrer')`；
- `window.__ARCVISTA_STANDALONE__` 为真时隐藏该按钮，避免 Web 版递归打开；
- 不改动现有其它 TopBar 行为。

## 7. 功能一致性

Web 版直接复用 `client.js`，所以以下功能与 DSH 面板一致：

- 项目矩阵、导入/移除、后台分析；
- 快照、版本切换、对比；
- 系统画像与原生 Archify 渲染；
- 接口、规范、Wiki、工作流；
- 设置（模型、输出上限、超时、主题、语言、同步、隐私）；
- 平台同步、插件管理、代码图谱。

行为差异：

- 不包含 DSH shell 的侧边栏/主面板；
- Web 版使用独立 localStorage，首次打开使用深链 seed 或默认设置；
- 关闭 DSH 后 Web URL 不可用；
- 本地目录选择仍通过 Host 的原生/浏览器目录选择接口；
- Web 版隐藏「浏览器打开」。

## 8. 错误处理

| 场景 | 行为 |
| --- | --- |
| Web Server 启动失败 | DSH 面板正常；open-web 503；日志 warning |
| token 缺失/错误 | 页面明确提示重新从 ArcVista 打开；API 401 |
| DSH 重启 | 旧 URL 失效；重新获取 URL |
| 静态文件缺失 | 该请求 404；页面显示加载失败 |
| React/client 加载失败 | `render.js` 显示错误文本，不白屏 |
| 深链 project 不存在 | ArcVista 回退项目列表 |
| 系统浏览器打开失败 | 返回 URL；客户端尝试 window.open；仍失败则按钮显示错误提示 |

## 9. 测试

### 9.1 单元/HTTP

- `tests/web.test.js`：
  - 带 token 的 `/` 返回 HTML；
  - 静态 `client.js`、`shell.js`、`render.js`、`standalone.css` 返回 200；
  - 路径穿越/未知文件 404；
  - `/arcvista/api/*` 无 token 401；带正确 token 转发给 handler；错误 token 401；
  - `/arcvista/health` 同样受 token 保护；
  - token 不出现在日志或静态响应中；
  - `urlFor` 正确编码 project/tab/theme 和 token；
  - Web Server close 后端口不可用。
- `tests/arcvista.test.js`：
  - `/api/open-web` 正常返回 URL 并调用 fake opener；
  - Web 不可用 503；
  - 非法 project/tab/theme 被忽略或拒绝；
  - 跨源请求仍被现有 CORS 策略拒绝。

### 9.2 浏览器 smoke

- 启动带 fake/real handler 的 Web Server，用 Playwright：
  - 带 token 打开，等待 `.av-page` 和项目列表；
  - 切换项目，打开系统画像；
  - 无 token/错误 token 显示错误页，不渲染主 UI；
  - 地址栏 token 已被移除，sessionStorage 保留。
- 不要求完整 E2E 覆盖所有 DSH 交互。

## 10. 文件清单

新增：

- `web/index.html`
- `web/shell.js`
- `web/render.js`
- `web/standalone.css`
- `web/vendor/react.production.min.js`
- `web/vendor/react-dom.production.min.js`
- `web/vendor/LICENSE.react`
- `lib/web.js`
- `tests/web.test.js`

修改：

- `index.js`：启动/关闭 Web Server，传入 handler；
- `lib/http.js`：新增 `/api/open-web`，移除/停止使用旧项目产物 open 行为；
- `client.js`：浏览器按钮改调 open-web；独立模式隐藏按钮；
- `package.json`：`files` 增加 `web/**`；check 脚本增加 `lib/web.js`；
- `README.md`、`plugin/README.md`、`plugin/docs/DETAIL.md`、`CHANGELOG.md`、`docs/verification.md`。

## 11. 验收标准

- DSH 面板功能不变；刷新后按钮能打开完整 ArcVista Web；
- Web 版在普通浏览器完成一次项目导入、分析、系统画像、设置修改；
- 无 token 无法调用任何 ArcVista API；
- 深链从项目详情打开对应项目/页签；
- DSH 关闭后旧 URL 不可用；
- 现有测试全部通过，新增 Web 测试通过；
- 日间/夜间主题在 Web 版下正常。
