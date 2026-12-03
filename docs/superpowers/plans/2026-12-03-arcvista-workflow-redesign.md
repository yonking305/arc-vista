# ArcVista 工作流重做 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 ArcVista 的工作流页面从旧的 `docs/comet/specs` 扫描改为 Comet Native/Classic/OpenSpec/自定义产物实时渲染，并打通到平台端的 SDD 月度交付指标。

**Architecture:** 新增 `lib/workflow/` 适配器层统一 change 模型；工作流页通过 Host 实时 API 读取，不依赖快照或 Comet Dashboard；快照保存摘要供离线与平台同步；平台新增 `workflow_changes` 表与月度聚合 API/看板。

**Tech Stack:** Node.js ESM、DSH Host 插件、原生 `node:test`、React 19 + Ant Design 6、Fastify、MySQL、Vite。

**Spec:** `docs/superpowers/specs/2026-12-03-arcvista-workflow-redesign-design.md`

## Global Constraints

- 工作流页面只读，不创建/推进/归档 Comet change。
- 不调用 Comet CLI，不启动 Comet Dashboard。
- 不写入 `comet-state.yaml`、`verification.md`、`capability-association.yaml`。
- 不把源码或完整规格正文同步到平台。
- 所有文件读取限制在项目根内；拒绝 `..` 与符号链接逃逸。
- 旧 OpenSpec/Classic 项目继续可用；旧平台 payload 继续兼容。
- 月度统计按 `Asia/Shanghai` 聚合。
- 提交信息用中文或英文均可，格式 `feat(workflow): ...`。

---

### Task 1: Workflow 核心模型、Native 适配器与指标

**Files:**
- Create: `plugin/lib/workflow/ids.js`
- Create: `plugin/lib/workflow/state.js`
- Create: `plugin/lib/workflow/adapters/native.js`
- Create: `plugin/lib/workflow/metrics.js`
- Create: `plugin/lib/workflow/index.js`
- Test: `plugin/tests/workflow-core.test.js`

**Interfaces:**
- Produces: `scanWorkflows(root, { now, projectId } = {})`
- Produces: `readWorkflowChange(root, changeId, { now, projectId } = {})`
- Produces: `buildWorkflowMetrics(changes, now)`
- Produces: `parseNativeState(text)`
- Produces: `stableChangeKey({ workflow, name, createdAt })`
- Produces: `requirementIdFor(projectId, key)`

- [ ] **Step 1: Write failing tests for Native active and archived changes**

```js
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { scanWorkflows } from '../lib/workflow/index.js';

async function nativeFixture({ archived = false } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-wf-'));
  const base = archived ? path.join(root, 'docs/comet/archive/2026-12-02-order') : path.join(root, 'docs/comet/changes/order');
  await mkdir(path.join(base, 'specs/order'), { recursive: true });
  await writeFile(path.join(base, 'brief.md'), '# Outcome\n\nShip checkout.\n\n# Acceptance examples\n\n- Checkout works.\n');
  await writeFile(path.join(base, 'specs/order/spec.md'), '# Order\n\n## Requirements\n\n### Requirement: Checkout\n\nCheckout SHALL work.\n');
  await writeFile(path.join(base, 'comet-state.yaml'), `schema: comet.native.v4\nname: order\nphase: ${archived ? 'archive' : 'verify'}\nstatus: ${archived ? 'done' : 'active'}\nstate_version: 3\ncreated_at: 2026-12-01T02:00:00.000Z\nacceptance:\n  - id: A1\n    source: brief.md\n    text: Checkout works.\n    result: passed\n    reason:\n      text: verified\nverification_result: pass\nverification_report: verification.md\narchived: ${archived}\n`);
  await writeFile(path.join(base, 'verification.md'), '---\ngenerated_from_state_version: 3\n---\n\n# Verification\n\n## Acceptance\n\n| ID | Result |\n| --- | --- |\n| A1 | passed |\n');
  return { root, base };
}

test('native active change exposes acceptance progress and artifacts', async () => {
  const { root } = await nativeFixture();
  const catalog = await scanWorkflows(root, { projectId: 'acme', now: new Date('2026-12-03T04:00:00.000Z') });
  assert.equal(catalog.detected, true);
  assert.equal(catalog.changes.length, 1);
  const change = catalog.changes[0];
  assert.equal(change.workflow, 'native');
  assert.equal(change.name, 'order');
  assert.equal(change.status, 'active');
  assert.equal(change.progress, 100);
  assert.equal(change.acceptance.passed, 1);
  assert.equal(change.acceptance.total, 1);
  assert.ok(change.artifacts.some((item) => item.key === 'brief' && item.exists));
  assert.ok(change.artifacts.some((item) => item.key === 'verification' && item.exists));
});

test('native archived change uses archive date and 100% progress', async () => {
  const { root } = await nativeFixture({ archived: true });
  const catalog = await scanWorkflows(root, { projectId: 'acme', now: new Date('2026-12-03T04:00:00.000Z') });
  const change = catalog.changes[0];
  assert.equal(change.status, 'archived');
  assert.equal(change.progress, 100);
  assert.equal(change.archivedAt.slice(0, 10), '2026-12-02');
  assert.equal(change.completedAt.slice(0, 10), '2026-12-02');
});

test('metrics compute month deltas and cycle days', () => {
  const changes = [
    { key: 'a', status: 'archived', createdAt: '2026-11-20T00:00:00.000Z', completedAt: '2026-12-02T00:00:00.000Z', acceptance: { total: 2, passed: 2 } },
    { key: 'b', status: 'active', createdAt: '2026-12-01T00:00:00.000Z', completedAt: null, acceptance: { total: 4, passed: 1 } },
  ];
  const metrics = buildWorkflowMetrics(changes, new Date('2026-12-03T04:00:00.000Z'));
  assert.equal(metrics.active, 1);
  assert.equal(metrics.startedThisMonth, 1);
  assert.equal(metrics.completedThisMonth, 1);
  assert.equal(metrics.netThisMonth, 0);
  assert.equal(metrics.avgCycleDays, 12);
  assert.equal(metrics.months.length, 6);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test plugin/tests/workflow-core.test.js`
Expected: FAIL with `Cannot find module '../lib/workflow/index.js'`.

- [ ] **Step 3: Implement IDs, state parser, native adapter, metrics and index**

Create `ids.js`:

```js
import { createHash } from 'node:crypto';

export function stableChangeKey({ workflow, name, createdAt }) {
  const seed = `${workflow}:${name}:${createdAt || 'no-created-at'}`;
  return `wf_${createHash('sha256').update(seed).digest('hex').slice(0, 24)}`;
}

export function requirementIdFor(projectId, key) {
  return `WF-${createHash('sha256').update(`${projectId}:${key}`).digest('hex').slice(0, 29)}`;
}
```

`state.js` must parse `phase`, `status`, `created_at`, `archived`, `verification_result`, `workspace`, the `acceptance:` list (`id/source/text/result`), and block/reason text. Parse only generated YAML; on error return `{ values: {}, acceptance: [], warnings: [message] }`.

`native.js` must:

- resolve artifact root from `.comet/config.yaml` via `native:\n  artifact_root: <value>`, default `docs`;
- list active and archive directories;
- title from `brief.md` `# Outcome` first paragraph, fallback spec Requirement, fallback name;
- artifacts for `brief.md`, `specs/<cap>/spec.md`, `verification.md`, `comet-state.yaml`;
- progress logic from spec;
- `estimatedFinishAt` from `createdAt` + progress when no target;
- return the model fields from spec §4.2.

`metrics.js` groups by `Asia/Shanghai` month keys using `Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit' })`.

`index.js` runs supported adapters, dedupes by `${workflow}:${name}`, sorts active first then `updatedAt` desc, computes metrics, and returns catalog fields from spec §5.1. For Task 1 only native is wired; other adapters are added in Task 2.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test plugin/tests/workflow-core.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add plugin/lib/workflow plugin/tests/workflow-core.test.js
git commit -m "feat(workflow): add native workflow model and metrics"
```

---

### Task 2: Classic/OpenSpec/通用适配器与旧接口兼容

**Files:**
- Create: `plugin/lib/workflow/adapters/classic.js`
- Create: `plugin/lib/workflow/adapters/openspec.js`
- Create: `plugin/lib/workflow/adapters/generic.js`
- Modify: `plugin/lib/workflow/index.js`
- Modify: `plugin/lib/comet.js`
- Modify: `plugin/lib/requirements.js`
- Modify: `plugin/lib/scanner.js`
- Modify: `plugin/lib/artifacts.js`
- Test: `plugin/tests/workflow-adapters.test.js`

**Interfaces:**
- Consumes: Task 1 model and `scanWorkflows`.
- Produces: `scanComet(root)` old shape from `scanWorkflows`.
- Produces: `extractRequirements(root)` change-level requirements.

- [ ] **Step 1: Write failing tests for Classic, OpenSpec and generic**

```js
test('classic change reads proposal tasks and phase', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-classic-'));
  const dir = path.join(root, 'docs/openspec/changes/order');
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'proposal.md'), '# Order checkout\n\nCheckout.\n');
  await writeFile(path.join(dir, 'design.md'), '# Design\n');
  await writeFile(path.join(dir, 'tasks.md'), '- [x] API\n- [ ] UI\n');
  await writeFile(path.join(dir, '.openspec.yaml'), 'phase: build\nowner: chen\n');
  const catalog = await scanWorkflows(root);
  assert.equal(catalog.changes[0].workflow, 'classic');
  assert.equal(catalog.changes[0].phase, 'build');
  assert.equal(catalog.changes[0].tasks.done, 1);
  assert.equal(catalog.changes[0].progress, 50);
});

test('legacy scanComet keeps counts and phases', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-comet-'));
  await mkdir(path.join(root, 'openspec/changes/order'), { recursive: true });
  await writeFile(path.join(root, 'openspec/changes/order/proposal.md'), '# Order\n');
  const comet = await scanComet(root);
  assert.equal(comet.detected, true);
  assert.equal(comet.counts.total, 1);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test plugin/tests/workflow-adapters.test.js`
Expected: FAIL (adapters not found / classic not scanned).

- [ ] **Step 3: Implement adapters and compatibility**

- `classic.js`: scan `docs/openspec/changes` and `openspec/changes`; archived `archive/YYYY-MM-DD-*`; read proposal/design/tasks/specs/verification/.openspec.yaml; progress tasks or acceptance.
- `openspec.js`: scan `openspec/changes` and `docs/openspec/changes` not already claimed; classify `openspec`; same fields.
- `generic.js`: scan `.comet/changes` and known roots for directories with at least two signature files; classify `custom`.
- `index.js` uses exported `ADAPTER_PRIORITY` (`native 0 > classic 1 > openspec 2 > custom 3`) and dedupes by canonical `sourcePath`; every adapter must set `sourcePath`. Do not rely on adapter array order.
- `comet.js` map catalog to old shape:
  - `location` from first source root
  - `specs` = change count (legacy)
  - `tasks` aggregated
  - `phases` counts
- `requirements.js` map each change to platform requirement:
  - `id = change.requirementId`
  - `title`, `stage` (`open→分析`, `design→设计`, `build→开发`, `verify→验收`, `archive→上线`)
  - `progress`, `ownerName`, `startedAt`, `targetAt`, `estimatedFinishAt`, `blockedReason`, `lastActivityAt`, `source='comet'`.
- `scanner.js` add `workflow` to scan result and `payload.workflow` in `artifacts.js`.

- [ ] **Step 4: Run tests**

Run: `node --test plugin/tests/workflow-adapters.test.js plugin/tests/arcvista.test.js`
Expected: PASS; update the old fixture expectations if `requirements` count changes from capability to change.

- [ ] **Step 5: Commit**

```bash
git add plugin/lib/workflow plugin/lib/comet.js plugin/lib/requirements.js plugin/lib/scanner.js plugin/lib/artifacts.js plugin/tests/workflow-adapters.test.js
git commit -m "feat(workflow): add classic openspec and generic adapters"
```

---

### Task 3: 插件工作流 API、详情与说明文档端点

**Files:**
- Create: `plugin/lib/workflow/detail.js`
- Modify: `plugin/lib/http.js`
- Modify: `plugin/lib/http.js` sync route
- Test: `plugin/tests/workflow-api.test.js`
- Create: `plugin/docs/workflow-guide.md`
- Create: `plugin/docs/workflow-assets/` (Task 5 fills assets)

**Interfaces:**
- Produces: `GET /arcvista/api/projects/:id/workflow`
- Produces: `GET /arcvista/api/projects/:id/workflow/change?id=...`
- Produces: `GET /arcvista/api/projects/:id/workflow/guide`
- Produces: `GET /arcvista/api/projects/:id/workflow/assets/:file`
- Extends: sync payload with `workflow`.

- [ ] **Step 1: Write failing API tests**

```js
test('workflow API returns live catalog and guide', async () => {
  const root = await nativeFixture();
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-wf-api-'));
  const registry = new ProjectRegistry(dataDir);
  await registry.add({ projectPath: root, name: 'acme' });
  const handler = createArcVistaHandler({ registry, llm: null, dataDir, picker: null });
  const server = createServer((req, res) => handler(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/arcvista`;
  try {
    const catalog = await fetch(`${base}/api/projects/acme/workflow`).then((r) => r.json());
    assert.equal(catalog.catalog.changes[0].name, 'order');
    const detail = await fetch(`${base}/api/projects/acme/workflow/change?id=${encodeURIComponent(catalog.catalog.changes[0].id)}`).then((r) => r.json());
    assert.match(detail.artifacts.find((item) => item.key === 'brief').content, /Ship checkout/);
    const guide = await fetch(`${base}/api/projects/acme/workflow/guide`).then((r) => r.json());
    assert.match(guide.markdown, /SDD/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test plugin/tests/workflow-api.test.js`
Expected: 404 from missing route.

- [ ] **Step 3: Implement routes and detail reader**

- In `http.js`, inside project-scoped route handling, add branches before `/sync`:
  - `segments[3] === 'workflow'` → `segments.length === 4` catalog; `segments[4] === 'change'` detail; `guide`; `assets/<file>`.
- `detail.js` reads allowed artifacts, truncates at 256KB, returns `{ change, acceptance, artifacts, specs, verification }`. Never return `run_checkpoint`.
- Guide path `new URL('../docs/workflow-guide.md', import.meta.url)`; assets path `../docs/workflow-assets`; validate file name and containment.
- Sync route computes `const workflow = await scanWorkflows(project.path, { projectId: project.id })` and passes `workflow: { generatedAt, changes, metrics }` to `syncSnapshot`; if scan fails, use `snapshot.payload?.workflow || null` and add warning.
- Create a short `workflow-guide.md` with the required headings; Task 5 expands it.

- [ ] **Step 4: Run tests**

Run: `node --test plugin/tests/workflow-api.test.js plugin/tests/workflow-core.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add plugin/lib/workflow/detail.js plugin/lib/http.js plugin/docs/workflow-guide.md plugin/tests/workflow-api.test.js
git commit -m "feat(workflow): expose live workflow and guide APIs"
```

---

### Task 4: 工作流页面与详情抽屉

**Files:**
- Modify: `plugin/client.js` (styles near `.av-comet-*`, render function around `workflowView`, state near project detail)
- Modify: `plugin/client.js` `MarkdownLite` (images/tables added in Task 5)
- Test: manual + `node --check plugin/client.js`

**Interfaces:**
- Consumes: `/workflow`, `/workflow/change`, `/workflow/guide` from Task 3.
- Produces: workflow tab live state: `workflow`, `workflowLoading`, `workflowError`, `workflowDrawer`.

- [ ] **Step 1: Add state and fetch effect**

Near project detail state:

```js
const [workflow, setWorkflow] = useState(null);
const [workflowLoading, setWorkflowLoading] = useState(false);
const [workflowError, setWorkflowError] = useState('');
const [workflowDrawer, setWorkflowDrawer] = useState(null); // { mode: 'guide'|'change', id?, data? }
```

In a `useEffect` gated by `tab === 'workflow'`, fetch `/arcvista/api/projects/${project.id}/workflow`, set loading/error/catalog. Re-run on `refreshToken` and project id. Do not fetch for other tabs.

- [ ] **Step 2: Replace `workflowView` render**

Build:

- header with kicker, h1, intro, buttons `说明` / `同步到平台` / `刷新`;
- KPI row from `workflow.catalog.metrics` (active, startedThisMonth, completedThisMonth, acceptanceRate, blocked);
- dynamic phase strip from `catalog.phases`;
- active/archived change rows with workflow/phase tags, title, owner, acceptance `passed/total`, updated, artifacts;
- side column with 6-month bars from `metrics.months`, recent completed, workflow distribution;
- empty, loading, error states.

Click row: fetch `/workflow/change?id=...`, set `workflowDrawer={mode:'change',data}`. Drawer tabs: 概览/验收/产物. Use `MarkdownLite` for brief/spec/verification.

- [ ] **Step 3: Add styles**

Add `.av-wf-*` styles near existing `.av-comet-*`: grid layout, KPI strip, phase strip, change rows, side cards, detail drawer, guide drawer, bars. Keep the dark olive/rust/serif visual language; no new color system.

- [ ] **Step 4: Verify**

Run: `node --check plugin/client.js`
Expected: exit 0.

Manual: open workflow tab on a project with a Native change; confirm no crash and data visible.

- [ ] **Step 5: Commit**

```bash
git add plugin/client.js
git commit -m "feat(workflow): rebuild workflow page and detail drawer"
```

---

### Task 5: 说明文档内容、流程图与 Demo 截图

**Files:**
- Modify: `plugin/docs/workflow-guide.md`
- Create: `plugin/docs/workflow-assets/overall-structure.svg`
- Create: `plugin/docs/workflow-assets/sdd-lifecycle.svg`
- Create: `plugin/docs/workflow-assets/native-artifacts.svg`
- Create: `plugin/docs/workflow-assets/classic-artifacts.svg`
- Create: `plugin/docs/workflow-assets/page-map.svg`
- Create: `plugin/docs/workflow-assets/platform-sync.svg`
- Create: `plugin/docs/workflow-assets/workflow-page-demo.png` (or `.svg` fallback)
- Create: `plugin/docs/workflow-assets/change-drawer-demo.png` (or `.svg` fallback)
- Modify: `plugin/client.js` `MarkdownLite` image/table support
- Test: `node --test plugin/tests/workflow-api.test.js`

- [ ] **Step 1: Write the guide**

Sections from spec §7.2. Include the approved overall structure code block. Use relative image paths `assets/overall-structure.svg` etc. Add at least 6 diagrams/screenshots and alt text. Include exact commands/paths, but no claims that ArcVista drives workflow.

- [ ] **Step 2: Create SVG diagrams**

Each SVG must be self-contained, 960x540 or 1200x720, readable at drawer width, dark-friendly. Use text + arrows + boxes. The `overall-structure.svg` mirrors the approved diagram. The `page-map.svg` is an annotated layout of the workflow page. The `platform-sync.svg` shows project → change → platform → leader metrics.

- [ ] **Step 3: Capture demo screenshots**

Start the plugin/web environment used in this repo. Use headless Chromium if available:

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --disable-gpu --screenshot=plugin/docs/workflow-assets/workflow-page-demo.png --window-size=1600,1000 <url>
```

If a real page cannot be captured, create `workflow-page-demo.svg` and `change-drawer-demo.svg` as same-layout annotated mockups and reference those instead.

- [ ] **Step 4: Extend MarkdownLite**

- Parse `![alt](url)` into `<img src={resolveAsset(url)} alt={alt} />`.
- Parse simple pipe tables into `<table><thead>...`.
- Pass `assetsBase` from the guide API; resolve relative `assets/...` to `${assetsBase}/${file}`.
- Keep existing headings/lists/code.

- [ ] **Step 5: Verify**

Run: `node --test plugin/tests/workflow-api.test.js` and `node --check plugin/client.js`.
Manual: open guide drawer, verify all images load and TOC/links work.

- [ ] **Step 6: Commit**

```bash
git add plugin/docs plugin/client.js
git commit -m "docs(workflow): add SDD and Comet guide with diagrams"
```

---

### Task 6: 平台 schema、同步与月度 API

**Files:**
- Create: `platform/server/db/migrate-workflow-changes.sql`
- Modify: `platform/server/db/schema.sql`
- Modify: `platform/server/src/app.js`
- Modify: `platform/server/test/sync.test.js`
- Create: `platform/server/test/workflow.test.js`

**Interfaces:**
- Consumes: sync payload `workflow.changes[]` and `workflow.metrics`.
- Produces: `GET /api/workflow/metrics?months=6`
- Produces: `GET /api/workflow/changes`
- Produces: `GET /api/projects/:slug/workflow`

- [ ] **Step 1: Write failing tests**

```js
test('ingest stores workflow changes', async () => {
  const db = fakeDb();
  const app = await buildApp({ db, logger: false, auth: false });
  const response = await app.inject({
    method: 'POST', url: '/api/sync/ingest',
    payload: {
      project: { slug: 'acme', name: 'Acme' },
      snapshot: { version: '#1', createdAt: '2026-12-01T00:00:00.000Z' },
      workflow: { changes: [{ key: 'wf_1', requirementId: 'WF-1', name: 'order', title: 'Order', workflow: 'native', status: 'active', phase: 'build', progress: 50, acceptance: { total: 2, passed: 1 }, startedAt: '2026-12-01T00:00:00.000Z' }] },
    },
  });
  assert.equal(response.statusCode, 201);
  assert.ok(db.calls.some(([sql]) => sql.includes('INSERT INTO workflow_changes')));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm --filter @arcvista/platform-server test`
Expected: FAIL (no workflow_changes insert, route 404).

- [ ] **Step 3: Implement schema, ingest, metrics**

- Add table SQL from spec §8.1 and migration file.
- Extend `POST /api/sync/ingest` to upsert each `workflow.changes[]` item in the same transaction.
- Add `GET /api/workflow/metrics` computed in JS from all `workflow_changes` rows (max 5000, ordered by dates), with `Asia/Shanghai` month keys.
- Add `GET /api/workflow/changes` and `GET /api/projects/:slug/workflow`.
- Keep old requirements code untouched.

- [ ] **Step 4: Run tests**

Run: `pnpm --filter @arcvista/platform-server test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add platform/server/db platform/server/src/app.js platform/server/test
git commit -m "feat(platform): store workflow changes and expose metrics"
```

---

### Task 7: 平台总览、SDD 交付页与项目工作流 Tab

**Files:**
- Modify: `platform/web/src/AdminApp.jsx`
- Modify: `platform/web/src/admin.css`
- Test: `pnpm --filter @arcvista/platform-web build`

**Interfaces:**
- Consumes: `/api/workflow/metrics`, `/api/workflow/changes`, `/api/projects/:slug/workflow`.

- [ ] **Step 1: Add data loading**

In `Shell`, fetch `/api/workflow/metrics` and `/api/workflow/changes?status=all&limit=200`; keep demo fallback only when API fails. Pass metrics/changes to `Dashboard` and `SddPage`.

- [ ] **Step 2: Dashboard macro section**

Add cards: 本月启动, 本月结项, 本月净增, 平均周期, 阻塞/超期. Add 6-month CSS bar chart and recent completed list. Keep existing project matrix.

- [ ] **Step 3: SDD page**

Replace the simple requirements table with:
- metrics header;
- filters (project, workflow, status);
- table columns from spec §8.4;
- “预计结束” uses target or estimate with a `预计` tag;
- completed rows show cycle days.

- [ ] **Step 4: Project detail workflow tab**

Fetch `/api/projects/:slug/workflow` when tab is `workflow`; render changes with phase/progress/artifacts names; keep a summary of the workflow count. Do not show source code.

- [ ] **Step 5: Verify**

Run: `pnpm --filter @arcvista/platform-web build`.
Expected: build succeeds.

- [ ] **Step 6: Commit**

```bash
git add platform/web/src/AdminApp.jsx platform/web/src/admin.css
git commit -m "feat(platform): add SDD delivery dashboard"
```

---

### Task 8: 回归、文档与验收

**Files:**
- Modify: `README.md`
- Modify: `plugin/README.md`
- Modify: `platform/server/README.md`
- Test: full suites

- [ ] **Step 1: Update docs**

Document the new workflow page, guide, platform migration, and monthly metrics. Remove claims that `docs/comet/specs` is the change list. Add `migrate-workflow-changes.sql` instructions.

- [ ] **Step 2: Run full verification**

```bash
pnpm test
pnpm check
pnpm --filter @arcvista/platform-web build
```

Expected: all pass.

- [ ] **Step 3: Manual acceptance**

- Native active + archived project: page shows active, archived, acceptance progress, artifacts;
- project with specs but no changes: capabilities not listed as changes;
- guide drawer: diagrams/images load, TOC/links work;
- sync: platform shows change; metrics and month delta readable;
- no workflow: empty state + guide.

- [ ] **Step 4: Commit**

```bash
git add README.md plugin/README.md platform/server/README.md
git commit -m "docs: document workflow redesign and platform metrics"
```
