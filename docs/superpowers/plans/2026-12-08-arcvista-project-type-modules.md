# ArcVista 项目类型与模块配置 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让项目在导入时确定类型/标签，按类型获得默认分析模块，并允许项目内增删模块；删除模块同时跳过对应分析，并把配置同步到平台。

**Architecture:** 项目记录（`~/.dsh/arcvista/projects.json`）是唯一事实源；`plugin/lib/project-config.js` 提供类型、模块、标签常量与归一化；`scanner`/`analyzer` 接收 `enabledModules` 裁剪分析；快照写入 `payload.config`；平台新增三列接收同步。

**Tech Stack:** Node 22 原生 ESM、`node:test`、Fastify 5 + MySQL、React 19 + Ant Design 6、原生 ES Module 单文件 UI。

**Spec:** `docs/superpowers/specs/2026-12-08-arcvista-project-type-modules-design.md`

## Global Constraints

- 项目类型只有 `mixed` / `backend` / `frontend`。
- 默认模块：混合 7、纯后端 7、纯前端 6（无 `endpoints`）。
- `overview` 永远启用，不可删除。
- 删除模块 = 隐藏页签 + 跳过对应分析；工作流模块关闭时仍保留需求提取（平台 SDD 依赖）。
- 旧项目/旧平台数据必须可回退，不报错。
- 所有新增 UI 文案走 `tr(zh, en)`；新逻辑写在现有单文件内，不做无关重构。
- 验证命令：`pnpm test`、`pnpm check`、`pnpm build:web`。

---

### Task 1: 配置常量与归一化

**Files:**
- Create: `plugin/lib/project-config.js`
- Test: `plugin/tests/project-config.test.js`

**Interfaces:**
- Produces:
  - `PROJECT_TYPES: Array<{id,label,labelEn,description}>`
  - `MODULE_CATALOG: Array<{id,label,labelEn,removable,analysis,backendOnly?}>`
  - `DEFAULT_MODULES: Record<'mixed'|'backend'|'frontend', string[]>`
  - `TAG_CATALOG: string[]`
  - `inferProjectType(detected): 'mixed'|'backend'|'frontend'`
  - `normalizeProjectConfig(input, {detected}?): {projectType,tags,enabledModules,configSource,configUpdatedAt}`
  - `projectTypeLabel(id, lang?): string`
  - `moduleLabel(id, lang?): string`
  - `moduleIds(): string[]`

- [ ] **Step 1: 写失败测试**

```js
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_MODULES, MODULE_CATALOG, inferProjectType, normalizeProjectConfig } from '../lib/project-config.js';

test('default matrix: mixed 7, backend 7, frontend 6 without endpoints', () => {
  assert.deepEqual(DEFAULT_MODULES.mixed, ['overview','portrait','codegraph','endpoints','conventions','wiki','workflow']);
  assert.deepEqual(DEFAULT_MODULES.backend, DEFAULT_MODULES.mixed);
  assert.deepEqual(DEFAULT_MODULES.frontend, ['overview','portrait','codegraph','conventions','wiki','workflow']);
});

test('normalize rejects unknown type, dedupes tags and forces overview', () => {
  const config = normalizeProjectConfig({
    projectType: 'nope',
    tags: ['React', ' React ', 'Vue', '', 'x'.repeat(80)],
    enabledModules: ['wiki', 'unknown', 'wiki'],
  }, { detected: { type: 'frontend', stack: ['React'] } });
  assert.equal(config.projectType, 'frontend');
  assert.deepEqual(config.tags, ['React', 'Vue', 'x'.repeat(40)]);
  assert.ok(config.enabledModules.includes('overview'));
  assert.ok(!config.enabledModules.includes('unknown'));
  assert.equal(new Set(config.enabledModules).size, config.enabledModules.length);
});

test('empty enabledModules falls back to type defaults', () => {
  const config = normalizeProjectConfig({ projectType: 'frontend', enabledModules: [] });
  assert.deepEqual(config.enabledModules, DEFAULT_MODULES.frontend);
});

test('inferProjectType maps detected types and node stacks', () => {
  assert.equal(inferProjectType({ type: 'fullstack' }), 'mixed');
  assert.equal(inferProjectType({ type: 'frontend' }), 'frontend');
  assert.equal(inferProjectType({ type: 'backend' }), 'backend');
  assert.equal(inferProjectType({ type: 'data' }), 'backend');
  assert.equal(inferProjectType({ type: 'node', stack: ['React', 'Node HTTP'] }), 'mixed');
  assert.equal(inferProjectType({ type: 'node', stack: ['Node HTTP'] }), 'backend');
  assert.equal(inferProjectType({ type: 'unknown', stack: ['Vue'] }), 'frontend');
});
```

- [ ] **Step 2: 运行并确认失败**

Run: `cd plugin && node --test tests/project-config.test.js`
Expected: FAIL，`Cannot find module '../lib/project-config.js'`。

- [ ] **Step 3: 实现 `project-config.js`**

按 spec 第 6 节写常量与函数；`normalizeProjectConfig` 规则：

```js
const TYPE_IDS = new Set(PROJECT_TYPES.map((type) => type.id));
const MODULE_ORDER = MODULE_CATALOG.map((module) => module.id);

function cleanTags(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const tags = [];
  for (const item of value) {
    const text = String(item ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40);
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(text);
    if (tags.length >= 20) break;
  }
  return tags;
}

export function normalizeProjectConfig(input = {}, { detected = null } = {}) {
  const requested = TYPE_IDS.has(input.projectType) ? input.projectType : null;
  const projectType = requested || inferProjectType(detected) || 'mixed';
  const tags = cleanTags(input.tags);
  const requestedModules = Array.isArray(input.enabledModules)
    ? input.enabledModules.filter((id) => MODULE_ORDER.includes(id))
    : null;
  const enabledModules = requestedModules?.length
    ? MODULE_ORDER.filter((id) => id === 'overview' || requestedModules.includes(id))
    : [...DEFAULT_MODULES[projectType]];
  return {
    projectType,
    tags,
    enabledModules,
    configSource: ['default', 'model', 'manual'].includes(input.configSource) ? input.configSource : 'manual',
    configUpdatedAt: input.configUpdatedAt || new Date().toISOString(),
  };
}
```

- [ ] **Step 4: 运行测试**

Run: `cd plugin && node --test tests/project-config.test.js`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add plugin/lib/project-config.js plugin/tests/project-config.test.js
git commit -m "feat(plugin): add project type and module config constants"
```

---

### Task 2: 注册表持久化与旧项目迁移

**Files:**
- Modify: `plugin/lib/registry.js`
- Test: `plugin/tests/registry-config.test.js`

**Interfaces:**
- Consumes: `normalizeProjectConfig`, `inferProjectType` from Task 1.
- Produces:
  - `registry.add({ projectPath, name, description, projectType, tags, configSource })`
  - `registry.updateConfig(id, patch): Promise<{project, resetModules, truncatedTags}>`
  - `registry.init()` 自动迁移缺少配置的旧记录。

- [ ] **Step 1: 写失败测试**

```js
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ProjectRegistry } from '../lib/registry.js';
import { DEFAULT_MODULES } from '../lib/project-config.js';

async function project() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-registry-'));
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'acme', dependencies: { react: '19' } }));
  return root;
}

test('add persists projectType, tags and default modules', async () => {
  const root = await project();
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-registry-data-'));
  try {
    const registry = new ProjectRegistry(dataDir);
    const { project: added } = await registry.add({ projectPath: root, name: 'acme', projectType: 'frontend', tags: ['React'] });
    assert.equal(added.projectType, 'frontend');
    assert.deepEqual(added.tags, ['React']);
    assert.deepEqual(added.enabledModules, DEFAULT_MODULES.frontend);
  } finally { await rm(root, { recursive: true, force: true }); await rm(dataDir, { recursive: true, force: true }); }
});

test('updateConfig resets modules when type changes without explicit modules', async () => {
  const registry = new ProjectRegistry(await mkdtemp(path.join(os.tmpdir(), 'arcvista-registry-data-')));
  const root = await project();
  const { project: added } = await registry.add({ projectPath: root, name: 'acme', projectType: 'mixed' });
  const result = await registry.updateConfig(added.id, { projectType: 'backend' });
  assert.equal(result.project.projectType, 'backend');
  assert.deepEqual(result.project.enabledModules, DEFAULT_MODULES.backend);
  assert.equal(result.resetModules, true);
});

test('init migrates legacy project records once', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-registry-data-'));
  const root = await project();
  try {
    await writeFile(path.join(dataDir, 'projects.json'), JSON.stringify({ version: 1, projects: [{
      id: 'legacy', name: 'legacy', path: root, type: 'frontend', stack: ['React'], createdAt: 'x', updatedAt: 'x',
    }] }, null, 2));
    const registry = new ProjectRegistry(dataDir);
    await registry.init();
    const migrated = await registry.get('legacy');
    assert.equal(migrated.projectType, 'frontend');
    assert.deepEqual(migrated.enabledModules, DEFAULT_MODULES.frontend);
    const second = new ProjectRegistry(dataDir);
    await second.init();
    assert.equal((await second.get('legacy')).configSource, 'default');
  } finally { await rm(root, { recursive: true, force: true }); await rm(dataDir, { recursive: true, force: true }); }
});
```

- [ ] **Step 2: 运行并确认失败**

Run: `cd plugin && node --test tests/registry-config.test.js`
Expected: FAIL（字段/方法不存在）。

- [ ] **Step 3: 实现**

- `add` 在构造 project 时调用 `normalizeProjectConfig({ projectType, tags, configSource }, { detected })`，写入四个字段。
- 重复导入：若 `projectType` 传入且与原值不同，`updateConfig` 重置模块；`tags` 传入则更新；否则保留。
- `updateConfig`：合并 patch，调用归一化；`resetModules = projectType changed && !('enabledModules' in patch)`；`truncatedTags = raw tags length !== normalized tags length`。
- `init`：加载后遍历，`if (!project.projectType)` 调用 `normalizeProjectConfig({ tags: project.stack, configSource: 'default' }, { detected: { type: project.type, stack: project.stack } })` 并写回；有变更才 `save()`。

- [ ] **Step 4: 运行测试**

Run: `cd plugin && node --test tests/registry-config.test.js`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add plugin/lib/registry.js plugin/tests/registry-config.test.js
git commit -m "feat(plugin): persist project type and module config"
```

---

### Task 3: 配置 API 与创建/更新项目

**Files:**
- Modify: `plugin/lib/http.js`
- Test: `plugin/tests/arcvista.test.js`（追加用例）

**Interfaces:**
- Consumes: `PROJECT_TYPES`, `MODULE_CATALOG`, `DEFAULT_MODULES`, `TAG_CATALOG`, `normalizeProjectConfig`。
- Produces:
  - `GET /arcvista/api/config`
  - `POST /arcvista/api/projects` 接受 `projectType/tags/configSource`
  - `PATCH /arcvista/api/projects/:id/config`
  - `POST /arcvista/api/projects/:id/codegraph` 在模块关闭时 409。

- [ ] **Step 1: 写失败测试**

在 `arcvista.test.js` 追加：

```js
test('config API exposes types, modules and defaults', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-config-'));
  const registry = new ProjectRegistry(dataDir);
  const handler = createArcVistaHandler({ registry, llm: null, dataDir, picker: null });
  const server = createServer((req, res) => handler(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/arcvista`;
  try {
    const config = await fetch(`${base}/api/config`).then((response) => response.json());
    assert.equal(config.projectTypes.length, 3);
    assert.equal(config.modules.length, 7);
    assert.deepEqual(config.defaults.frontend, ['overview','portrait','codegraph','conventions','wiki','workflow']);
  } finally { await new Promise((resolve) => server.close(resolve)); await rm(dataDir, { recursive: true, force: true }); }
});
```

再用现有 fixture 追加“创建带类型/标签 + PATCH”的断言：

```js
const created = await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: root, name: 'acme', projectType: 'mixed', tags: ['React'] }) });
assert.equal((await created.json()).project.projectType, 'mixed');
const patched = await fetch(`${base}/api/projects/acme/config`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectType: 'frontend' }) });
const patchBody = await patched.json();
assert.deepEqual(patchBody.project.enabledModules, DEFAULT_MODULES.frontend);
assert.equal(patchBody.resetModules, true);
```

- [ ] **Step 2: 运行并确认失败**

Run: `cd plugin && node --test tests/arcvista.test.js`
Expected: 404/字段缺失。

- [ ] **Step 3: 实现**

- 在路由最前面加 `GET /api/config`，返回常量。
- `POST /api/projects` 把 `projectType/tags/configSource` 传给 `registry.add`。
- 在项目段内、GET 之前加 `PATCH /config`：
  - 读 body；至少一个字段，否则 400；
  - 显式 `enabledModules` 中未知 id → 400；
  - 非法 `projectType` → 400；
  - 调 `registry.updateConfig`；
  - `readSnapshots(project.path)[0]` 的 `payload.config.enabledModules` 计算 `needsReanalysis`（旧快照无配置返回空数组）；
  - 返回 `{ project, needsReanalysis, resetModules, truncatedTags }`。
- `codegraph` 路由开头检查 `project.enabledModules`，不含 `codegraph` 返回 409。

- [ ] **Step 4: 运行测试**

Run: `cd plugin && node --test tests/arcvista.test.js`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add plugin/lib/http.js plugin/tests/arcvista.test.js
git commit -m "feat(api): expose project config and module updates"
```

---

### Task 4: 分析按模块裁剪

**Files:**
- Modify: `plugin/lib/scanner.js`、`plugin/lib/analyzer.js`、`plugin/lib/artifacts.js`
- Test: `plugin/tests/analysis-modules.test.js`

**Interfaces:**
- Consumes: `normalizeProjectConfig`。
- Produces:
  - `scanProject(root, { projectId, enabledModules })`
  - `analyzeProject({ ..., enabledModules })`
  - `writeSnapshot({ ..., config })`
  - `snapshot.payload.config`

- [ ] **Step 1: 写失败测试**

```js
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { scanProject } from '../lib/scanner.js';

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-modules-'));
  await writeFile(path.join(root, 'README.md'), '# Acme\n');
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'acme', dependencies: { react: '19', express: '4' } }));
  await writeFile(path.join(root, 'app.js'), 'const express = require("express"); const app = express(); app.get("/api/ping", (req,res)=>res.end("ok"));\n');
  return root;
}

test('disabling endpoints/conventions/codegraph omits their payloads', async () => {
  const root = await fixture();
  const scan = await scanProject(root, { enabledModules: ['overview'] });
  assert.deepEqual(scan.endpoints, []);
  assert.equal(scan.conventions, null);
  assert.equal(scan.codeGraph, null);
});

test('workflow scan stays available for requirements but payload can be skipped', async () => {
  const root = await fixture();
  const scan = await scanProject(root, { enabledModules: ['overview'] });
  assert.ok(Array.isArray(scan.requirements));
  assert.equal(scan.workflow, null);
});
```

- [ ] **Step 2: 运行并确认失败**

Run: `cd plugin && node --test tests/analysis-modules.test.js`
Expected: FAIL（仍是全量）。

- [ ] **Step 3: 实现**

`scanner.scanProject`：

```js
const enabled = new Set(Array.isArray(options.enabledModules) && options.enabledModules.length ? options.enabledModules : moduleIds());
const endpoints = enabled.has('endpoints') ? await collectEndpoints(root, walk, units) : [];
const conventions = enabled.has('conventions') ? makeConventions(units, walk) : null;
const hasTests = conventions?.hasTests ?? walk.files.some((file) => TEST_PATTERN.test(file.rel));
const catalog = await scanWorkflows(root, { projectId: options.projectId ?? null });
const workflow = enabled.has('workflow') ? catalog : null;
const comet = enabled.has('workflow') ? cometFromCatalog(catalog) : emptyComet();
const requirements = await extractRequirements(root, { projectId: options.projectId ?? null, catalog });
const codeGraph = enabled.has('codegraph') ? await loadGraphify(root, units) : null;
```

- `emptyComet()` 返回 `{detected:false, location:null, specs:0, locations:[], changes:[], counts:{total:0,active:0,archived:0}, phases:{}, tasks:{total:0,done:0,open:0,progress:0}}`。
- 关闭 workflow 时不加 `no-workflow` 风险（用 `catalog.detected` 判断，而不是 `comet.detected`）。
- `analyzeProject` 读取 `enabledModules`，只在 `wiki` 启用时 `buildWiki`，只在 `portrait` 启用时 `startArchitectureJob`；`writeSnapshot` 传 `config`。
- `writeSnapshot` 写 `payload.config`，`profile.project.config`。

- [ ] **Step 4: 运行测试**

Run: `cd plugin && pnpm test`
Expected: 全绿。

- [ ] **Step 5: 提交**

```bash
git add plugin/lib/scanner.js plugin/lib/analyzer.js plugin/lib/artifacts.js plugin/tests/analysis-modules.test.js
git commit -m "feat(analysis): skip disabled modules and record config"
```

---

### Task 5: 导入弹框的类型与标签

**Files:**
- Modify: `plugin/client.js`

**Interfaces:**
- Consumes: `GET /api/config`、`POST /api/projects` 新字段。
- Produces: 导入弹框中的类型三选一、标签多选/自定义、模型建议回填。

- [ ] **Step 1: 增加状态**

在 `ArcVistaMain` 增加：

```js
const [appConfig, setAppConfig] = useState(null);
const [draftType, setDraftType] = useState('mixed');
const [draftTags, setDraftTags] = useState([]);
const [draftTagInput, setDraftTagInput] = useState('');
const tagsTouched = useRef(false);
```

`openAddProject` 重置 `draftType('mixed') / draftTags([]) / tagsTouched(false)`。

- [ ] **Step 2: 拉取配置**

```js
useEffect(() => {
  fetch('/arcvista/api/config').then((response) => response.ok ? response.json() : null)
    .then((data) => { if (data) setAppConfig(data); }).catch(() => {});
}, []);
```

- [ ] **Step 3: 模型建议回填**

`applySelection` 的 `describe` 响应里，若 `!tagsTouched.current`：

```js
if (data?.projectType) setDraftType(data.projectType);
if (Array.isArray(data?.tags)) setDraftTags(data.tags);
```

- [ ] **Step 4: 渲染字段**

在“项目描述”之后插入类型卡片与标签选择；类型来自 `appConfig?.projectTypes`，标签来自 `appConfig?.tags` + 自定义输入。提交按钮的 disabled 不变。

- [ ] **Step 5: 提交字段**

`importProject` 的 POST body 增加：

```js
projectType: metadata.projectType || draftType,
tags: metadata.tags || draftTags,
configSource: tagsTouched.current ? 'manual' : 'model',
```

`startScan` 传 `{ name, description, projectType: draftType, tags: draftTags }`。

- [ ] **Step 6: 手工验证 + 提交**

Run: 启动 DSH 面板，导入一个含 README 的项目，确认模型建议出现且可改；提交后 `GET /api/projects` 带类型/标签。

```bash
git add plugin/client.js
git commit -m "feat(ui): set project type and tags on import"
```

---

### Task 6: 项目配置、模块弹层与设置矩阵

**Files:**
- Modify: `plugin/client.js`

**Interfaces:**
- Consumes: `GET /api/config`、`PATCH /api/projects/:id/config`、`needsReanalysis`。
- Produces: 页签按 `enabledModules` 渲染；红框“模块”弹层；项目信息编辑；设置页只读矩阵。

- [ ] **Step 1: 页签按配置渲染**

`ProjectDetailView` 增加本地配置：

```js
const [config, setConfig] = useState({
  projectType: project.projectType || 'mixed',
  tags: project.tags || [],
  enabledModules: project.enabledModules || [],
});
```

页签列表改为按 `MODULE_CATALOG` 顺序过滤 `config.enabledModules`；`overview` 始终存在；移除 `hasBackend` 对接口页签的自动隐藏（保留它给概览统计用）。

- [ ] **Step 2: 模块弹层**

在 `.av-tabs` 内追加右侧按钮与弹层；draft 状态、勾选、恢复默认、应用：

```js
const applyModules = async () => {
  const response = await fetch(`/arcvista/api/projects/${encodeURIComponent(project.id)}/config`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ enabledModules: moduleDraft }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || data.error || '保存失败');
  setConfig((current) => ({ ...current, enabledModules: data.project.enabledModules }));
  if (data.needsReanalysis?.length) setReanalysis(data.needsReanalysis);
};
```

- [ ] **Step 3: 项目信息编辑**

项目头部类型徽标/标签旁加入“编辑”按钮，打开类型 + 标签弹框；保存走：

```js
body: JSON.stringify({ projectType: nextType, tags: nextTags })
```

类型变化时先 `window.confirm(tr('将按新类型重置模块配置，是否继续？', ...))`。

- [ ] **Step 4: 设置矩阵**

`ArcVistaMain` 的 settingsView 增加 `projectConfigPanel`：用 `appConfig` 渲染 3×7 只读表格 + 标签目录；不可编辑；加载失败显示重试。

- [ ] **Step 5: 样式与 i18n**

新增 `av-type-grid / av-type-card / av-tag-picker / av-tag-chip / av-module-pop / av-module-row / av-config-table` 样式；所有文案走 `tr`。

- [ ] **Step 6: 手工验证 + 提交**

验证：删除系统画像后页签消失；应用后出现重新分析提示；设置矩阵与常量一致；类型变更确认后模块重置。

```bash
git add plugin/client.js
git commit -m "feat(ui): manage project modules and show type matrix"
```

---

### Task 7: 平台后端迁移与同步

**Files:**
- Create: `platform/server/db/migrate-project-config.sql`
- Modify: `platform/server/db/schema.sql`、`platform/server/src/app.js`
- Test: `platform/server/test/sync.test.js`

**Interfaces:**
- Consumes: `project.projectType / tags / enabledModules`。
- Produces: `projects.project_type / tags / enabled_modules` 三列；ingest upsert；API 返回。

- [ ] **Step 1: 写失败测试**

```js
test('ingest stores project type, tags and enabled modules', async () => {
  const db = createFakeDb();
  const app = await buildApp({ db, logger: false, auth: false });
  const response = await app.inject({ method: 'POST', url: '/api/sync/ingest', payload: {
    project: { slug: 'acme', name: 'Acme', projectType: 'frontend', tags: ['React'], enabledModules: ['overview','wiki'] },
    snapshot: { version: '#1', payload: {} },
  } });
  assert.equal(response.statusCode, 200);
  // 断言 fake db 的 projects 写入包含三列
});
```

（复用现有 `createFakeDb` 的调用记录方式。）

- [ ] **Step 2: 运行并确认失败**

Run: `cd platform/server && pnpm test`
Expected: FAIL。

- [ ] **Step 3: 实现**

- 新增迁移文件；`schema.sql` 增加三列。
- ingest 的 UPDATE/INSERT 增加三列，值：`project.projectType || null`、`JSON.stringify(project.tags || [])`、`JSON.stringify(project.enabledModules || [])`。
- `GET /api/projects` / 详情继续 `SELECT *`，无需额外查询。

- [ ] **Step 4: 运行测试**

Run: `cd platform/server && pnpm test`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add platform/server/db platform/server/src/app.js platform/server/test/sync.test.js
git commit -m "feat(platform): store project type and module config"
```

---

### Task 8: 平台前端、文档与版本

**Files:**
- Modify: `platform/web/src/AdminApp.jsx`、`platform/web/src/admin.css`
- Modify: `README.md`、`plugin/README.md`、`docs/data-model.md`、`CHANGELOG.md`、`plugin/package.json`

**Interfaces:**
- Consumes: 项目新字段。
- Produces: 平台矩阵类型/标签展示；详情页签过滤；文档与版本。

- [ ] **Step 1: 映射字段**

`mapProject` 增加 `projectType / tags / enabledModules`。

- [ ] **Step 2: 矩阵与详情**

- 项目矩阵“类型”列：`projectType` 标签优先，回退 `kind`；
- “技术栈”列：`tags` 优先，回退 `stack`；
- 详情头部：类型徽标 + 标签 chips；
- 详情 Tab 按 `enabledModules` 过滤（`overview` 始终保留；`codegraph` 忽略）。

- [ ] **Step 3: 文档与版本**

- `plugin/package.json` 版本 `1.0.3`；
- `CHANGELOG.md` 增加条目；
- `README.md` / `plugin/README.md` / `docs/data-model.md` 补充类型、标签、模块与平台列。

- [ ] **Step 4: 验证**

```bash
pnpm test
pnpm check
pnpm build:web
```

手工：平台矩阵显示类型/标签；详情页签与插件一致。

- [ ] **Step 5: 提交**

```bash
git add platform/web README.md plugin/README.md docs/data-model.md CHANGELOG.md plugin/package.json
git commit -m "feat(platform): show project type and module configuration"
```
