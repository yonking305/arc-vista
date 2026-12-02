# ArcVista Module Agent Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the project-scoped Supervisor + module-agent foundation and prove it with an end-to-end 接口清单 module.

**Architecture:** The Host owns a module registry, durable session mapping, Supervisor lifecycle, module activation adapter and snapshot merge. A project-scoped Supervisor agent is created/resumed by the Host; the endpoint pilot creates one local module subagent, writes isolated run artifacts, validates the structured result and merges it into a snapshot.

**Tech Stack:** Node 22/24 ESM, Cordis Host services (`ctx.agents`, `ctx.subagents`), `node:test`, existing ArcVista scanner/artifact modules.

**Spec:** `docs/superpowers/specs/2026-12-02-arcvista-module-agents-design.md`

## Global Constraints

- One Supervisor root agent per project; module agents are local subagents of that Supervisor.
- Every module must run through a model agent; deterministic facts come from Host collectors, never from model prose.
- Module agents are read-only for project source. Only Host code writes run artifacts and snapshots.
- Only the Host Merge Writer writes the final snapshot.
- Partial snapshots require explicit user confirmation; never automatic.
- Current DSH has no public persistent-session delete API. Project removal therefore stops/disposes live agents, deletes ArcVista mapping and archives DSH sessions; it never deletes session storage files directly.
- Automated module-session reuse needs a result-submission contract. This foundation plan always starts one module activation per run and stores the child session for manual follow-up; automated reuse is a follow-up plan.
- Node ESM only; tests use `node:test` and `node:assert/strict`.

---

## Scope Of This Plan

This plan implements the runtime foundation and the 接口清单 pilot:

1. module registry and result validation;
2. durable project → Supervisor/module session mapping;
3. endpoint collector and input bundle;
4. Supervisor lifecycle (create/resume/send);
5. module runner (one activation per run, isolated artifacts);
6. snapshot merge and partial snapshot.

Follow-up plans:

- Host HTTP API, agent tools, project removal archive/dispose;
- UI module cards, partial-submit confirmation, DSH session links;
- 系统画像, 代码图谱, 概览, 规范, Wiki, 工作流 module adapters;
- two-level Group Lead scheduling;
- automated module-session reuse and result submission;
- removal of legacy archify/codegraph jobs.

## File Structure

- Create `plugin/lib/module-registry.js` — module definitions, public list, facts hash and result validation.
- Create `plugin/lib/agent-sessions.js` — durable project → Supervisor/Group/module mapping.
- Create `plugin/lib/module-collectors.js` — shared collectors; endpoint pilot collector.
- Create `plugin/lib/agent-supervisor.js` — create/resume a project Supervisor and send messages.
- Create `plugin/lib/module-runner.js` — start a module subagent and persist input/result.
- Create `plugin/lib/snapshot-merge.js` — merge module results into a snapshot, including partial mode.
- Modify `plugin/lib/artifacts.js` — carry `moduleAgents` and `partial` in snapshots.
- Create tests for each new module under `plugin/tests/`.

---

### Task 1: Module Registry And Result Validation

**Files:**
- Create: `plugin/lib/module-registry.js`
- Test: `plugin/tests/module-registry.test.js`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `MODULE_DEFINITIONS`
  - `listModules(): PublicModule[]`
  - `getModule(id: string): ModuleDefinition`
  - `getRunnableModule(id: string): ModuleDefinition`
  - `factsHash(value: unknown): string`
  - `validateModuleResult(moduleId: string, result: unknown): ModuleResult`

- [ ] **Step 1: Write the failing test**

```js
import assert from 'node:assert/strict';
import test from 'node:test';
import { listModules, getModule, getRunnableModule, factsHash, validateModuleResult } from '../lib/module-registry.js';

test('lists all seven modules and keeps planned modules non-runnable', () => {
  const modules = listModules();
  assert.deepEqual(modules.map((module) => module.id), ['overview', 'portrait', 'codegraph', 'endpoints', 'conventions', 'wiki', 'workflow']);
  assert.equal(getModule('endpoints').group, 'contract');
  assert.equal(getRunnableModule('endpoints').id, 'endpoints');
  assert.throws(() => getRunnableModule('portrait'), /MODULE_NOT_IMPLEMENTED:portrait/);
});

test('validates endpoint results against the shared envelope', () => {
  const facts = { endpoints: [{ method: 'GET', path: '/health' }] };
  const result = {
    moduleId: 'endpoints',
    version: '#1',
    status: 'ready',
    factsHash: factsHash(facts),
    facts,
    summary: '一个健康检查接口。',
    findings: [],
    evidence: [{ path: 'server/app.js', line: 1, label: '路由' }],
  };
  assert.equal(validateModuleResult('endpoints', result).moduleId, 'endpoints');
  assert.throws(() => validateModuleResult('endpoints', { ...result, factsHash: 'sha256:bad' }), /FACTS_HASH_MISMATCH/);
  assert.throws(() => validateModuleResult('endpoints', { ...result, moduleId: 'wiki' }), /MODULE_ID_MISMATCH/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test plugin/tests/module-registry.test.js`
Expected: FAIL with `Cannot find module '../lib/module-registry.js'`.

- [ ] **Step 3: Write minimal implementation**

```js
import { createHash } from 'node:crypto';

export const MODULE_DEFINITIONS = [
  { id: 'overview', label: '概览', group: 'discovery', description: '聚合项目概览', model: 'fast', status: 'planned' },
  { id: 'portrait', label: '系统画像', group: 'discovery', description: '生成系统架构与下钻', model: 'strong', status: 'planned' },
  { id: 'codegraph', label: '代码图谱', group: 'discovery', description: 'Graphify 代码图谱', model: 'fast', status: 'planned' },
  { id: 'endpoints', label: '接口清单', group: 'contract', description: '扫描接口、服务与鉴权', model: 'fast', status: 'ready' },
  { id: 'conventions', label: '规范', group: 'contract', description: '检查工程规范', model: 'fast', status: 'planned' },
  { id: 'wiki', label: '业务 Wiki', group: 'knowledge', description: '生成业务 Wiki', model: 'strong', status: 'planned' },
  { id: 'workflow', label: '工作流', group: 'knowledge', description: '识别 Comet / OpenSpec 工作流', model: 'fast', status: 'planned' },
];

export function listModules() {
  return MODULE_DEFINITIONS.map(({ id, label, group, description, model, status }) => ({ id, label, group, description, model, status }));
}

export function getModule(id) {
  const module = MODULE_DEFINITIONS.find((item) => item.id === id);
  if (!module) throw new Error(`UNKNOWN_MODULE:${id}`);
  return module;
}

export function getRunnableModule(id) {
  const module = getModule(id);
  if (module.status !== 'ready') throw new Error(`MODULE_NOT_IMPLEMENTED:${id}`);
  return module;
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function factsHash(value) {
  return `sha256:${createHash('sha256').update(stableJson(value)).digest('hex')}`;
}

export function validateModuleResult(moduleId, result) {
  if (!result || typeof result !== 'object') throw new Error('RESULT_NOT_OBJECT');
  if (result.moduleId !== moduleId) throw new Error('MODULE_ID_MISMATCH');
  if (typeof result.version !== 'string' || !result.version) throw new Error('VERSION_REQUIRED');
  if (!['ready', 'failed'].includes(result.status)) throw new Error('STATUS_INVALID');
  if (result.status === 'failed' && typeof result.error !== 'string') throw new Error('ERROR_REQUIRED');
  if (typeof result.factsHash !== 'string') throw new Error('FACTS_HASH_REQUIRED');
  if (!result.facts || typeof result.facts !== 'object') throw new Error('FACTS_REQUIRED');
  if (factsHash(result.facts) !== result.factsHash) throw new Error('FACTS_HASH_MISMATCH');
  if (typeof result.summary !== 'string') throw new Error('SUMMARY_REQUIRED');
  if (!Array.isArray(result.findings)) throw new Error('FINDINGS_REQUIRED');
  if (!Array.isArray(result.evidence)) throw new Error('EVIDENCE_REQUIRED');
  return result;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test plugin/tests/module-registry.test.js`
Expected: PASS with 2 tests.

- [ ] **Step 5: Commit**

```bash
git add plugin/lib/module-registry.js plugin/tests/module-registry.test.js
git commit -m "feat: add module registry and result validation"
```

---

### Task 2: Durable Agent Session Store

**Files:**
- Create: `plugin/lib/agent-sessions.js`
- Test: `plugin/tests/agent-sessions.test.js`

**Interfaces:**
- Consumes: `dataDir: string`.
- Produces:
  - `new AgentSessionStore(dataDir)`
  - `load(): Promise<AgentSessionState>`
  - `get(projectId): Promise<ProjectAgentSessions | null>`
  - `setSupervisor(projectId, sessionId): Promise<void>`
  - `setGroup(projectId, group, sessionId): Promise<void>`
  - `setModule(projectId, moduleId, sessionId, version): Promise<void>`
  - `clear(projectId): Promise<boolean>`

- [ ] **Step 1: Write the failing test**

```js
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AgentSessionStore } from '../lib/agent-sessions.js';

test('persists supervisor, group and module sessions per project', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-sessions-'));
  try {
    const store = new AgentSessionStore(dataDir);
    await store.setSupervisor('acme', 'session-supervisor');
    await store.setGroup('acme', 'contract', 'session-contract');
    await store.setModule('acme', 'endpoints', 'session-endpoints', '#3');

    const reloaded = new AgentSessionStore(dataDir);
    const project = await reloaded.get('acme');
    assert.equal(project.supervisorSessionId, 'session-supervisor');
    assert.equal(project.groups.contract.sessionId, 'session-contract');
    assert.equal(project.modules.endpoints.sessionId, 'session-endpoints');
    assert.equal(project.modules.endpoints.lastVersion, '#3');
    assert.equal(await reloaded.clear('acme'), true);
    assert.equal(await reloaded.get('acme'), null);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test plugin/tests/agent-sessions.test.js`
Expected: FAIL with `Cannot find module '../lib/agent-sessions.js'`.

- [ ] **Step 3: Write minimal implementation**

```js
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

const VERSION = 1;

export class AgentSessionStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.file = path.join(dataDir, 'agent-sessions.json');
    this.state = null;
  }

  async load() {
    if (this.state) return this.state;
    try {
      const parsed = JSON.parse(await readFile(this.file, 'utf8'));
      this.state = parsed?.version === VERSION && parsed.projects ? parsed : { version: VERSION, projects: {} };
    } catch {
      this.state = { version: VERSION, projects: {} };
    }
    return this.state;
  }

  async get(projectId) {
    const state = await this.load();
    return state.projects[projectId] || null;
  }

  async save() {
    await mkdir(this.dataDir, { recursive: true });
    const tmp = `${this.file}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, `${JSON.stringify(this.state, null, 2)}\n`, 'utf8');
    await rename(tmp, this.file);
  }

  async ensureProject(projectId) {
    const state = await this.load();
    state.projects[projectId] ||= { supervisorSessionId: null, groups: {}, modules: {}, updatedAt: new Date().toISOString() };
    return state.projects[projectId];
  }

  async setSupervisor(projectId, sessionId) {
    const project = await this.ensureProject(projectId);
    project.supervisorSessionId = sessionId;
    project.updatedAt = new Date().toISOString();
    await this.save();
  }

  async setGroup(projectId, group, sessionId) {
    const project = await this.ensureProject(projectId);
    project.groups[group] = { sessionId };
    project.updatedAt = new Date().toISOString();
    await this.save();
  }

  async setModule(projectId, moduleId, sessionId, version) {
    const project = await this.ensureProject(projectId);
    project.modules[moduleId] = { sessionId, lastVersion: version || null };
    project.updatedAt = new Date().toISOString();
    await this.save();
  }

  async clear(projectId) {
    const state = await this.load();
    if (!state.projects[projectId]) return false;
    delete state.projects[projectId];
    await this.save();
    return true;
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test plugin/tests/agent-sessions.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add plugin/lib/agent-sessions.js plugin/tests/agent-sessions.test.js
git commit -m "feat: persist project agent sessions"
```

---

### Task 3: Endpoint Module Collector

**Files:**
- Create: `plugin/lib/module-collectors.js`
- Test: `plugin/tests/module-collectors.test.js`

**Interfaces:**
- Consumes: `scanProject(root)` from `lib/scanner.js`, `factsHash` from `lib/module-registry.js`.
- Produces:
  - `collectModuleInput({ module, project, version, runId }): Promise<ModuleInput>`
  - `ModuleInput = { runId, moduleId, version, projectId, collected: { data, factsHash, generatedAt }, previous: null, changeSummary: string }`

- [ ] **Step 1: Write the failing test**

```js
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { collectModuleInput } from '../lib/module-collectors.js';

test('collects endpoints from the project scanner and hashes the facts', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-collector-'));
  try {
    await mkdir(path.join(root, 'server', 'src', 'main', 'java', 'com', 'acme'), { recursive: true });
    await writeFile(path.join(root, 'package.json'), '{"name":"collector-test"}\n');
    await writeFile(path.join(root, 'server', 'src', 'main', 'java', 'com', 'acme', 'HealthController.java'), [
      'package com.acme;',
      'import org.springframework.web.bind.annotation.*;',
      '@RestController',
      'public class HealthController {',
      '  @GetMapping("/health")',
      '  public String health() { return "ok"; }',
      '}',
    ].join('\n'));
    const input = await collectModuleInput({
      module: { id: 'endpoints' },
      project: { id: 'collector-test', name: 'Collector', path: root },
      version: '#1',
      runId: 'run-test',
    });
    assert.equal(input.moduleId, 'endpoints');
    assert.equal(input.version, '#1');
    assert.ok(input.collected.data.endpoints.length >= 1);
    assert.match(input.collected.factsHash, /^sha256:/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test plugin/tests/module-collectors.test.js`
Expected: FAIL with `Cannot find module '../lib/module-collectors.js'`.

- [ ] **Step 3: Write minimal implementation**

```js
import { scanProject } from './scanner.js';
import { factsHash } from './module-registry.js';

export async function collectModuleInput({ module, project, version, runId }) {
  if (module.id !== 'endpoints') throw new Error(`COLLECTOR_NOT_IMPLEMENTED:${module.id}`);
  const scan = await scanProject(project.path);
  const data = { endpoints: scan.endpoints || [] };
  return {
    runId,
    moduleId: module.id,
    version,
    projectId: project.id,
    collected: { data, factsHash: factsHash(data), generatedAt: new Date().toISOString() },
    previous: null,
    changeSummary: '',
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test plugin/tests/module-collectors.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add plugin/lib/module-collectors.js plugin/tests/module-collectors.test.js
git commit -m "feat: add endpoint module collector"
```

---

### Task 4: Supervisor Lifecycle

**Files:**
- Create: `plugin/lib/agent-supervisor.js`
- Test: `plugin/tests/agent-supervisor.test.js`

**Interfaces:**
- Consumes: `agents` (`get`, `create`, `resume`), `sessions` (`AgentSessionStore`), `tools(project, agent): ToolDefinition[]`.
- Produces:
  - `createAgentSupervisor({ agents, sessions, tools = () => [], logger = console })`
  - `ensure(project): Promise<{ agent, sessionId, resumed, handle? }>`
  - `send(project, text): Promise<{ agent, sessionId, resumed }>`

- [ ] **Step 1: Write the failing test**

```js
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AgentSessionStore } from '../lib/agent-sessions.js';
import { createAgentSupervisor } from '../lib/agent-supervisor.js';

function fakeAgents() {
  const created = [];
  const agents = new Map();
  return {
    created,
    agents,
    get(id) { return agents.get(id) || undefined; },
    async create({ sessionId, setup }) {
      const agent = { id: sessionId, followups: [], followup(message) { this.followups.push(message); } };
      const tools = [];
      setup({ tools: { register(definition) { tools.push(definition.name); } } }, agent);
      agents.set(sessionId, agent);
      created.push({ sessionId, tools });
      return { agent, dispose: async () => {} };
    },
    async resume({ resumeSessionId }) {
      const agent = agents.get(resumeSessionId) || { id: resumeSessionId, followups: [], followup(message) { this.followups.push(message); } };
      agents.set(resumeSessionId, agent);
      return { agent, dispose: async () => {} };
    },
  };
}

test('creates a project supervisor, registers tools and sends followups', async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-supervisor-'));
  try {
    const sessions = new AgentSessionStore(dataDir);
    const agents = fakeAgents();
    const supervisor = createAgentSupervisor({
      agents,
      sessions,
      tools: () => [{ name: 'arcvista_list_modules', description: 'list', parameters: {}, execute: async () => [] }],
    });
    const project = { id: 'acme', path: '/tmp/acme' };
    const first = await supervisor.ensure(project);
    assert.equal(first.resumed, false);
    assert.deepEqual(agents.created[0].tools, ['arcvista_list_modules']);
    await supervisor.send(project, 'run_all');
    assert.equal(agents.agents.get(first.sessionId).followups[0].content[0].text, 'run_all');
    const record = await sessions.get('acme');
    assert.equal(record.supervisorSessionId, first.sessionId);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test plugin/tests/agent-supervisor.test.js`
Expected: FAIL with `Cannot find module '../lib/agent-supervisor.js'`.

- [ ] **Step 3: Write minimal implementation**

```js
import { randomUUID } from 'node:crypto';

export function createAgentSupervisor({ agents, sessions, tools = () => [], logger = console }) {
  async function ensure(project) {
    const record = await sessions.get(project.id);
    if (record?.supervisorSessionId) {
      const live = agents.get(record.supervisorSessionId);
      if (live) return { agent: live, sessionId: record.supervisorSessionId, resumed: false };
      try {
        const handle = await agents.resume({ resumeSessionId: record.supervisorSessionId });
        return { agent: handle.agent, sessionId: handle.agent.id, resumed: true, handle };
      } catch (error) {
        logger.warn?.('arcvista supervisor resume failed: %s', error?.message || error);
      }
    }
    const sessionId = `arcvista-${project.id}-${randomUUID()}`;
    const handle = await agents.create({
      sessionId,
      meta: { cwd: project.path },
      setup: (agentCtx, agent) => {
        for (const definition of tools(project, agent)) agentCtx.tools.register(definition);
      },
    });
    await sessions.setSupervisor(project.id, sessionId);
    return { agent: handle.agent, sessionId, resumed: false, handle };
  }

  async function send(project, text) {
    const supervisor = await ensure(project);
    supervisor.agent.followup({ content: [{ type: 'text', text }], source: { kind: 'user' } });
    return supervisor;
  }

  return { ensure, send };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test plugin/tests/agent-supervisor.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add plugin/lib/agent-supervisor.js plugin/tests/agent-supervisor.test.js
git commit -m "feat: add project supervisor lifecycle"
```

---

### Task 5: Module Runner (One Activation Per Run)

**Files:**
- Create: `plugin/lib/module-runner.js`
- Test: `plugin/tests/module-runner.test.js`

**Interfaces:**
- Consumes: `subagents.startActivation`, collectors, registry.
- Produces:
  - `createModuleRunner({ subagents, sessions, collectors, registry })`
  - `run({ project, moduleId, supervisor, runId, version, signal }): Promise<ModuleResult>`

- [ ] **Step 1: Write the failing test**

```js
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AgentSessionStore } from '../lib/agent-sessions.js';
import { createModuleRunner } from '../lib/module-runner.js';
import { factsHash } from '../lib/module-registry.js';

test('starts a module subagent, writes input/result and records the session', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-runner-'));
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-runner-data-'));
  try {
    const facts = { endpoints: [{ method: 'GET', path: '/health' }] };
    const sessions = new AgentSessionStore(dataDir);
    const subagents = {
      async startActivation(spec) {
        return {
          childId: 'session-endpoints',
          name: 'endpoints',
          result: Promise.resolve({ structured: {
            moduleId: 'endpoints', version: '#1', status: 'ready',
            factsHash: factsHash(facts), facts, summary: 'ok', findings: [], evidence: [],
          } }),
          dispose: async () => {},
        };
      },
    };
    const runner = createModuleRunner({
      subagents,
      sessions,
      collectors: { collectModuleInput: async () => ({ runId: 'run-1', moduleId: 'endpoints', version: '#1', projectId: 'acme', collected: { data: facts, factsHash: factsHash(facts), generatedAt: new Date().toISOString() }, previous: null, changeSummary: '' }) },
      registry: {
        getRunnableModule: () => ({ id: 'endpoints', label: '接口清单', outputSchema: {}, agentOptions: null }),
        validateModuleResult: (id, result) => result,
      },
    });
    const result = await runner.run({ project: { id: 'acme', path: root }, moduleId: 'endpoints', supervisor: { agent: { id: 'session-supervisor' } }, runId: 'run-1', version: '#1', signal: new AbortController().signal });
    assert.equal(result.moduleId, 'endpoints');
    assert.equal((await sessions.get('acme')).modules.endpoints.sessionId, 'session-endpoints');
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test plugin/tests/module-runner.test.js`
Expected: FAIL with `Cannot find module '../lib/module-runner.js'`.

- [ ] **Step 3: Write minimal implementation**

```js
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

function promptFor(module, input) {
  return [
    `你是 ArcVista 的「${module.label}」模块 agent。`,
    '只分析提供的 facts；不要改写 facts 中的数字、路径或端点。',
    '返回符合 outputSchema 的 JSON，包含 moduleId、version、status、factsHash、facts、summary、findings、evidence。',
    JSON.stringify(input.collected.data),
  ].join('\n');
}

export function createModuleRunner({ subagents, sessions, collectors, registry }) {
  async function run({ project, moduleId, supervisor, runId, version, signal }) {
    const module = registry.getRunnableModule(moduleId);
    const input = await collectors.collectModuleInput({ module, project, version, runId });
    const inputDir = path.join(project.path, '.arcvista', 'runs', runId, 'input');
    await mkdir(inputDir, { recursive: true });
    await writeFile(path.join(inputDir, `${moduleId}.json`), `${JSON.stringify(input, null, 2)}\n`, 'utf8');

    const activation = await subagents.startActivation({
      provider: 'spawn',
      parent: supervisor.agent,
      label: module.label,
      name: moduleId,
      prompt: [{ type: 'text', text: promptFor(module, input) }],
      signal,
      delivery: 'caller',
      outputSchema: module.outputSchema,
      agentOptions: module.agentOptions || undefined,
    });
    const activationResult = await activation.result;
    const result = activationResult.structured || JSON.parse(activationResult.output?.[0]?.text || '{}');
    const validated = registry.validateModuleResult(moduleId, result);
    const resultDir = path.join(project.path, '.arcvista', 'runs', runId, 'modules', moduleId);
    await mkdir(resultDir, { recursive: true });
    await writeFile(path.join(resultDir, 'result.json'), `${JSON.stringify(validated, null, 2)}\n`, 'utf8');
    await sessions.setModule(project.id, moduleId, activation.childId, version);
    return validated;
  }

  return { run };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test plugin/tests/module-runner.test.js`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add plugin/lib/module-runner.js plugin/tests/module-runner.test.js
git commit -m "feat: run module subagents with isolated artifacts"
```

---

### Task 6: Snapshot Merge And Partial Snapshot

**Files:**
- Create: `plugin/lib/snapshot-merge.js`
- Modify: `plugin/lib/artifacts.js:113-170`
- Test: `plugin/tests/snapshot-merge.test.js`

**Interfaces:**
- Consumes: `writeSnapshot` from `lib/artifacts.js`.
- Produces:
  - `mergeModuleResults({ root, project, scan, version, results, partial = false }): Promise<{ snapshot, file }>`
  - `writeSnapshot` gains optional `moduleAgents` and `partial` fields.

- [ ] **Step 1: Write the failing test**

```js
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { mergeModuleResults } from '../lib/snapshot-merge.js';

test('merges endpoint results and records partial status', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'arcvista-merge-'));
  try {
    const project = { id: 'acme', name: 'Acme', path: root };
    const scan = {
      kind: 'single', summary: 'base', health: 80, coverage: 50,
      counts: { endpoints: 1, modules: 1, risks: 0 },
      units: [], kindCounts: {}, modules: [], endpoints: [{ method: 'GET', path: '/health' }],
      map: {}, requirements: [], conventions: {}, ddd: {}, comet: {}, risks: [], signals: [], frameworks: [],
      readme: null, git: {}, scan: {},
    };
    const result = { moduleId: 'endpoints', version: '#1', status: 'ready', factsHash: 'sha256:x', facts: { endpoints: scan.endpoints }, summary: 'ok', findings: [], evidence: [] };
    const written = await mergeModuleResults({ root, project, scan, version: '#1', results: { endpoints: result }, partial: true });
    assert.equal(written.snapshot.partial, true);
    assert.equal(written.snapshot.payload.moduleAgents.endpoints.status, 'ready');
    const persisted = JSON.parse(await readFile(path.join(root, written.file), 'utf8'));
    assert.equal(persisted.payload.moduleAgents.endpoints.summary, 'ok');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test plugin/tests/snapshot-merge.test.js`
Expected: FAIL with `Cannot find module '../lib/snapshot-merge.js'`.

- [ ] **Step 3: Modify `writeSnapshot`**

Change the signature to:

```js
export async function writeSnapshot({ root, project, scan, model, version, wiki, architecture = null, moduleAgents = null, partial = false }) {
```

In the `snapshot` object, after `createdAt`:

```js
    partial,
```

In `payload`, after `architecture`:

```js
      moduleAgents: moduleAgents || undefined,
```

No other `writeSnapshot` behavior changes.

- [ ] **Step 4: Create `snapshot-merge.js`**

```js
import { writeSnapshot } from './artifacts.js';

export async function mergeModuleResults({ root, project, scan, version, results, partial = false }) {
  const moduleAgents = Object.fromEntries(Object.entries(results).map(([id, result]) => [id, {
    status: result.status,
    summary: result.summary,
    facts: result.facts,
    factsHash: result.factsHash,
    findings: result.findings,
    evidence: result.evidence,
    error: result.error || null,
  }]));
  const mergedScan = {
    ...scan,
    summary: results.overview?.summary || scan.summary,
    counts: {
      ...scan.counts,
      endpoints: results.endpoints?.facts?.endpoints?.length ?? scan.counts.endpoints,
    },
  };
  const written = await writeSnapshot({ root, project, scan: mergedScan, version, moduleAgents, partial });
  return { snapshot: written.snapshot, file: written.file };
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `node --test plugin/tests/snapshot-merge.test.js`
Expected: PASS.

- [ ] **Step 6: Run the full plugin suite**

Run: `cd plugin && npm test`
Expected: existing tests and new foundation tests pass.

- [ ] **Step 7: Commit**

```bash
git add plugin/lib/snapshot-merge.js plugin/lib/artifacts.js plugin/tests/snapshot-merge.test.js
git commit -m "feat: merge module results into snapshots"
```

---

## Follow-Up Plans

- **Host/API plan:** Supervisor service construction in `index.js`, HTTP run/status/partial endpoints, DSH agent tools, project removal: drain descendants, dispose live handles, archive sessions via `workspaceRegistry.archiveSession()`, clear mapping.
- **UI plan:** module cards, run polling, partial-submit confirmation, DSH session links.
- **Module adapters:** overview, conventions, workflow, wiki, portrait, codegraph.
- **Two-level scheduling:** Group Lead creation, group mapping, `maxDepth=2`, larger `maxActiveSubagents`.
- **Session reuse:** module result-submission tool, re-run on the same child session, attach result to run.
- **Legacy removal:** remove `archify-jobs.js` and `codegraph-jobs.js` after all modules migrate.

## Self-Review

- Spec coverage: registry, session mapping, Supervisor lifecycle, module activation, isolated artifacts, partial snapshot, endpoint pilot. Host API, UI, remaining modules, two-level scheduling and automated session reuse are explicitly follow-up plans.
- Placeholder scan: no TBD/TODO; every code step has runnable code.
- Type consistency: `moduleId`, `runId`, `version`, `factsHash`, `moduleAgents`, `partial` are used consistently.
- Archive decision is documented in the spec and follow-up Host/API plan; this plan does not implement deletion of persisted session files.
