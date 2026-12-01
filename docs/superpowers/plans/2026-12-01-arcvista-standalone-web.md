# ArcVista 完整浏览器版 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 DSH 运行期间，通过 `127.0.0.1` 的 token 保护 Web 入口打开与 DSH 面板功能一致的 ArcVista。

**Architecture:** 插件 Host 额外启动一个随机端口的本地 Web Server，提供独立 HTML shell、本地 React UMD、现有 `client.js` 和带 token 的 API 代理；现有 DSH `/arcvista` handler 继续服务面板。Web 版用最小 `__ModuleLoader__`/slot shim 挂载现有 `ArcVistaMain`，不复制 UI。

**Tech Stack:** Node 22 ESM、`node:http`、React 18 UMD、现有 `client.js`、`node:test`、Playwright（手动 smoke）。

**Spec:** `docs/superpowers/specs/2026-12-01-arcvista-standalone-web-design.md`

## Global Constraints

- Web Server 只绑定 `127.0.0.1`；首选端口持久化，冲突时回退 `0`；token 每次启动随机生成 32 字节 hex。
- `/arcvista/api/*` 与 `/arcvista/health` 必须带 `x-arcvista-token`；HTML 和静态资源不校验 token。
- 无 token/错误 token 返回 401；未知静态路径/路径穿越返回 404。
- Web 版依赖 DSH Host；DSH 关闭后 URL 失效。
- 不复制 UI；直接复用 `client.js`。
- 不把 token 写日志、写文件或通过 CORS 暴露。
- 所有现有测试继续通过；新增 Web 测试必须通过。

---

### Task 1: 本地 Web Server 与 token 校验

**Files:**
- Create: `plugin/lib/web.js`
- Test: `plugin/tests/web.test.js`
- Modify: `plugin/package.json` check script

**Interfaces:**
- Produces: `startArcVistaWeb({ root, getHandler, host = '127.0.0.1', port = 0 }) -> Promise<{ url, token, port, urlFor, close }>`
- `urlFor({ projectId, tab, theme }) -> string` 生成 `http://127.0.0.1:PORT/?token=...&project=...&tab=...&theme=...`
- `getHandler() -> ((req,res)=>void)|null`
- `close() -> Promise<void>`

- [ ] **Step 1: Write the failing test**

Create `plugin/tests/web.test.js`:

```js
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { startArcVistaWeb } from '../lib/web.js';

async function fixtureRoot() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-web-'));
  await mkdir(path.join(root, 'web'), { recursive: true });
  await writeFile(path.join(root, 'web/index.html'), '<!doctype html><div id="root"></div>');
  await writeFile(path.join(root, 'client.js'), 'window.__ModuleLoader__.load({id:"dsh-arcvista",factory(){return {}}});');
  await writeFile(path.join(root, 'web/shell.js'), 'window.__shell = true;');
  await writeFile(path.join(root, 'web/render.js'), 'window.__render = true;');
  await writeFile(path.join(root, 'web/standalone.css'), 'html,body{height:100%}');
  return root;
}

test('web server serves static shell and protects API with a token', async () => {
  const root = await fixtureRoot();
  const handler = (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ path: req.url }));
  };
  const web = await startArcVistaWeb({ root, getHandler: () => handler });
  try {
    const index = await fetch(web.url);
    assert.equal(index.status, 200);
    assert.match(await index.text(), /id="root"/);

    const shell = await fetch(`${web.url}arcvista/web/shell.js`);
    assert.equal(shell.status, 200);

    const unauthorized = await fetch(`${web.url}arcvista/api/projects`);
    assert.equal(unauthorized.status, 401);

    const authorized = await fetch(`${web.url}arcvista/api/projects`, {
      headers: { 'x-arcvista-token': web.token },
    });
    assert.equal(authorized.status, 200);
    assert.match(await authorized.text(), /\/arcvista\/api\/projects/);

    const traversal = await fetch(`${web.url}..%2Fpackage.json`);
    assert.equal(traversal.status, 404);

    const deep = new URL(web.urlFor({ projectId: 'acme', tab: 'modules', theme: 'day' }));
    assert.equal(deep.searchParams.get('token'), web.token);
    assert.equal(deep.searchParams.get('project'), 'acme');
    assert.equal(deep.searchParams.get('tab'), 'modules');
    assert.equal(deep.searchParams.get('theme'), 'day');
  } finally {
    await web.close();
    await rm(root, { recursive: true, force: true });
  }
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd plugin && node --test tests/web.test.js`
Expected: FAIL `Cannot find module '../lib/web.js'`.

- [ ] **Step 3: Implement `lib/web.js`**

Create with `createServer`, `randomBytes`, `timingSafeEqual`, `readFile`, `path`. Static allowlist:

```js
const STATIC = new Map([
  ['/', ['web/index.html', 'text/html; charset=utf-8']],
  ['/arcvista/web/shell.js', ['web/shell.js', 'text/javascript; charset=utf-8']],
  ['/arcvista/web/render.js', ['web/render.js', 'text/javascript; charset=utf-8']],
  ['/arcvista/web/client.js', ['client.js', 'text/javascript; charset=utf-8']],
  ['/arcvista/web/standalone.css', ['web/standalone.css', 'text/css; charset=utf-8']],
  ['/arcvista/web/vendor/react.production.min.js', ['web/vendor/react.production.min.js', 'text/javascript; charset=utf-8']],
  ['/arcvista/web/vendor/react-dom.production.min.js', ['web/vendor/react-dom.production.min.js', 'text/javascript; charset=utf-8']],
  ['/arcvista/web/vendor/LICENSE.react', ['web/vendor/LICENSE.react', 'text/plain; charset=utf-8']],
]);
```

Behavior:

- `authorized(req, token)` compare `x-arcvista-token` timing-safe.
- For `/arcvista/api/*` or `/arcvista/health`: 401 JSON if unauthorized; 503 if no handler; otherwise `handler(req,res)`.
- For `GET`/`HEAD`, look up pathname exactly in STATIC; read file; 404 on miss/read failure.
- Set security headers `x-content-type-options`, `referrer-policy`, `x-frame-options`.
- `listen(0, '127.0.0.1')`; `url = http://127.0.0.1:${port}/`; `urlFor` adds token and optional project/tab/theme.
- `close()` calls `server.close()` and `server.closeAllConnections?.()`.

- [ ] **Step 4: Run test; add check script**

Run: `node --test tests/web.test.js` and `npm run check` after adding `lib/web.js` to the check chain.

- [ ] **Step 5: Commit**

```bash
git add plugin/lib/web.js plugin/tests/web.test.js plugin/package.json
git commit -m "feat: add token-protected local web server"
```

---

### Task 2: Standalone HTML shell, React vendor, theme CSS

**Files:**
- Create: `plugin/web/index.html`
- Create: `plugin/web/shell.js`
- Create: `plugin/web/render.js`
- Create: `plugin/web/standalone.css`
- Create: `plugin/web/vendor/react.production.min.js`
- Create: `plugin/web/vendor/react-dom.production.min.js`
- Create: `plugin/web/vendor/LICENSE.react`
- Test: extend `plugin/tests/web.test.js`

**Interfaces:**
- `shell.js` sets `window.__ModuleLoader__`, `window.__ARCVISTA_STANDALONE__`, `window.__ARC_AUTH__`, seeds deep-link localStorage.
- `render.js` awaits `window.__ARC_AUTH__`, reads `window.__ARC_DEF__`, mounts `main` slot.

- [ ] **Step 1: Write failing static asset tests**

Create the expected files then add assertions that `/arcvista/web/render.js`, `/arcvista/web/standalone.css`, and vendor React return 200 and non-empty.

- [ ] **Step 2: Add React 18.3.1 UMD vendor**

Extract `react.production.min.js`, `react-dom.production.min.js`, `LICENSE` from npm packages:

```bash
cd /tmp && npm pack react@18.3.1 react-dom@18.3.1
tar -xOf react-18.3.1.tgz package/umd/react.production.min.js > plugin/web/vendor/react.production.min.js
tar -xOf react-dom-18.3.1.tgz package/umd/react-dom.production.min.js > plugin/web/vendor/react-dom.production.min.js
tar -xOf react-18.3.1.tgz package/LICENSE > plugin/web/vendor/LICENSE.react
```

- [ ] **Step 3: Implement `web/index.html`**

Load, in order:

```html
<script src="/arcvista/web/vendor/react.production.min.js"></script>
<script src="/arcvista/web/vendor/react-dom.production.min.js"></script>
<script src="/arcvista/web/shell.js"></script>
<script src="/arcvista/web/client.js"></script>
<script src="/arcvista/web/render.js"></script>
```

Include `#root`, viewport meta, standalone.css.

- [ ] **Step 4: Implement `web/shell.js`**

- Read `token` from URL query or `sessionStorage.arcvista.webToken`.
- If absent: set `window.__ARC_AUTH__ = Promise.resolve(false)`, render error text.
- Save token; strip token from URL with `history.replaceState`.
- Install fetch wrapper adding `x-arcvista-token` to `/arcvista/` URLs.
- Seed `arcvista.lastView` (project or overview), `arcvista.projectTab` (whitelist), `arcvista.themeMode` (whitelist).
- Set `window.__ARCVISTA_STANDALONE__ = true`.
- Define `window.__ModuleLoader__ = { load(def) { window.__ARC_DEF__ = def; } }`.
- Set `window.__ARC_AUTH__ = fetch('/arcvista/health', { headers: { 'x-arcvista-token': token } }).then(r => r.ok).catch(() => false)`.

- [ ] **Step 5: Implement `web/render.js`**

Await auth; if false show "链接无效/已过期"; otherwise:

```js
const React = window.React;
const ReactDOM = window.ReactDOM;
const def = window.__ARC_DEF__;
const plugin = def.factory((name) => name === 'react' ? React : undefined);
let Main = null;
const ctx = {
  effect(fn) { try { fn(); } catch {} },
  slots: {
    inject(name, cb) { cb(); },
    register(spec, component) { if (spec.name === 'main') Main = component; },
  },
};
plugin.apply(ctx);
ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(Main));
```

- [ ] **Step 6: Implement `web/standalone.css`**

Full-height root; body background; map `--dsw-alias-*` to `--av-*` on `.av-page`; hide standalone browser button via `[data-standalone]` if needed.

- [ ] **Step 7: Run tests and commit**

Run: `node --test tests/web.test.js`; expected PASS.
Commit: `git commit -m "feat: add standalone ArcVista web shell"`.

---

### Task 3: Host integration and `/api/open-web`

**Files:**
- Modify: `plugin/index.js`
- Modify: `plugin/lib/http.js`
- Test: `plugin/tests/arcvista.test.js` or `plugin/tests/web.test.js`

**Interfaces:**
- `createArcVistaHandler({ ..., getWeb: () => web })`
- `POST /arcvista/api/open-web` body `{ projectId?, tab?, theme? }`
- Success `{ ok: true, url }`; unavailable 503; open failure 500 with `url`.

- [ ] **Step 1: Write failing tests**

In `tests/arcvista.test.js`, create a fake web object:

```js
const web = { urlFor: ({ projectId, tab, theme }) => `http://127.0.0.1:9999/?token=t&project=${projectId || ''}&tab=${tab || ''}&theme=${theme || ''}` };
```

Then POST `/api/open-web` with a fake opener and assert 200 + called URL; test `getWeb: () => null` gives 503; invalid tab/theme dropped.

- [ ] **Step 2: Implement `index.js` web lifecycle**

```js
import { startArcVistaWeb } from './lib/web.js';

let web = null;
let handler = null;
const webReady = startArcVistaWeb({ root: pluginRoot, getHandler: () => handler })
  .then((instance) => { web = instance; ctx.logger?.info?.('ArcVista web at %s', instance.url); })
  .catch((error) => ctx.logger?.warn?.('ArcVista web failed: %s', error?.message || error));

handler = createArcVistaHandler({ registry, llm, dataDir, picker, dsh, getWeb: () => web });

ctx.effect(() => () => webReady.then((instance) => instance?.close?.()).catch(() => {}), 'arcvista:web');
```

- [ ] **Step 3: Implement `open-web` route**

Place before the 404 fallback:

```js
if (req.method === 'POST' && segments[0] === 'api' && segments[1] === 'open-web') {
  const web = getWeb?.();
  if (!web) { send(res, 503, { error: 'web_unavailable' }); return; }
  const body = await readBody(req);
  const projectId = typeof body.projectId === 'string' ? body.projectId.slice(0, 200) : undefined;
  const tab = ['overview','modules','endpoints','conventions','wiki','workflow'].includes(body.tab) ? body.tab : undefined;
  const theme = ['day','night','ink','system'].includes(body.theme) ? body.theme : undefined;
  const url = web.urlFor({ projectId, tab, theme });
  const opened = await openExternal(url);
  if (!opened) { send(res, 500, { error: 'open_failed', url }); return; }
  send(res, 200, { ok: true, url });
  return;
}
```

- [ ] **Step 4: Remove old `/api/open` project-artifact behavior**

Delete the old route and its tests; the browser button no longer opens `architecture.html`.

- [ ] **Step 5: Run tests and commit**

Run: `npm test`; commit: `feat: expose the standalone web entry from the host`.

---

### Task 4: Client button and standalone hiding

**Files:**
- Modify: `plugin/client.js`
- Test: manual Playwright smoke + existing tests

- [ ] **Step 1: Replace `openInBrowser`**

```js
const openInBrowser = async () => {
  try {
    const response = await fetch('/arcvista/api/open-web', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        ...(selected ? { projectId: selected.id } : {}),
        tab: window.localStorage.getItem('arcvista.projectTab') || undefined,
        theme: themeMode,
      }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok && data?.url) window.open(data.url, '_blank', 'noopener,noreferrer');
  } catch {
    // The button is a convenience; errors are visible via host logs.
  }
};
```

- [ ] **Step 2: Hide button in standalone**

In `TopBar`, render the browser button only when `!window.__ARCVISTA_STANDALONE__`.

- [ ] **Step 3: Verify DSH panel and standalone**

Run `npm run check`, `npm test`; use Playwright against the Web entry with real handler and a token.

- [ ] **Step 4: Commit**

`fix: open the ArcVista web app from the browser button`.

---

### Task 5: Docs and final verification

**Files:**
- Modify: `plugin/package.json` (`files` include `web/**`, check `lib/web.js`)
- Modify: `README.md`, `plugin/README.md`, `plugin/docs/DETAIL.md`, `CHANGELOG.md`, `docs/verification.md`

- [ ] **Step 1: Package files**

Add `web/**` to `files`; add `node --check lib/web.js` to check.

- [ ] **Step 2: Document**

Document token URL, local-only, DSH dependency, button behavior, and the fact that the Web app is not available after DSH stops.

- [ ] **Step 3: Full verification**

Run:

```bash
cd plugin && npm run check && npm test
```

Manual:

1. Restart DSH.
2. Click 浏览器打开 from a project; browser opens ArcVista Web at token URL.
3. Verify project list/detail/architecture/settings.
4. Close DSH; old URL fails.
5. Open without token; API 401 / error page.

- [ ] **Step 4: Commit**

`docs: document the ArcVista web entry`.

## Self-Review

- Spec coverage: Web server/token/static/shell/open-web/client/docs all have tasks.
- No placeholders: every task includes concrete code or command.
- Type consistency: `startArcVistaWeb` returns `{url,token,urlFor,close}`; `urlFor` used by open-web; `getWeb` returns that object.
- Deferred: full React UMD version choice is pinned to 18.3.1.
