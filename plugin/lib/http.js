import { execFile } from 'node:child_process';
import { lstat, mkdir, readFile, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { normalizeVersion, readSnapshot, readSnapshots } from './artifacts.js';
import { analyzeProject } from './analyzer.js';
import { getCodeGraphState, startCodeGraphJob } from './codegraph-jobs.js';
import { diffSnapshots } from './diff.js';
import { detectProject, normalizeDescription } from './manifest.js';
import { pickNativeDirectory } from './native-picker.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { probePlatformHealth } from './platform-health.js';
import { drilldownArtifactPaths, listDrilldownStatuses, readArchifyArtifact, readDrilldownArtifact } from './archify.js';
import { buildDrilldownContext } from './archify-context.js';
import { buildArchifyAuthoringPrompt } from './archify-prompt.js';
import { enrichEndpoints } from './endpoints.js';
import { startArchitectureJob, startDrilldownJob } from './archify-jobs.js';
import { gitInfo } from './git.js';
import { generateCompareReport, listCompareReports, readCompareReport, saveCompareReport } from './compare-report.js';
import { describeReadme } from './readme-description.js';
import {
  DEFAULT_MODULES,
  MODULE_CATALOG,
  PROJECT_TYPES,
  TAG_CATALOG,
  isKnownModule,
} from './project-config.js';
import { scanWorkflows } from './workflow/index.js';
import { readWorkflowDetail } from './workflow/detail.js';
import { statTarget } from './workflow/fs.js';
import { EDGE_KINDS, NODE_TYPES, PROCESS_STAGES, REQUIREMENT_KINDS, layoutGraph } from './process/flow.js';
import { ProcessStore } from './process/store.js';
import {
  clearFlowJob,
  getFlowState,
  getIdentifyState,
  isFlowRunning,
  startFlowJob,
  startIdentifyJob,
} from './process/jobs.js';
import { renderArtifactFromGraph } from './process/archify-flow.js';
import { resolveArchifyCli } from './archify-cli.js';
import { readProcessDiagram } from './process/artifacts.js';
import { impactJobView, listImpactBranches, listImpactGraph, readImpactReport, startImpactJob } from './impact.js';

const JSON_LIMIT = 1_000_000;
const REMOVABLE_ARTIFACT_DIRS = new Set(['.arcvista', '.comet', 'graphify-out']);
const WORKFLOW_CACHE_MS = 15_000;
const WORKFLOW_CACHE_LIMIT = 200;
const WORKFLOW_GUIDE_FILE = fileURLToPath(new URL('../docs/workflow-guide.md', import.meta.url));
const WORKFLOW_ASSETS_DIR = fileURLToPath(new URL('../docs/workflow-assets/', import.meta.url));
const WORKFLOW_ASSET_TYPES = { svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp' };
const WORKFLOW_ASSET_NAME = /^[a-z0-9._-]+\.(svg|png|webp)$/;
const GUIDE_FALLBACK = [
  '# SDD 与 Comet 工作流指南',
  '',
  '## SDD',
  '',
  '需求 → 规格 → 实现 → 验收 → 归档；每一步留下可追溯的产物。',
  '',
  '## Comet',
  '',
  '可恢复的长程任务工作流。ArcVista 只读渲染 Comet 与其他工作流的产物，不修改状态。',
  '',
  '## Native 与 Classic',
  '',
  'Native 使用 brief / spec / verification；Classic 与 OpenSpec 使用 proposal / design / tasks / delta spec。',
  '',
  '## 自定义工作流',
  '',
  '通过适配器与文件签名扩展，未知目录不会被误报为需求。',
  '',
].join('\n');

const workflowCatalogCache = new Map();

function pruneWorkflowCache(now = Date.now()) {
  if (workflowCatalogCache.size <= WORKFLOW_CACHE_LIMIT) return;
  for (const [key, entry] of workflowCatalogCache) {
    if (now - entry.cachedAt >= WORKFLOW_CACHE_MS) workflowCatalogCache.delete(key);
  }
}

async function workflowCatalog(project, { refresh = false } = {}) {
  const key = path.resolve(project.path);
  const cached = workflowCatalogCache.get(key);
  if (!refresh && cached && Date.now() - cached.cachedAt < WORKFLOW_CACHE_MS) return cached.catalog;
  const catalog = await scanWorkflows(project.path, { projectId: project.id });
  workflowCatalogCache.set(key, { cachedAt: Date.now(), catalog });
  pruneWorkflowCache();
  return catalog;
}

async function readWorkflowGuide() {
  try {
    const info = await stat(WORKFLOW_GUIDE_FILE);
    if (!info.isFile()) throw new Error('workflow guide is not a file');
    return {
      available: true,
      markdown: await readFile(WORKFLOW_GUIDE_FILE, 'utf8'),
      updatedAt: info.mtime.toISOString(),
    };
  } catch {
    return { available: false, markdown: GUIDE_FALLBACK, updatedAt: null };
  }
}

function openExternalUrl(url) {
  return new Promise((resolve) => {
    try {
      const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
      const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
      execFile(command, args, { timeout: 5_000 }, (error) => resolve(!error));
    } catch {
      resolve(false);
    }
  });
}

function tokenLimit(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return undefined;
  return Math.max(1024, Math.min(393216, Math.floor(number)));
}

function timeoutLimit(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return undefined;
  return Math.max(30_000, Math.min(3_600_000, Math.floor(number)));
}
function parseNodePath(value) {
  let parsed = value;
  if (typeof parsed === 'string' && parsed.trim()) {
    try { parsed = JSON.parse(parsed); } catch { parsed = []; }
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim()).slice(0, 12);
}


async function isDirectoryPath(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  try {
    return (await stat(value)).isDirectory();
  } catch {
    return false;
  }
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > JSON_LIMIT) throw new Error('request body too large');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Error('invalid JSON body');
  }
}

function allowedOrigins() {
  const configured = (process.env.ARCVISTA_ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  return new Set([
    'http://127.0.0.1:5173',
    'http://localhost:5173',
    ...configured,
  ]);
}

function applyCors(req, res) {
  const origin = req.headers.origin;
  if (!origin) return;
  if (allowedOrigins().has(origin)) {
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('vary', 'Origin');
    res.setHeader('access-control-allow-methods', 'GET,POST,DELETE,OPTIONS');
    res.setHeader('access-control-allow-headers', 'content-type,authorization');
  }
}

function snapshotSummary(snapshot) {
  return {
    version: snapshot.version,
    createdAt: snapshot.createdAt,
    commit: snapshot.commit,
    health: snapshot.health,
    endpointCount: snapshot.endpointCount,
    moduleCount: snapshot.moduleCount,
    riskCount: snapshot.riskCount,
    coverage: snapshot.coverage,
    kind: snapshot.kind,
    file: snapshot.file,
  };
}

function workflowCapabilities(change) {
  const values = Array.isArray(change.capabilities)
    ? change.capabilities
    : (change.specs || []).map((spec) => spec?.capability);
  return [...new Set(values.filter((value) => typeof value === 'string' && value))];
}

// The platform only receives workflow metadata, never local artifact paths,
// warnings, workspace/children details or verification summaries.
function syncWorkflowChange(change) {
  const acceptance = change.acceptance || {};
  const tasks = change.tasks || null;
  const count = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
  return {
    key: change.key ?? null,
    requirementId: change.requirementId ?? null,
    name: change.name ?? null,
    title: change.title ?? null,
    summary: change.summary ?? null,
    workflow: change.workflow ?? null,
    status: change.status ?? 'active',
    phase: change.phase ?? 'unknown',
    owner: change.owner ?? null,
    startedAt: change.createdAt ?? change.startedAt ?? null,
    targetAt: change.targetAt ?? null,
    estimatedFinishAt: change.estimatedFinishAt ?? null,
    completedAt: change.completedAt ?? null,
    archivedAt: change.archivedAt ?? null,
    lastActivityAt: change.updatedAt ?? change.lastActivityAt ?? change.createdAt ?? null,
    progress: count(change.progress),
    progressSource: change.progressSource ?? null,
    acceptance: {
      total: count(acceptance.total),
      passed: count(acceptance.passed),
      failed: count(acceptance.failed),
      blocked: count(acceptance.blocked),
      pending: count(acceptance.pending),
    },
    tasks: tasks ? {
      total: count(tasks.total),
      done: count(tasks.done),
      open: count(tasks.open),
      progress: tasks.progress == null ? null : count(tasks.progress),
    } : null,
    blockedReason: change.blockedReason ?? null,
    capabilities: workflowCapabilities(change),
  };
}

function workflowSyncSummary(source) {
  if (!source || typeof source !== 'object') return null;
  return {
    generatedAt: source.generatedAt ?? null,
    changes: Array.isArray(source.changes) ? source.changes.map(syncWorkflowChange) : [],
    metrics: source.metrics ?? null,
  };
}

async function syncSnapshot({ project, snapshot, platformUrl, token, workflow = null }) {
  const base = String(platformUrl || process.env.ARCVISTA_PLATFORM_URL || '').replace(/\/+$/, '');
  if (!base) throw new Error('platformUrl is not configured');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(`${base}/api/sync/ingest`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { 'x-arcvista-token': token } : {}),
      },
      body: JSON.stringify({ project, snapshot, requirements: snapshot.payload?.requirements || [], workflow }),
      signal: controller.signal,
    });
    const text = await response.text();
    let body;
    try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 500) }; }
    if (!response.ok) throw new Error(body.error || `platform returned ${response.status}`);
    return body;
  } finally {
    clearTimeout(timeout);
  }
}

export function createArcVistaHandler({ registry, llm, dataDir, picker, dsh = null, subplugins = null, openExternal = openExternalUrl, getWeb = () => null, pickDirectory = pickNativeDirectory }) {
  const handleArcVista = async function handleArcVista(req, res) {
    applyCors(req, res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url || '/', 'http://localhost');
    let pathname = url.pathname;
    if (pathname.startsWith('/arcvista')) pathname = pathname.slice('/arcvista'.length) || '/';
    const segments = pathname.split('/').filter(Boolean);

    try {
      if (req.method === 'GET' && (segments.length === 0 || (segments[0] === 'health' && segments.length === 1))) {
        const selection = llm?.selection?.() || null;
        send(res, 200, {
          ok: true,
          name: 'ArcVista',
          cn: '观界',
          version: '1.0.4',
          architectureApi: 3,
          dataDir,
          model: selection ? { provider: selection.provider, model: selection.model } : null,
          llm: { available: typeof llm?.available === 'function' ? llm.available() : Boolean(llm), selection: selection ? { provider: selection.provider, model: selection.model } : null },
          localFirst: true,
          directoryPicker: picker?.kind || null,
        });
        return;
      }

      if (req.method === 'GET' && segments[0] === 'api' && segments[1] === 'config' && segments.length === 2) {
        send(res, 200, {
          version: 1,
          projectTypes: PROJECT_TYPES.map((type) => ({ ...type, moduleIds: DEFAULT_MODULES[type.id] })),
          modules: MODULE_CATALOG,
          tags: TAG_CATALOG,
          defaults: DEFAULT_MODULES,
        });
        return;
      }

      if (req.method === 'GET' && segments[0] === 'api' && segments[1] === 'platform' && segments[2] === 'health' && segments.length === 3) {
        const target = url.searchParams.get('url');
        if (!target) {
          send(res, 400, { ok: false, error: 'url_required', message: '缺少平台地址' });
          return;
        }
        send(res, 200, await probePlatformHealth(target));
        return;
      }

      if (req.method === 'GET' && segments[0] === 'api' && segments[1] === 'subplugins' && segments.length === 2) {
        if (!subplugins) {
          send(res, 200, { items: [], platform: { url: '', online: false, error: 'subplugin service unavailable' }, manifest: null });
          return;
        }
        try {
          send(res, 200, await subplugins.status(url.searchParams.get('packageUrl') || url.searchParams.get('platformUrl') || ''));
        } catch (error) {
          send(res, 500, { error: 'subplugin_status_failed', message: String(error?.message || error) });
        }
        return;
      }

      if (req.method === 'POST' && segments[0] === 'api' && segments[1] === 'subplugins' && segments[2] === 'install' && segments.length === 3) {
        if (!subplugins) {
          send(res, 501, { error: 'subplugin_service_unavailable', message: '子插件安装服务不可用' });
          return;
        }
        const body = await readBody(req);
        try {
          const result = await subplugins.install(body.ids, body.packageUrl || body.platformUrl || '');
          send(res, 202, { ok: true, ...result });
        } catch (error) {
          send(res, error?.statusCode || 400, { error: 'subplugin_install_failed', message: String(error?.message || error) });
        }
        return;
      }

      if (req.method === 'POST' && segments[0] === 'api' && segments[1] === 'subplugins' && segments[2] === 'uninstall' && segments.length === 3) {
        if (!subplugins) {
          send(res, 501, { error: 'subplugin_service_unavailable', message: '子插件安装服务不可用' });
          return;
        }
        if (typeof subplugins.uninstall !== 'function') {
          send(res, 501, { error: 'subplugin_uninstall_unavailable', message: '子插件卸载服务不可用' });
          return;
        }
        const body = await readBody(req);
        try {
          send(res, 200, { ok: true, ...(await subplugins.uninstall(body.ids)) });
        } catch (error) {
          send(res, error?.statusCode || 400, { error: 'subplugin_uninstall_failed', message: String(error?.message || error) });
        }
        return;
      }

      if (req.method === 'GET' && segments[0] === 'api' && segments[1] === 'subplugins' && segments[2] === 'install' && segments.length === 4) {
        if (!subplugins) {
          send(res, 501, { error: 'subplugin_service_unavailable', message: '子插件安装服务不可用' });
          return;
        }
        const job = subplugins.job(decodeURIComponent(segments[3]));
        if (!job) send(res, 404, { error: 'subplugin_job_missing', message: '安装任务不存在或已过期' });
        else send(res, 200, { ok: true, job });
        return;
      }

      if (req.method === 'GET' && segments[0] === 'api' && segments[1] === 'models' && segments.length === 2) {
        if (!llm?.listModels) {
          send(res, 501, { error: 'model_service_unavailable' });
          return;
        }
        send(res, 200, await llm.listModels());
        return;
      }
      if (req.method === 'POST' && segments[0] === 'api' && segments[1] === 'models' && segments[2] === 'check' && segments.length === 3) {
        if (typeof llm?.check !== 'function') {
          send(res, 501, { ok: false, error: 'model_check_unavailable', message: '模型检查服务不可用' });
          return;
        }
        const body = await readBody(req);
        try {
          send(res, 200, await llm.check({
            modelSelection: body.modelSelection || null,
            timeoutMs: body.timeoutMs || undefined,
          }));
        } catch (error) {
          send(res, 502, { ok: false, error: 'model_check_failed', message: String(error?.message || error) });
        }
        return;
      }


      if (req.method === 'GET' && segments[0] === 'api' && segments[1] === 'dsh' && segments[2] === 'bundles' && segments.length === 3) {
        if (!dsh?.available()) {
          send(res, 501, { error: 'dsh_plugin_manager_unavailable' });
          return;
        }
        send(res, 200, { items: await dsh.listBundles() });
        return;
      }

      if (req.method === 'GET' && segments[0] === 'api' && segments[1] === 'dsh' && segments[2] === 'bundles' && segments[4] === 'versions' && segments.length === 5) {
        if (!dsh?.available()) {
          send(res, 501, { error: 'dsh_plugin_manager_unavailable' });
          return;
        }
        const name = decodeURIComponent(segments[3]);
        send(res, 200, await dsh.listVersions(name));
        return;
      }

      if (req.method === 'POST' && segments[0] === 'api' && segments[1] === 'dsh' && segments[2] === 'bundles' && segments[3] === 'install' && segments.length === 4) {
        if (!dsh?.available()) {
          send(res, 501, { error: 'dsh_plugin_manager_unavailable' });
          return;
        }
        const body = await readBody(req);
        const result = await dsh.install(body.spec);
        send(res, 200, { ok: true, result });
        return;
      }

      if (req.method === 'POST' && segments[0] === 'api' && segments[1] === 'dsh' && segments[2] === 'bundles' && segments[4] === 'enabled' && segments.length === 5) {
        if (!dsh?.available()) {
          send(res, 501, { error: 'dsh_plugin_manager_unavailable' });
          return;
        }
        const body = await readBody(req);
        const name = decodeURIComponent(segments[3]);
        const result = await dsh.setEnabled(name, Boolean(body.enabled));
        send(res, 200, { ok: true, result });
        return;
      }

      if (req.method === 'POST' && segments[0] === 'api' && segments[1] === 'dsh' && segments[2] === 'bundles' && segments[4] === 'update' && segments.length === 5) {
        if (!dsh?.available()) {
          send(res, 501, { error: 'dsh_plugin_manager_unavailable' });
          return;
        }
        const body = await readBody(req);
        const name = decodeURIComponent(segments[3]);
        const result = await dsh.update(name, body.version);
        send(res, 200, { ok: true, result });
        return;
      }

      if (req.method === 'GET' && segments[0] === 'api' && segments[1] === 'projects' && segments.length === 2) {
        const projects = await registry.list();
        const items = [];
        for (const project of projects) {
          if (!project.stack?.length) {
            const detection = await detectProject(project.path);
            if (detection.manifests.length) {
              Object.assign(project, { kind: detection.kind, type: detection.type, stack: detection.stack, manifests: detection.manifests, manifestVersion: detection.version, packageManager: detection.packageManager });
              await registry.update(project.id, { kind: detection.kind, type: detection.type, stack: detection.stack, manifests: detection.manifests, manifestVersion: detection.version, packageManager: detection.packageManager });
            }
          }
          const snapshots = await readSnapshots(project.path);
          items.push({
            ...project,
            snapshotCount: snapshots.length,
            latestSnapshot: snapshots[0] ? snapshotSummary(snapshots[0]) : null,
          });
        }
        send(res, 200, { items });
        return;
      }

      if (req.method === 'POST' && segments[0] === 'api' && segments[1] === 'projects' && segments.length === 2) {
        const body = await readBody(req);
        if (!body.path) {
          send(res, 400, { error: 'path_required', message: '请求体需要 path（本地项目目录）' });
          return;
        }
        const result = await registry.add({
          projectPath: body.path,
          name: body.name,
          description: body.description,
          projectType: body.projectType,
          tags: body.tags,
          configSource: body.configSource,
        });
        send(res, result.created ? 201 : 200, result);
        return;
      }

      if (segments[0] === 'api' && segments[1] === 'projects' && segments[2]) {
        const project = await registry.get(decodeURIComponent(segments[2]));
        if (!project) {
          send(res, 404, { error: 'project_not_found' });
          return;
        }

        if (req.method === 'PATCH' && segments.length === 4 && segments[3] === 'config') {
          const body = await readBody(req);
          const hasType = Object.prototype.hasOwnProperty.call(body, 'projectType');
          const hasTags = Object.prototype.hasOwnProperty.call(body, 'tags');
          const hasModules = Object.prototype.hasOwnProperty.call(body, 'enabledModules');
          if (!hasType && !hasTags && !hasModules) {
            send(res, 400, { error: 'config_required', message: '请求体至少包含 projectType、tags、enabledModules 之一。' });
            return;
          }
          if (hasType && !PROJECT_TYPES.some((type) => type.id === body.projectType)) {
            send(res, 400, { error: 'invalid_project_type', projectType: body.projectType });
            return;
          }
          if (hasTags && !Array.isArray(body.tags)) {
            send(res, 400, { error: 'invalid_tags', message: 'tags 必须是字符串数组。' });
            return;
          }
          if (hasModules && !Array.isArray(body.enabledModules)) {
            send(res, 400, { error: 'invalid_enabled_modules', message: 'enabledModules 必须是模块 id 数组。' });
            return;
          }
          if (hasModules) {
            const unknown = body.enabledModules.find((id) => !isKnownModule(id));
            if (unknown) {
              send(res, 400, { error: 'unknown_module', module: unknown });
              return;
            }
          }
          const result = await registry.updateConfig(project.id, {
            ...(hasType ? { projectType: body.projectType } : {}),
            ...(hasTags ? { tags: body.tags } : {}),
            ...(hasModules ? { enabledModules: body.enabledModules } : {}),
            configSource: 'manual',
          });
          const snapshots = await readSnapshots(project.path);
          const analyzed = snapshots[0]?.payload?.config?.enabledModules;
          const needsReanalysis = Array.isArray(analyzed)
            ? result.project.enabledModules.filter((id) => !analyzed.includes(id))
            : [];
          send(res, 200, {
            project: result.project,
            needsReanalysis,
            resetModules: result.resetModules,
            truncatedTags: result.truncatedTags,
          });
          return;
        }

        if (req.method === 'GET' && segments.length === 3) {
          const snapshots = await readSnapshots(project.path);
          const git = await gitInfo(project.path).catch(() => null);
          if (typeof project.description === 'string' && /<[a-zA-Z!/]|!\[/.test(project.description)) {
            let repaired = normalizeDescription(project.description);
            if (!repaired) {
              const detection = await detectProject(project.path).catch(() => null);
              repaired = detection?.description || '';
            }
            if (repaired !== project.description) {
              await registry.update(project.id, { description: repaired }).catch(() => null);
              project.description = repaired;
            }
          }
          send(res, 200, {
            ...project,
            git: git?.isRepo ? git : null,
            snapshots: snapshots.map(snapshotSummary),
          });
          return;
        }

        if (req.method === 'DELETE' && segments.length === 3) {
          if (project.analysisStatus === 'running') {
            send(res, 409, { error: 'analysis_running', message: '项目正在分析中，完成或中断后才能移除。' });
            return;
          }
          const body = await readBody(req);
          const requested = body.remove === undefined ? ['.arcvista'] : body.remove;
          if (!Array.isArray(requested)) {
            send(res, 400, { error: 'invalid_remove_target', message: 'remove 必须是产物目录数组。', allowed: [...REMOVABLE_ARTIFACT_DIRS] });
            return;
          }
          const dirs = [...new Set(requested.filter((item) => typeof item === 'string'))];
          const invalid = dirs.filter((dir) => !REMOVABLE_ARTIFACT_DIRS.has(dir));
          if (invalid.length) {
            send(res, 400, { error: 'invalid_remove_target', message: `不支持删除：${invalid.join('、')}`, allowed: [...REMOVABLE_ARTIFACT_DIRS] });
            return;
          }
          const projectRoot = path.resolve(project.path);
          if (projectRoot === path.parse(projectRoot).root) {
            send(res, 400, { error: 'invalid_project_path', message: '项目路径不安全，已停止移除。' });
            return;
          }
          const removedArtifacts = [];
          const missingArtifacts = [];
          try {
            for (const dir of dirs) {
              const target = path.join(projectRoot, dir);
              if (path.dirname(target) !== projectRoot || path.basename(target) !== dir) {
                throw new Error(`产物路径不安全：${dir}`);
              }
              const info = await lstat(target).catch(() => null);
              if (!info) {
                missingArtifacts.push(dir);
                continue;
              }
              if (info.isSymbolicLink()) await unlink(target);
              else await rm(target, { recursive: true, force: true });
              removedArtifacts.push(dir);
            }
          } catch (error) {
            send(res, 500, { error: 'artifact_remove_failed', message: `删除项目产物失败：${String(error?.message || error)}` });
            return;
          }
          const removed = await registry.remove(project.id);
          send(res, removed ? 200 : 404, {
            removed,
            artifactsRemoved: removedArtifacts.length > 0,
            removedArtifacts,
            missingArtifacts,
          });
          return;
        }

        // --- Business process module -------------------------------------
        if (segments[3] === 'process' && segments.length >= 4) {
          const store = new ProcessStore(project.path);
          const processOptions = (body = {}) => ({
            generator: body.generator === 'model' ? 'model' : 'archify',
            contextMode: body.contextMode === 'sources' ? 'sources' : 'facts',
            customPrompt: typeof body.customPrompt === 'string' ? body.customPrompt : '',
            modelSelection: body.modelSelection || null,
            maxTokens: tokenLimit(body.maxTokens),
            modelTimeoutMs: timeoutLimit(body.modelTimeoutMs),
          });
          try {
            if (req.method === 'GET' && segments.length === 4) {
              const index = await store.list();
              send(res, 200, {
                ok: true,
                enabled: Array.isArray(project.enabledModules) ? project.enabledModules.includes('process') : true,
                stages: PROCESS_STAGES,
                nodeTypes: NODE_TYPES,
                edgeKinds: EDGE_KINDS,
                requirementKinds: REQUIREMENT_KINDS,
                identify: await getIdentifyState(project, store),
                candidates: index.candidates,
                businesses: index.businesses,
              });
              return;
            }

            if (segments[4] === 'identify' && segments.length === 5) {
              if (req.method === 'POST') {
                const body = await readBody(req);
                const result = startIdentifyJob({
                  project,
                  store,
                  llm,
                  options: {
                    modelSelection: body.modelSelection || null,
                    maxTokens: tokenLimit(body.maxTokens),
                    modelTimeoutMs: timeoutLimit(body.modelTimeoutMs),
                  },
                });
                send(res, result.started ? 202 : 200, { ok: true, ...result });
                return;
              }
              if (req.method === 'GET') {
                send(res, 200, { ok: true, job: await getIdentifyState(project, store) });
                return;
              }
            }

            if (segments[4] === 'candidates' && segments[5] && segments[6] === 'adopt' && req.method === 'POST') {
              const body = await readBody(req);
              const business = await store.adoptCandidate(decodeURIComponent(segments[5]), {
                name: body.name,
                summary: body.summary,
                domainPaths: body.domainPaths,
              });
              const job = body.generate === false
                ? null
                : startFlowJob({ project, store, businessId: business.id, llm, options: processOptions(body) }).job;
              send(res, 201, { ok: true, business, layout: layoutGraph(business.graph), job });
              return;
            }

            if (segments[4] === 'candidates' && segments[5] && segments[6] === 'dismiss' && req.method === 'POST') {
              send(res, 200, { ok: true, candidate: await store.dismissCandidate(decodeURIComponent(segments[5])) });
              return;
            }

            if (segments[4] === 'businesses') {
              if (req.method === 'POST' && segments.length === 5) {
                const body = await readBody(req);
                const business = await store.add({
                  name: body.name,
                  summary: body.summary,
                  domainPaths: body.domainPaths,
                  source: 'manual',
                });
                const job = body.generate === false
                  ? null
                  : startFlowJob({ project, store, businessId: business.id, llm, options: processOptions(body) }).job;
                send(res, 201, { ok: true, business, layout: layoutGraph(business.graph), job });
                return;
              }

              if (segments[5]) {
                const businessId = decodeURIComponent(segments[5]);
                const current = await store.read(businessId);
                if (!current) {
                  send(res, 404, { ok: false, error: 'business_not_found', message: '业务不存在。' });
                  return;
                }

                if (req.method === 'GET' && segments.length === 6) {
                  send(res, 200, {
                    ok: true,
                    business: current,
                    layout: layoutGraph(current.graph),
                    generation: await getFlowState(project, store, businessId),
                  });
                  return;
                }

                if (req.method === 'PATCH' && segments.length === 6) {
                  const body = await readBody(req);
                  const business = await store.update(businessId, body);
                  send(res, 200, { ok: true, business, layout: layoutGraph(business.graph) });
                  return;
                }

                if (req.method === 'DELETE' && segments.length === 6) {
                  clearFlowJob(project.id, businessId);
                  const removed = await store.remove(businessId);
                  // The Archify artifact owns its whole directory; deleting the
                  // business must not leave a 1MB flow.html orphan behind.
                  let artifactRemoved = false;
                  if (removed) {
                    const dir = path.join(project.path, '.arcvista', 'process', 'archify', businessId);
                    artifactRemoved = await rm(dir, { recursive: true, force: true }).then(() => true).catch(() => false);
                  }
                  send(res, removed ? 200 : 404, { ok: removed, removed, artifactRemoved });
                  return;
                }

                if (segments[6] === 'graph' && req.method === 'PUT' && segments.length === 7) {
                  if (isFlowRunning(project.id, businessId)) {
                    send(res, 409, { ok: false, error: 'generating', message: '流程图正在生成，完成后才能编辑。' });
                    return;
                  }
                  const body = await readBody(req);
                  const business = await store.saveGraph(businessId, {
                    nodes: body.nodes,
                    edges: body.edges,
                    ...(Object.prototype.hasOwnProperty.call(body, 'orphanRequirements') ? { orphanRequirements: body.orphanRequirements } : {}),
                  });
                  let rendered = null;
                  if (business.flow?.artifact) {
                    try {
                      rendered = await renderArtifactFromGraph({ project, business });
                    } catch (error) {
                      rendered = { ok: false, error: String(error?.message || error) };
                    }
                  }
                  send(res, 200, { ok: true, business, layout: layoutGraph(business.graph), rendered });
                  return;
                }

                if (segments[6] === 'diagram' && req.method === 'GET' && segments.length === 7) {
                  const diagram = await readProcessDiagram(project, current);
                  send(res, 200, { ok: true, diagram });
                  return;
                }

                if (segments[6] === 'artifact' && req.method === 'GET' && segments.length === 7) {
                  const artifact = current.flow?.artifact;
                  if (!artifact) {
                    send(res, 404, { ok: false, error: 'artifact_missing', message: '这个业务还没有 Archify 产物。' });
                    return;
                  }
                  const root = path.resolve(project.path);
                  const file = path.join(root, artifact);
                  if (file !== root && !file.startsWith(`${root}${path.sep}`)) {
                    send(res, 400, { ok: false, error: 'invalid_artifact', message: '产物路径不安全。' });
                    return;
                  }
                  try {
                    const html = await readFile(file);
                    res.writeHead(200, {
                      'content-type': 'text/html; charset=utf-8',
                      'cache-control': 'no-store',
                      'x-content-type-options': 'nosniff',
                      'referrer-policy': 'no-referrer',
                    });
                    res.end(html);
                  } catch {
                    send(res, 404, { ok: false, error: 'artifact_missing', message: '产物文件不存在，请重新生成。' });
                  }
                  return;
                }

                if (segments[6] === 'open' && req.method === 'POST' && segments.length === 7) {
                  const artifact = current.flow?.artifact;
                  if (!artifact) {
                    send(res, 404, { ok: false, error: 'artifact_missing', message: '这个业务还没有 Archify 生成的 HTML。' });
                    return;
                  }
                  const root = path.resolve(project.path);
                  const file = path.join(root, artifact);
                  if (file !== root && !file.startsWith(`${root}${path.sep}`)) {
                    send(res, 400, { ok: false, error: 'invalid_artifact', message: '产物路径不安全。' });
                    return;
                  }
                  const opened = await openExternal(file);
                  send(res, opened ? 200 : 500, { ok: opened, path: file });
                  return;
                }

                if (segments[6] === 'generate' && segments.length === 7) {
                  if (req.method === 'GET') {
                    send(res, 200, { ok: true, job: await getFlowState(project, store, businessId) });
                    return;
                  }
                  if (req.method === 'POST') {
                    if (isFlowRunning(project.id, businessId)) {
                      send(res, 409, { ok: false, error: 'generating', message: '流程图正在生成中，请等待完成。' });
                      return;
                    }
                    const body = await readBody(req);
                    const wantedGenerator = body.generator === 'model' ? 'model' : 'archify';
                    if (wantedGenerator === 'archify') {
                      try {
                        resolveArchifyCli();
                      } catch (error) {
                        send(res, 412, {
                          ok: false,
                          error: 'archify_missing',
                          message: String(error?.message || '未安装 Archify 子插件，无法生成流程图。请在「插件」里安装并启用 archify 后重试。'),
                        });
                        return;
                      }
                    }
                    const result = startFlowJob({
                      project,
                      store,
                      businessId,
                      llm,
                      options: processOptions(body),
                    });
                    send(res, result.started ? 202 : 200, { ok: true, ...result });
                    return;
                  }
                }
              }
            }

            send(res, 404, { ok: false, error: 'not_found', message: '未知的业务流程接口。' });
          } catch (error) {
            send(res, error?.statusCode || 500, {
              ok: false,
              error: error?.code || 'process_failed',
              message: String(error?.message || error),
            });
          }
          return;
        }


        // --- Branch impact analysis module ------------------------------
        if (segments[3] === 'impact') {
          const enabled = Array.isArray(project.enabledModules)
            ? project.enabledModules.includes('impact')
            : true;
          if (req.method === 'GET' && segments.length === 4) {
            let repo = { isRepo: false, branches: [], currentBranch: null };
            let repoError = null;
            try {
              repo = await listImpactBranches(project.path);
            } catch (error) {
              repoError = { code: error?.code || 'git_failed', message: String(error?.message || error) };
            }
            const baseRef = url.searchParams.get('base') || '';
            const headRef = url.searchParams.get('head') || '';
            let graph = { commits: [], total: 0, truncated: false, maxLane: 0 };
            let graphError = null;
            if (repo.isRepo) {
              try {
                const result = await listImpactGraph(project.path);
                graph = {
                  commits: result.commits || [],
                  total: result.total || 0,
                  truncated: Boolean(result.truncated),
                  maxLane: result.maxLane || 0,
                  currentBranch: result.currentBranch || null,
                };
              } catch (error) {
                graphError = { code: error?.code || 'git_failed', message: String(error?.message || error) };
              }
            }
            let report = null;
            if (repo.isRepo && baseRef && headRef) {
              report = await readImpactReport(project.path, { base: baseRef, head: headRef });
            } else if (repo.isRepo) {
              report = await readImpactReport(project.path);
            }
            send(res, 200, {
              ok: true,
              enabled,
              repo: { isRepo: repo.isRepo },
              branches: repo.branches || [],
              currentBranch: repo.currentBranch || null,
              repoError,
              graph,
              graphError,
              job: impactJobView(project.id),
              report,
            });
            return;
          }

          if (req.method === 'GET' && segments[4] === 'job' && segments.length === 5) {
            send(res, 200, { ok: true, job: impactJobView(project.id) });
            return;
          }

          if (req.method === 'POST' && segments[4] === 'analyze' && segments.length === 5) {
            const body = await readBody(req);
            try {
              const result = startImpactJob({
                project,
                base: body.base,
                head: body.head,
                llm,
                options: {
                  modelSelection: body.modelSelection || null,
                  maxTokens: tokenLimit(body.maxTokens),
                  modelTimeoutMs: timeoutLimit(body.modelTimeoutMs),
                },
              });
              send(res, 202, { ok: true, ...result });
            } catch (error) {
              send(res, error?.code === 'running' ? 409 : 400, {
                ok: false,
                error: error?.code || 'impact_failed',
                message: String(error?.message || error),
              });
            }
            return;
          }

          send(res, 404, { ok: false, error: 'not_found', message: '未知的影响分析接口。' });
          return;
        }

        if (segments[3] === 'analyze' && req.method === 'POST' && segments.length === 4) {
          if (project.analysisStatus === 'running') {
            send(res, 409, { error: 'analysis_running', message: '项目正在分析中，请等待当前分析完成。' });
            return;
          }
          const body = await readBody(req);
          const background = body.background === true || url.searchParams.get('background') === '1';
          if (background) {
            const startedAt = new Date().toISOString();
            await registry.update(project.id, {
              analysisStatus: 'running', analysisProgress: 5, analysisStage: '准备扫描',
              analysisStartedAt: startedAt, analysisError: null,
            });
            send(res, 202, { started: true, status: 'running', progress: 5, stage: '准备扫描', project: { ...project, analysisStatus: 'running', analysisProgress: 5, analysisStage: '准备扫描', analysisStartedAt: startedAt } });
            setImmediate(async () => {
              try {
                const result = await analyzeProject({
                  project,
                  registry,
                  llm,
                  useModel: body.useModel !== false,
                  commit: body.commit === true,
                  modelSelection: body.modelSelection || null,
                  modelMaxTokens: tokenLimit(body.maxTokens),
                  modelTimeoutMs: timeoutLimit(body.modelTimeoutMs),
                  onProgress: async ({ stage, progress }) => {
                    await registry.update(project.id, { analysisStage: stage, analysisProgress: progress });
                  },
                });
                await registry.update(project.id, {
                  analysisStatus: 'idle', analysisProgress: 100, analysisStage: '完成', analysisError: null,
                  latestVersion: result.snapshot?.version || project.latestVersion,
                  lastAnalyzedAt: result.snapshot?.createdAt || new Date().toISOString(),
                });
              } catch (error) {
                await registry.update(project.id, {
                  analysisStatus: 'error', analysisStage: '失败', analysisError: String(error?.message || error),
                });
              }
            });
            return;
          }
          const result = await analyzeProject({
            project,
            registry,
            llm,
            useModel: body.useModel !== false,
            commit: body.commit === true,
            modelSelection: body.modelSelection || null,
            modelMaxTokens: tokenLimit(body.maxTokens),
            modelTimeoutMs: timeoutLimit(body.modelTimeoutMs),
          });
          send(res, 200, {
            project: result.project,
            snapshot: snapshotSummary(result.snapshot),
            model: result.model,
            artifactCommit: result.artifactCommit,
            artifacts: result.artifacts,
            risks: result.scan.risks,
            warnings: result.scan.scan.truncated ? ['扫描达到文件上限，结果可能不完整'] : [],
          });
          return;
        }

        if (segments[3] === 'archify' && segments.length === 4 && (req.method === 'GET' || req.method === 'POST')) {
          const snapshots = await readSnapshots(project.path);
          const body = req.method === 'POST' ? await readBody(req) : {};
          const requested = body.version || url.searchParams.get('version');
          const snapshot = requested ? snapshots.find((item) => item.version === normalizeVersion(requested)) : snapshots[0];
          if (!snapshot) {
            send(res, 404, { error: 'snapshot_required' });
            return;
          }
          let started = null;
          if (req.method === 'POST') {
            const modelSelection = body.modelSelection?.provider && body.modelSelection?.model ? body.modelSelection : null;
            try {
              started = await startArchitectureJob({
                project,
                snapshot,
                llm,
                modelSelection,
                options: {
                  version: snapshot.version,
                  contextMode: body.contextMode === 'sources' ? 'sources' : 'default',
                  customPrompt: typeof body.customPrompt === 'string' ? body.customPrompt.slice(0, 4000) : '',
                  maxTokens: tokenLimit(body.maxTokens),
                  modelTimeoutMs: timeoutLimit(body.modelTimeoutMs),
                },
              });
            } catch (error) {
              send(res, 500, { error: 'architecture_start_failed', message: String(error?.message || error) });
              return;
            }
          }
          const artifact = await readArchifyArtifact(project, { version: snapshot.version });
          const merged = started?.started && (artifact.status === 'missing' || !artifact.status)
            ? { ...artifact, ...started.status, available: false, path: artifact.path, directory: artifact.directory }
            : artifact;
          send(res, 200, { ...merged, version: snapshot.version, ...(started ? { started: started.started, jobKey: started.key || null } : {}) });
          return;
        }

        if (segments[3] === 'archify' && segments[4] === 'drilldowns' && segments.length === 5 && req.method === 'GET') {
          const snapshots = await readSnapshots(project.path);
          const requested = url.searchParams.get('version');
          const snapshot = requested ? snapshots.find((item) => item.version === normalizeVersion(requested)) : snapshots[0];
          if (!snapshot) {
            send(res, 404, { error: 'snapshot_required' });
            return;
          }
          const items = await listDrilldownStatuses(project, snapshot.version);
          send(res, 200, { version: snapshot.version, items });
          return;
        }

        if (segments[3] === 'archify' && segments[4] === 'drilldown' && segments[5] === 'prompt' && segments.length === 6 && req.method === 'GET') {
          const snapshots = await readSnapshots(project.path);
          const requested = url.searchParams.get('version');
          const snapshot = requested ? snapshots.find((item) => item.version === normalizeVersion(requested)) : snapshots[0];
          if (!snapshot) {
            send(res, 404, { error: 'snapshot_required' });
            return;
          }
          const nodeId = String(url.searchParams.get('node') || '').trim();
          if (!nodeId) {
            send(res, 400, { error: 'nodeId_required' });
            return;
          }
          const nodePath = parseNodePath(url.searchParams.get('path'));
          const parent = nodePath.length
            ? await readDrilldownArtifact(project, snapshot.version, nodePath[nodePath.length - 1], nodePath.slice(0, -1)).catch(() => null)
            : await readArchifyArtifact(project, { version: snapshot.version }).catch(() => null);
          if (!parent?.available) {
            send(res, 404, { error: 'parent_artifact_unavailable', message: '上游架构图尚未生成，无法读取下钻提示词。' });
            return;
          }
          const paths = drilldownArtifactPaths(project, snapshot.version, nodeId, nodePath);
          let stored = null;
          try { stored = JSON.parse(await readFile(paths.prompt, 'utf8')); } catch { stored = null; }
          const contextMode = url.searchParams.get('contextMode') === 'sources' || (url.searchParams.get('contextMode') !== 'default' && stored?.contextMode === 'sources') ? 'sources' : 'default';
          let context;
          try {
            context = await buildDrilldownContext({
              project,
              snapshot,
              artifact: parent,
              nodeId,
              options: { contextMode },
            });
          } catch (error) {
            send(res, 404, { error: 'node_not_found', message: String(error?.message || error) });
            return;
          }
          const customPrompt = typeof stored?.customPrompt === 'string' ? stored.customPrompt : '';
          const prompt = await buildArchifyAuthoringPrompt({
            project,
            context,
            kind: 'drilldown',
            node: context.node,
            customPrompt,
          });
          send(res, 200, {
            version: snapshot.version,
            nodeId,
            nodePath,
            node: context.node,
            stats: context.stats,
            system: prompt.system,
            user: prompt.user,
            customPrompt,
            contextMode,
            updatedAt: stored?.updatedAt || null,
          });
          return;
        }

        if (segments[3] === 'archify' && segments[4] === 'drilldown' && segments.length === 5 && (req.method === 'GET' || req.method === 'POST')) {
          const snapshots = await readSnapshots(project.path);
          const body = req.method === 'POST' ? await readBody(req) : {};
          const requested = body.version || url.searchParams.get('version');
          const snapshot = requested ? snapshots.find((item) => item.version === normalizeVersion(requested)) : snapshots[0];
          if (!snapshot) {
            send(res, 404, { error: 'snapshot_required' });
            return;
          }
          const nodeId = String(body.nodeId || url.searchParams.get('node') || '').trim();
          if (!nodeId) {
            send(res, 400, { error: 'nodeId_required' });
            return;
          }
          const nodePath = parseNodePath(body.nodePath ?? url.searchParams.get('path'));
          let started = null;
          if (req.method === 'POST') {
            const modelSelection = body.modelSelection?.provider && body.modelSelection?.model ? body.modelSelection : null;
            const contextMode = body.contextMode === 'sources' ? 'sources' : 'default';
            const customPrompt = typeof body.customPrompt === 'string' ? body.customPrompt.slice(0, 4000) : '';
            const parent = nodePath.length
              ? await readDrilldownArtifact(project, snapshot.version, nodePath[nodePath.length - 1], nodePath.slice(0, -1)).catch(() => null)
              : await readArchifyArtifact(project, { version: snapshot.version }).catch(() => null);
            const targetNode = (parent?.nodes || []).find((node) => node.id === nodeId) || null;
            if (!targetNode) {
              send(res, 404, { error: 'node_not_found', message: '架构图中没有这个节点。' });
              return;
            }
            if (targetNode.kind === 'external' && !customPrompt.trim()) {
              send(res, 400, {
                error: 'external_context_required',
                message: '外部系统没有本地源码，请先在提示词中补充上下文或分析要求，再开始下钻。',
              });
              return;
            }
            const paths = drilldownArtifactPaths(project, snapshot.version, nodeId, nodePath);
            try {
              await mkdir(path.dirname(paths.prompt), { recursive: true });
              await writeFile(paths.prompt, `${JSON.stringify({ customPrompt, contextMode, updatedAt: new Date().toISOString() }, null, 2)}\n`, 'utf8');
            } catch { /* best effort: the prompt is still passed to this run */ }
            try {
              started = await startDrilldownJob({
                project,
                snapshot,
                llm,
                modelSelection,
                nodeId,
                nodePath,
                options: {
                  version: snapshot.version,
                  contextMode,
                  customPrompt,
                  modelTimeoutMs: timeoutLimit(body.modelTimeoutMs),
                  maxTokens: tokenLimit(body.maxTokens),
                },
              });
            } catch (error) {
              send(res, 500, { error: 'drilldown_start_failed', message: String(error?.message || error) });
              return;
            }
          }
          const drill = await readDrilldownArtifact(project, snapshot.version, nodeId, nodePath);
          const merged = started?.started && (drill.status === 'missing' || !drill.status)
            ? { ...drill, ...started.status, available: false, path: drill.path, directory: drill.directory }
            : drill;
          send(res, 200, { ...merged, version: snapshot.version, nodeId, nodePath, ...(started ? { started: started.started, jobKey: started.key || null } : {}) });
          return;
        }

        if (segments[3] === 'portrait' && req.method === 'GET' && segments.length === 4) {
          const snapshots = await readSnapshots(project.path);
          const requested = url.searchParams.get('version');
          const snapshot = requested ? snapshots.find((item) => item.version === normalizeVersion(requested)) : snapshots[0];
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
          if (!snapshot) {
            res.end('<!doctype html><meta charset="utf-8"><style>body{background:#131710;color:#ece7d9;font:14px/1.6 system-ui;padding:32px}h2{font-family:serif;font-weight:400}</style><h2>还没有快照</h2><p>先完成一次分析，再生成系统架构图。</p>');
            return;
          }
          const artifact = await readArchifyArtifact(project, { version: snapshot.version });
          if (artifact.available) {
            res.end(await readFile(artifact.path, 'utf8'));
            return;
          }
          const escape = (value) => String(value || '').replace(/[<>&]/g, (char) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[char]));
          res.end(`<!doctype html><meta charset="utf-8"><style>body{background:#131710;color:#ece7d9;font:14px/1.6 system-ui;padding:32px}h2{font-family:serif;font-weight:400}pre{white-space:pre-wrap;color:#e2664a}</style><meta http-equiv="refresh" content="${artifact.status === 'running' || artifact.status === 'queued' ? 3 : 30}"><h2>${escape(snapshot.version)} 的系统架构图${artifact.status === 'running' || artifact.status === 'queued' ? '生成中' : '未生成'}</h2><p>状态：${escape(artifact.status || 'missing')}${artifact.stageLabel ? ` · ${escape(artifact.stageLabel)}` : ''}</p>${artifact.error ? `<pre>${escape(artifact.error)}</pre>` : ''}<p>此页面每 3 秒自动刷新。</p>`);
          return;
        }

        if (segments[3] === 'diff' && req.method === 'GET' && segments.length === 4) {
          const fromVersion = url.searchParams.get('from');
          const toVersion = url.searchParams.get('to');
          if (!fromVersion || !toVersion) {
            send(res, 400, { error: 'from_and_to_required' });
            return;
          }
          const from = await readSnapshot(project.path, fromVersion);
          const to = await readSnapshot(project.path, toVersion);
          if (!from || !to) {
            send(res, 404, { error: 'snapshot_not_found' });
            return;
          }
          send(res, 200, diffSnapshots(from, to));
          return;
        }

        if (segments[3] === 'compare-reports' && req.method === 'GET' && segments.length === 4) {
          send(res, 200, { items: await listCompareReports(project.path) });
          return;
        }

        if (segments[3] === 'compare-report' && segments.length === 4 && (req.method === 'GET' || req.method === 'POST')) {
          const body = req.method === 'POST' ? await readBody(req) : {};
          const fromVersion = req.method === 'POST' ? body.from : url.searchParams.get('from');
          const toVersion = req.method === 'POST' ? body.to : url.searchParams.get('to');
          if (!fromVersion || !toVersion) {
            send(res, 400, { error: 'from_and_to_required', message: '需要 from 和 to 版本。' });
            return;
          }
          if (fromVersion === toVersion) {
            send(res, 400, { error: 'same_version', message: '请选择两个不同的快照。' });
            return;
          }
          const from = await readSnapshot(project.path, fromVersion);
          const to = await readSnapshot(project.path, toVersion);
          if (!from || !to) {
            send(res, 404, { error: 'snapshot_not_found' });
            return;
          }
          const cached = await readCompareReport(project.path, from.version, to.version);
          if (req.method === 'GET') {
            if (!cached) {
              send(res, 404, { error: 'compare_report_not_found' });
              return;
            }
            send(res, 200, { ...cached, cached: true });
            return;
          }
          if (cached && body.force !== true) {
            send(res, 200, { ...cached, cached: true });
            return;
          }
          try {
            const diff = diffSnapshots(from, to);
            const generated = await generateCompareReport({
              llm,
              project,
              from,
              to,
              diff,
              options: {
                modelSelection: body.modelSelection,
                maxTokens: tokenLimit(body.maxTokens),
                timeoutMs: timeoutLimit(body.modelTimeoutMs),
              },
            });
            await saveCompareReport(project.path, generated);
            send(res, 200, { ...generated, cached: false });
          } catch (error) {
            send(res, 502, { error: 'compare_report_failed', message: String(error?.message || error) });
          }
          return;
        }

        if (segments[3] === 'artifacts' && segments[4] === 'open' && req.method === 'POST' && segments.length === 5) {
          const body = await readBody(req);
          if (!body.version) {
            send(res, 400, { error: 'version_required', message: '需要快照版本。' });
            return;
          }
          const artifact = await readArchifyArtifact(project, { version: body.version });
          if (!artifact?.available || !artifact.path) {
            send(res, 404, { error: 'artifact_not_found', message: '当前版本还没有可打开的架构产物。' });
            return;
          }
          const opened = await openExternal(artifact.path);
          if (!opened) {
            send(res, 500, { error: 'open_failed', message: '系统浏览器打开失败。' });
            return;
          }
          send(res, 200, { ok: true, path: artifact.path });
          return;
        }

        if (segments[3] === 'graphify' && segments[4] === 'graph' && req.method === 'GET' && segments.length === 5) {
          const file = path.join(project.path, 'graphify-out', 'graph.json');
          try {
            const raw = JSON.parse(await readFile(file, 'utf8'));
            const allNodes = Array.isArray(raw.nodes) ? raw.nodes : [];
            const allEdges = Array.isArray(raw.edges) ? raw.edges : [];
            const maxNodes = Math.max(100, Math.min(1200, Number(url.searchParams.get('maxNodes')) || 800));
            let nodes = allNodes;
            let edges = allEdges;
            let truncated = false;
            if (allNodes.length > maxNodes) {
              const degree = new Map();
              for (const edge of allEdges) {
                degree.set(edge.source, (degree.get(edge.source) || 0) + 1);
                degree.set(edge.target, (degree.get(edge.target) || 0) + 1);
              }
              const keep = new Set([...allNodes]
                .sort((a, b) => (degree.get(b.key) || 0) - (degree.get(a.key) || 0))
                .slice(0, maxNodes)
                .map((node) => node.key));
              nodes = allNodes.filter((node) => keep.has(node.key));
              edges = allEdges.filter((edge) => keep.has(edge.source) && keep.has(edge.target));
              truncated = true;
            }
            send(res, 200, {
              nodes,
              edges,
              options: raw.options || null,
              attributes: raw.attributes || null,
              total: { nodes: allNodes.length, edges: allEdges.length },
              returned: { nodes: nodes.length, edges: edges.length },
              truncated,
              maxNodes,
            });
          } catch (error) {
            if (error?.code === 'ENOENT') send(res, 404, { error: 'graphify_graph_missing', message: '还没有 graphify-out/graph.json。' });
            else send(res, 500, { error: 'graphify_graph_failed', message: String(error?.message || error) });
          }
          return;
        }

        if (segments[3] === 'graphify' && segments[4] === 'open' && req.method === 'POST' && segments.length === 5) {
          const file = path.join(project.path, 'graphify-out', 'graph.html');
          try {
            const info = await stat(file);
            if (!info.isFile()) throw Object.assign(new Error('not a file'), { code: 'ENOENT' });
            const opened = await openExternal(file);
            if (!opened) {
              send(res, 500, { error: 'open_failed', message: '系统浏览器打开失败。' });
              return;
            }
            send(res, 200, { ok: true, path: file });
          } catch (error) {
            if (error?.code === 'ENOENT') send(res, 404, { error: 'graphify_html_missing', message: '还没有 graphify-out/graph.html。' });
            else send(res, 500, { error: 'graphify_open_failed', message: String(error?.message || error) });
          }
          return;
        }

        if (segments[3] === 'graphify' && segments[4] === 'report' && req.method === 'GET' && segments.length === 5) {
          const file = path.join(project.path, 'graphify-out', 'GRAPH_REPORT.md');
          try {
            const [text, info] = await Promise.all([readFile(file, 'utf8'), stat(file)]);
            send(res, 200, { text, path: file, updatedAt: info.mtime.toISOString() });
          } catch (error) {
            if (error?.code === 'ENOENT') send(res, 404, { error: 'graphify_report_missing', message: '还没有 graphify-out/GRAPH_REPORT.md。' });
            else send(res, 500, { error: 'graphify_report_failed', message: String(error?.message || error) });
          }
          return;
        }

        if (segments[3] === 'codegraph' && segments.length === 4 && (req.method === 'GET' || req.method === 'POST')) {
          if (Array.isArray(project.enabledModules) && !project.enabledModules.includes('codegraph')) {
            send(res, 409, { error: 'module_disabled', module: 'codegraph', message: '代码图谱模块已关闭，请先在模块管理中启用。' });
            return;
          }
          if (req.method === 'GET') {
            const state = await getCodeGraphState(project);
            send(res, 200, { ok: true, ...state });
            return;
          }
          const body = await readBody(req);
          const modelSelection = body.modelSelection?.provider && body.modelSelection?.model ? body.modelSelection : null;
          try {
            const started = startCodeGraphJob({
              project,
              llm,
              modelSelection,
              maxTokens: tokenLimit(body.maxTokens),
              modelTimeoutMs: timeoutLimit(body.modelTimeoutMs),
            });
            send(res, 200, { ok: true, ...started });
          } catch (error) {
            send(res, 502, { ok: false, error: 'codegraph_index_failed', message: String(error?.message || error) });
          }
          return;
        }

        if (segments[3] === 'snapshots' && req.method === 'GET' && segments.length === 4) {
          const snapshots = await readSnapshots(project.path);
          send(res, 200, { items: snapshots.map(snapshotSummary) });
          return;
        }

        if (segments[3] === 'snapshots' && req.method === 'GET' && segments[4]) {
          const snapshot = await readSnapshot(project.path, decodeURIComponent(segments[4]));
          if (!snapshot) {
            send(res, 404, { error: 'snapshot_not_found' });
            return;
          }
          if (snapshot.payload?.endpoints?.length) {
            try {
              const endpoints = await enrichEndpoints(project.path, snapshot.payload.endpoints);
              snapshot.payload = { ...snapshot.payload, endpoints };
            } catch {
              // Keep the raw snapshot when the optional source scan fails.
            }
          }
          send(res, 200, snapshot);
          return;
        }

        const isWorkflowRoute = segments[3] === 'workflow' && req.method === 'GET';

        if (isWorkflowRoute && segments.length === 4) {
          let catalog;
          try {
            catalog = await workflowCatalog(project, { refresh: url.searchParams.get('refresh') === '1' });
          } catch (error) {
            send(res, 500, { ok: false, error: 'workflow_scan_failed', message: String(error?.message || error) });
            return;
          }
          const guide = await readWorkflowGuide();
          send(res, 200, {
            ok: true,
            generatedAt: catalog.generatedAt,
            catalog,
            guide: { available: guide.available, updatedAt: guide.updatedAt },
          });
          return;
        }

        if (isWorkflowRoute && segments[4] === 'change' && segments.length === 5) {
          const changeId = url.searchParams.get('id');
          if (!changeId) {
            send(res, 400, { ok: false, error: 'id_required', message: '缺少 change id' });
            return;
          }
          const detail = await readWorkflowDetail(project.path, changeId, { projectId: project.id });
          if (!detail) {
            send(res, 404, { ok: false, error: 'workflow_change_not_found', message: '没有找到该 change' });
            return;
          }
          send(res, 200, { ok: true, ...detail });
          return;
        }

        if (isWorkflowRoute && segments[4] === 'guide' && segments.length === 5) {
          const guide = await readWorkflowGuide();
          send(res, 200, {
            ok: true,
            markdown: guide.markdown,
            assetsBase: `/arcvista/api/projects/${encodeURIComponent(project.id)}/workflow/assets`,
            available: guide.available,
            updatedAt: guide.updatedAt,
          });
          return;
        }

        if (isWorkflowRoute && segments[4] === 'assets' && segments[5] && segments.length === 6) {
          let file = '';
          try { file = decodeURIComponent(segments[5]); } catch { /* invalid escape -> reject */ }
          if (!WORKFLOW_ASSET_NAME.test(file)) {
            send(res, 404, { ok: false, error: 'workflow_asset_not_found' });
            return;
          }
          const target = path.join(WORKFLOW_ASSETS_DIR, file);
          const info = await statTarget(WORKFLOW_ASSETS_DIR, target);
          if (info.problem || !info.isFile) {
            send(res, 404, { ok: false, error: 'workflow_asset_not_found' });
            return;
          }
          const extension = path.extname(file).slice(1);
          const content = await readFile(info.real);
          res.writeHead(200, {
            'content-type': WORKFLOW_ASSET_TYPES[extension] || 'application/octet-stream',
            'cache-control': 'public, max-age=300',
            'content-length': content.length,
          });
          res.end(content);
          return;
        }

        if (segments[3] === 'sync' && req.method === 'POST' && segments.length === 4) {
          const body = await readBody(req);
          const snapshots = await readSnapshots(project.path);
          if (!snapshots.length) {
            send(res, 409, { error: 'snapshot_required', message: '先分析一次，再同步' });
            return;
          }
          const snapshot = body.version
            ? snapshots.find((item) => item.version === body.version)
            : snapshots[0];
          if (!snapshot) {
            send(res, 404, { error: 'snapshot_not_found' });
            return;
          }
          const warnings = [];
          let workflow = null;
          try {
            const catalog = await scanWorkflows(project.path, { projectId: project.id });
            workflow = workflowSyncSummary(catalog);
          } catch (error) {
            workflow = workflowSyncSummary(snapshot.payload?.workflow);
            warnings.push(`工作流扫描失败，已使用快照摘要：${String(error?.message || error)}`);
          }
          // Business processes are edited outside the snapshot, so re-read them
          // at sync time; the platform then sees edits without a re-analysis.
          let processPayload = snapshot.payload?.process || null;
          try {
            const processEnabled = Array.isArray(project.enabledModules) ? project.enabledModules.includes('process') : true;
            if (processEnabled) processPayload = await new ProcessStore(project.path).payload();
          } catch (error) {
            warnings.push(`业务流程读取失败，已使用快照摘要：${String(error?.message || error)}`);
          }
          try {
            const safeProject = {
              slug: project.id,
              name: project.name,
              kind: project.kind,
              status: project.status,
              ownerName: snapshot.payload?.git?.author || project.ownerName || '',
              stack: snapshot.payload?.frameworks || [],
              projectType: project.projectType || null,
              tags: project.tags || [],
              enabledModules: project.enabledModules || [],
            };
            const safeSnapshot = {
              ...snapshot,
              payload: {
                ...snapshot.payload,
                // Never leak local artifact paths, warnings, workspace/children
                // or verification details through the snapshot payload.
                workflow: workflowSyncSummary(snapshot.payload?.workflow),
                // The platform no longer reads the legacy comet snapshot; keep
                // only detection and counts, never changes/docs/location paths.
                comet: snapshot.payload?.comet ? {
                  detected: Boolean(snapshot.payload.comet.detected),
                  counts: snapshot.payload.comet.counts || null,
                } : null,
                process: processPayload,
                readme: null,
                git: snapshot.payload?.git?.isRepo ? {
                  isRepo: true,
                  commit: snapshot.payload.git.commit,
                  branch: snapshot.payload.git.branch,
                  dirty: snapshot.payload.git.dirty,
                  author: snapshot.payload.git.author || null,
                } : null,
              },
            };
            const result = await syncSnapshot({
              project: safeProject,
              snapshot: safeSnapshot,
              platformUrl: body.platformUrl,
              token: body.token || process.env.ARCVISTA_PLATFORM_TOKEN,
              workflow,
            });
            if (registry) {
              await registry.update(project.id, {
                lastSyncedAt: new Date().toISOString(),
                platformUrl: body.platformUrl || process.env.ARCVISTA_PLATFORM_URL || null,
              });
            }
            send(res, 200, { ok: true, version: snapshot.version, platform: result, warnings });
          } catch (error) {
            send(res, 502, { ok: false, error: 'sync_failed', message: String(error?.message || error), warnings });
          }
          return;
        }
      }

      if (req.method === 'POST' && segments[0] === 'api' && segments[1] === 'directory' && segments[2] === 'describe') {
        const body = await readBody(req);
        const target = typeof body.path === 'string' ? body.path.trim() : '';
        if (!target) {
          send(res, 400, { error: 'path_required', message: '缺少项目目录。' });
          return;
        }
        try {
          const detected = await detectProject(target).catch(() => null);
          const result = await describeReadme({ llm, root: target, name: body.name, detected });
          send(res, 200, { ok: true, ...result });
        } catch (error) {
          const message = String(error?.message || error);
          const unavailable = /LLM|模型|model/i.test(message);
          send(res, unavailable ? 503 : 502, { error: 'readme_describe_failed', message });
        }
        return;
      }

      if (req.method === 'GET' && segments[0] === 'api' && segments[1] === 'directory' && segments[2] === 'native') {
        try {
          const english = url.searchParams.get('lang') === 'en';
          const prompt = english ? 'Choose an ArcVista project directory' : '选择 ArcVista 项目目录';
          const okLabel = english ? 'Select this folder' : '选择此文件夹';
          // macOS (choose folder) and Windows (IFileOpenDialog folder mode)
          // always use their own native dialogs. DSH's in-app directory
          // browser is only a fallback when no OS picker is available.
          const result = await pickDirectory(prompt, { okLabel });
          if (result.available) {
            if (result.error) {
              send(res, 502, { error: 'native_picker_failed', message: result.error });
              return;
            }
            if (result.cancelled || !result.path) {
              send(res, 409, { error: 'picker_cancelled', message: '没有选择目录' });
              return;
            }
            if (!(await isDirectoryPath(result.path))) {
              send(res, 422, { error: 'picker_path_not_found', message: '所选目录不存在或路径编码异常，请重新选择' });
              return;
            }
            send(res, 200, { kind: 'native', path: result.path });
            return;
          }
          if (result.error && (process.platform === 'darwin' || process.platform === 'win32')) {
            send(res, 502, { error: 'native_picker_failed', message: result.error });
            return;
          }
          if (picker?.kind === 'native' && typeof picker.pick === 'function') {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 120_000);
            const selected = await picker.pick(controller.signal);
            clearTimeout(timer);
            if (!selected) {
              send(res, 409, { error: 'picker_cancelled', message: '没有选择目录' });
              return;
            }
            if (!(await isDirectoryPath(selected))) {
              send(res, 422, { error: 'picker_path_not_found', message: '所选目录不存在或路径编码异常，请重新选择' });
              return;
            }
            send(res, 200, { kind: 'native', path: selected });
            return;
          }
          if (picker?.kind === 'browse') {
            send(res, 409, { error: 'native_picker', message: '使用 DSH 界面选择目录' });
            return;
          }
          send(res, 501, { error: 'native_picker_unavailable', message: result.error || '当前操作系统没有可用的原生目录选择器' });
        } catch (error) {
          send(res, 502, { error: 'native_picker_failed', message: String(error?.message || error) });
        }
        return;
      }

      if (req.method === 'GET' && segments[0] === 'api' && segments[1] === 'directory') {
        if (!picker) {
          send(res, 501, { error: 'directory_picker_unavailable' });
          return;
        }
        if (picker.kind === 'browse') {
          const listing = await picker.list(url.searchParams.get('path') || undefined);
          const detection = await detectProject(listing.path);
          send(res, 200, { kind: 'browse', ...listing, detection });
          return;
        }
        if (picker.kind === 'native' && url.searchParams.get('pick') === '1') {
          try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 120_000);
            const selected = await picker.pick(controller.signal);
            clearTimeout(timer);
            if (!selected) {
              send(res, 409, { error: 'picker_cancelled', message: '没有选择目录' });
              return;
            }
            if (!(await isDirectoryPath(selected))) {
              send(res, 422, { error: 'picker_path_not_found', message: '所选目录不存在或路径编码异常，请重新选择' });
              return;
            }
            send(res, 200, { kind: 'native', path: selected });
          } catch (error) {
            send(res, 502, { error: 'picker_failed', message: String(error?.message || error) });
          }
          return;
        }
        send(res, 409, { error: 'native_picker', message: '使用 DSH 界面选择目录' });
        return;
      }

      if (req.method === 'POST' && segments[0] === 'api' && segments[1] === 'open-web' && segments.length === 2) {
        const web = getWeb?.() || null;
        if (!web) {
          send(res, 503, { error: 'web_unavailable', message: 'ArcVista Web 入口尚未启动，请重启 DSH。' });
          return;
        }
        const body = await readBody(req);
        const projectId = typeof body.projectId === 'string' && body.projectId.trim()
          ? body.projectId.trim().slice(0, 200)
          : undefined;
        const tab = ['overview', 'modules', 'codegraph', 'endpoints', 'conventions', 'wiki', 'workflow'].includes(body.tab) ? body.tab : undefined;
        const theme = ['day', 'night', 'ink', 'system'].includes(body.theme) ? body.theme : undefined;
        let url;
        try {
          url = web.urlFor({ projectId, tab, theme });
        } catch (error) {
          send(res, 500, { error: 'web_url_failed', message: String(error?.message || error) });
          return;
        }
        const opened = await openExternal(url);
        if (!opened) {
          send(res, 500, { error: 'open_failed', url });
          return;
        }
        send(res, 200, { ok: true, url });
        return;
      }

      if (req.method === 'GET' && segments[0] === 'api' && segments[1] === 'capabilities') {
        send(res, 200, {
          items: [
            { id: 'portrait', name: '系统画像', state: 'core' },
            { id: 'api-inventory', name: '接口清单', state: 'core' },
            { id: 'conventions', name: '规范', state: 'core' },
            { id: 'biz-wiki', name: '业务 Wiki', state: 'core' },
            { id: 'workflow', name: '工作流', state: 'optional' },
          ],
        });
        return;
      }

      send(res, 404, { error: 'not_found', path: pathname });
    } catch (error) {
      send(res, 500, {
        error: 'internal_error',
        message: String(error?.message || error),
      });
    }
  };

  return async function timedHandleArcVista(req, res) {
    const started = Date.now();
    const label = `${req.method} ${req.url}`;
    res.on('finish', () => {
      const ms = Date.now() - started;
      // A stalled panel looks like a frozen app; keep a breadcrumb so the host
      // log shows which request blocked.
      if (ms > 1500) console.warn(`[arcvista] slow request ${label} ${ms}ms`);
    });
    return handleArcVista(req, res);
  };
}
