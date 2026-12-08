/**
 * Host-side installer for ArcVista subplugins.
 *
 * The core plugin ships without the heavy runtimes. The platform frontend hosts
 * a small manifest plus self-contained tarballs; this service downloads,
 * verifies and installs them into the ArcVista data directory.
 */
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import * as tar from 'tar';

export const SUBPLUGIN_DEFINITIONS = [
  { id: 'comet', name: 'Comet', kind: 'dsh-bundle', packageName: 'comet-dsh-plugin', version: '0.5.7', description: '可恢复的长程任务工作流；自带 Superpowers 与 OpenSpec 子能力。', children: ['superpowers', 'openspec'] },
  { id: 'superpowers', name: 'Superpowers', kind: 'dsh-bundle', packageName: 'dsh-superpowers', version: '0.1.0', description: '软件工程方法论技能与会话启动引导。', children: [] },
  { id: 'openspec', name: 'OpenSpec', kind: 'dsh-bundle', packageName: 'dsh-openspec-opsx', version: '1.0.0', description: '规格驱动工作流技能与 /opsx 命令。', children: [] },
  { id: 'archify', name: 'Archify', kind: 'asset', packageName: null, version: '3.1.0', description: '交互式架构、流程、时序、数据流图生成。', children: [] },
  { id: 'graphify', name: 'Graphify', kind: 'asset', packageName: null, version: '1.9.7', description: '代码图谱引擎：AST 抽取、导入/调用关系与社区聚类。', children: [] },
];

const MAX_ARCHIVE_BYTES = 256 * 1024 * 1024;
const MANIFEST_TIMEOUT_MS = 15_000;
const INSTALL_TIMEOUT_MS = 10 * 60_000;

function now() {
  return new Date().toISOString();
}

function defaultDataDir() {
  return process.env.ARCVISTA_DATA || path.join(os.homedir(), '.dsh', 'arcvista');
}

function safeFileName(value) {
  return String(value || '').replace(/[^a-zA-Z0-9._-]/g, '_');
}

function numericVersion(value) {
  return String(value || '').replace(/^v/, '').split(/[.+-]/).map((part) => Number(part) || 0);
}

export function compareVersions(left, right) {
  const a = numericVersion(left);
  const b = numericVersion(right);
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    if ((a[index] || 0) !== (b[index] || 0)) return (a[index] || 0) - (b[index] || 0);
  }
  return 0;
}

async function readJson(file, fallback = null) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { return fallback; }
}

async function writeJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  await rename(temp, file);
}

function baseUrl(platformUrl) {
  const raw = String(platformUrl || '').trim();
  if (!raw) throw new Error('平台地址未配置');
  const url = new URL(raw.endsWith('/') ? raw : `${raw}/`);
  const local = url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '::1';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new Error('安装包必须通过 HTTPS 下载（本地开发允许 localhost）');
  }
  return url;
}

function safeArchiveName(file) {
  const value = String(file || '');
  if (!value || value.startsWith('/') || value.includes('..') || value.includes('\\')) throw new Error('安装包路径无效');
  return value;
}

export function manifestUrlFor(platformUrl) {
  return new URL('plugins/manifest.json', baseUrl(platformUrl));
}

export function validateManifest(manifest) {
  if (!manifest || manifest.schema !== 1 || !Array.isArray(manifest.plugins)) throw new Error('子插件清单格式无效');
  const items = [];
  for (const entry of manifest.plugins) {
    if (!entry || typeof entry.id !== 'string' || typeof entry.version !== 'string' || typeof entry.file !== 'string') throw new Error('子插件条目缺少 id/version/file');
    if (!/^[a-z][a-z0-9-]*$/.test(entry.id)) throw new Error(`子插件 id 无效：${entry.id}`);
    if (!/^[a-f0-9]{64}$/i.test(String(entry.sha256 || ''))) throw new Error(`子插件 ${entry.id} 缺少有效 sha256`);
    if (!Number.isFinite(Number(entry.size)) || Number(entry.size) <= 0 || Number(entry.size) > MAX_ARCHIVE_BYTES) throw new Error(`子插件 ${entry.id} 大小无效`);
    if (!['dsh-bundle', 'asset'].includes(entry.kind)) throw new Error(`子插件 ${entry.id} 类型无效`);
    items.push({
      id: entry.id,
      name: String(entry.name || entry.id),
      version: String(entry.version),
      packageName: entry.packageName ? String(entry.packageName) : null,
      kind: entry.kind,
      file: safeArchiveName(entry.file),
      sha256: String(entry.sha256).toLowerCase(),
      size: Number(entry.size),
      layout: ['package', 'archify', 'graphify'].includes(entry.layout) ? entry.layout : entry.kind === 'dsh-bundle' ? 'package' : entry.id,
      description: String(entry.description || ''),
      arcvistaRange: entry.arcvistaRange || null,
      dshRange: entry.dshRange || null,
    });
  }
  return { schema: 1, generatedAt: manifest.generatedAt || null, plugins: items };
}

export async function fetchManifest(platformUrl, options = {}) {
  const url = manifestUrlFor(platformUrl);
  const response = await fetch(url, { signal: AbortSignal.timeout(options.timeoutMs || MANIFEST_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`读取子插件清单失败（HTTP ${response.status}）：${url}`);
  const contentType = String(response.headers.get('content-type') || '');
  if (!contentType.includes('json')) throw new Error(`平台返回的不是子插件清单：${url}（请填写 platform/web 的部署地址）`);
  return validateManifest(await response.json());
}

function isSafeEntry(entry) {
  const value = typeof entry === 'string' ? entry : entry?.path;
  if (!value) return false;
  if (path.isAbsolute(value)) return false;
  const parts = value.split('/');
  return !parts.includes('..');
}

async function extractArchive(file, destination) {
  await mkdir(destination, { recursive: true });
  await tar.x({ file, cwd: destination, strict: true, preservePaths: false, filter: (filePath, entry) => isSafeEntry(entry || filePath) });
}

async function directoryExists(directory) {
  try { return (await readdir(directory)).length > 0; } catch { return false; }
}

async function moveInstallRoot(staging, destination, layout) {
  const root = layout === 'package' ? path.join(staging, 'package') : path.join(staging, layout);
  if (!(await directoryExists(root))) throw new Error(`安装包缺少 ${layout}/ 目录`);
  await mkdir(path.dirname(destination), { recursive: true });
  await rm(destination, { recursive: true, force: true });
  await rename(root, destination);
  await rm(staging, { recursive: true, force: true });
}

function dshPackageName(entry) {
  return entry.packageName || entry.id;
}

const REMOVE_FAILURE_LABELS = {
  'not-removable': '这个 bundle 不在 DSH 的可卸载清单里',
  'stop-profile': '该 bundle 已在本次 DSH 启动中加载，请重启 DSH 后再卸载',
  'bundle-in-use': 'bundle 仍在运行，请重启 DSH 后再卸载',
  'management-required': '这是 DSH 管理插件，不能用 ArcVista 卸载',
};

function removalFailure(name, result) {
  const error = result?.error || null;
  const diagnostic = typeof error?.diagnostic === 'string' ? error.diagnostic.trim() : '';
  const label = error?.code ? REMOVE_FAILURE_LABELS[error.code] || `DSH 返回 ${error.code}` : '';
  const output = typeof result?.packageResult?.output === 'string' ? result.packageResult.output.trim().slice(-400) : '';
  const detail = diagnostic || label || output;
  return `DSH 插件卸载失败（${name}）${detail ? `：${detail}` : ''}`;
}

async function trackedByDsh(dsh, packageName) {
  if (typeof dsh?.listBundles !== 'function') return true;
  try {
    const bundles = await dsh.listBundles();
    return Array.isArray(bundles) ? bundles.some((bundle) => bundle?.name === packageName) : true;
  } catch {
    return true;
  }
}

export function createSubpluginService({ dataDir = defaultDataDir(), pluginRoot, dsh = null, onSkillsChanged = null } = {}) {
  const recordsPath = path.join(dataDir, 'subplugins.json');
  const packagesRoot = path.join(dataDir, 'packages');
  const cacheRoot = path.join(dataDir, 'cache', 'subplugins');
  const jobs = new Map();
  let activeJobId = null;

  async function readRecords() {
    const records = await readJson(recordsPath, { schema: 1, installed: {} });
    return records?.installed && typeof records.installed === 'object' ? records : { schema: 1, installed: {} };
  }

  async function writeRecord(id, record) {
    const records = await readRecords();
    records.installed[id] = { ...record, installedAt: record.installedAt || now() };
    await writeJson(recordsPath, records);
  }

  async function deleteRecord(id) {
    const records = await readRecords();
    if (records.installed[id]) {
      delete records.installed[id];
      await writeJson(recordsPath, records);
    }
  }

  function insidePackages(value) {
    const root = path.resolve(packagesRoot);
    const target = path.resolve(String(value || ''));
    return target === root || target.startsWith(`${root}${path.sep}`);
  }

  function legacyPath(definition) {
    if (definition.id === 'archify') {
      const candidate = path.join(pluginRoot, 'skills', 'archify');
      return existsSync(path.join(candidate, 'SKILL.md')) ? candidate : null;
    }
    if (definition.id === 'graphify') {
      const candidate = path.join(pluginRoot, 'subplugins', 'graphify', 'runtime');
      return existsSync(path.join(candidate, 'node_modules', '@dreamtree-org', 'graphify', 'bin', 'graphify.js')) ? candidate : null;
    }
    return null;
  }

  async function installedVersion(definition, record) {
    if (record?.version) return record.version;
    if (definition.kind === 'dsh-bundle' && dsh?.available) {
      try {
        const bundles = await dsh.listBundles();
        const bundle = bundles.find((item) => item.name === dshPackageName(definition));
        return bundle?.installed ? bundle.version || definition.version : null;
      } catch { return null; }
    }
    return null;
  }

  async function localItems() {
    const records = await readRecords();
    const items = [];
    for (const definition of SUBPLUGIN_DEFINITIONS) {
      const record = records.installed[definition.id] || null;
      const hidden = Boolean(record?.hidden);
      const legacy = hidden ? null : legacyPath(definition);
      const recordPath = !hidden && record?.path && existsSync(record.path) ? record.path : null;
      let installed = Boolean(recordPath || legacy);
      let version = record?.version || definition.version;
      if (!hidden && definition.kind === 'dsh-bundle' && dsh?.available) {
        try {
          const bundle = (await dsh.listBundles()).find((item) => item.name === dshPackageName(definition));
          if (bundle?.installed) { installed = true; version = bundle.version || version; }
        } catch { /* keep record/legacy */ }
      }
      items.push({
        ...definition,
        version,
        installed,
        managed: Boolean(recordPath),
        hidden,
        source: hidden ? 'hidden' : recordPath ? 'installed' : legacy ? 'legacy' : installed ? 'detected' : 'missing',
        directory: recordPath || legacy || null,
      });
    }
    return items;
  }

  async function mergeManifest(platformUrl) {
    const items = await localItems();
    let manifest = null;
    let platformError = null;
    try { manifest = await fetchManifest(platformUrl); } catch (error) { platformError = String(error?.message || error); }
    const byId = new Map((manifest?.plugins || []).map((entry) => [entry.id, entry]));
    return {
      items: items.map((item) => {
        const remote = byId.get(item.id) || null;
        return {
          ...item,
          availableVersion: remote?.version || null,
          updateAvailable: Boolean(remote && item.installed && compareVersions(remote.version, item.version) > 0),
          downloadable: Boolean(remote),
          manifestError: remote ? null : platformError ? platformError : null,
        };
      }),
      platform: { url: String(platformUrl || ''), online: Boolean(manifest), error: platformError },
      manifest: manifest ? { generatedAt: manifest.generatedAt, plugins: manifest.plugins.map((entry) => ({ id: entry.id, version: entry.version })) } : null,
    };
  }

  async function download(entry, manifestUrl) {
    const fileUrl = new URL(entry.file, manifestUrl);
    if (fileUrl.origin !== manifestUrl.origin) throw new Error(`安装包 ${entry.id} 不在平台同源地址`);
    const response = await fetch(fileUrl, { signal: AbortSignal.timeout(INSTALL_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`下载 ${entry.name} 失败（HTTP ${response.status}）`);
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > MAX_ARCHIVE_BYTES) throw new Error(`${entry.name} 安装包超过大小上限`);
    if (buffer.length !== entry.size) throw new Error(`${entry.name} 安装包大小不匹配`);
    const digest = createHash('sha256').update(buffer).digest('hex');
    if (digest !== entry.sha256) throw new Error(`${entry.name} 安装包校验失败`);
    await mkdir(cacheRoot, { recursive: true });
    const file = path.join(cacheRoot, `${safeFileName(entry.id)}-${safeFileName(entry.version)}-${randomUUID().slice(0, 8)}.tgz`);
    await writeFile(file, buffer);
    return file;
  }

  async function installOne(entry, manifestUrl, job, id) {
    job.items[id] = { status: 'downloading', progress: 5, stage: '下载安装包', updatedAt: now() };
    const archive = await download(entry, manifestUrl);
    job.items[id] = { status: 'verifying', progress: 30, stage: '校验安装包', updatedAt: now() };
    const destination = path.join(packagesRoot, entry.id, safeFileName(entry.version));
    const staging = path.join(packagesRoot, `.staging-${entry.id}-${Date.now()}-${randomUUID().slice(0, 6)}`);
    job.items[id] = { status: 'extracting', progress: 45, stage: '解压安装包', updatedAt: now() };
    try {
      await extractArchive(archive, staging);
      job.items[id] = { status: 'installing', progress: 65, stage: entry.kind === 'dsh-bundle' ? '安装 DSH 插件' : '安装运行时', updatedAt: now() };
      await moveInstallRoot(staging, destination, entry.layout);
      if (entry.kind === 'dsh-bundle') {
        if (!dsh?.install) throw new Error('DSH plugin manager 不可用');
        await dsh.install(destination, { allowLocal: true, packageName: dshPackageName(entry), version: entry.version });
      }
      const record = {
        id: entry.id, version: entry.version, kind: entry.kind, packageName: entry.packageName || null,
        path: destination, sha256: entry.sha256, installedAt: now(),
      };
      await writeRecord(entry.id, record);
      if (entry.id === 'archify' && onSkillsChanged) await onSkillsChanged();
      job.items[id] = { status: 'done', progress: 100, stage: '已安装', updatedAt: now(), version: entry.version, path: destination };
    } catch (error) {
      await rm(staging, { recursive: true, force: true });
      throw error;
    } finally {
      await rm(archive, { force: true }).catch(() => null);
    }
  }

  async function runJob(jobId, ids, platformUrl) {
    const job = jobs.get(jobId);
    if (!job) return;
    activeJobId = jobId;
    try {
      const manifest = await fetchManifest(platformUrl);
      const byId = new Map(manifest.plugins.map((entry) => [entry.id, entry]));
      const manifestUrl = manifestUrlFor(platformUrl);
      for (const id of ids) {
        const entry = byId.get(id);
        if (!entry) {
          job.items[id] = { status: 'error', progress: 0, stage: '清单中找不到该组件', error: 'manifest_missing' };
          continue;
        }
        try {
          await installOne(entry, manifestUrl, job, id);
        } catch (error) {
          job.items[id] = { status: 'error', progress: 100, stage: '安装失败', error: String(error?.message || error), updatedAt: now() };
        }
      }
      job.status = Object.values(job.items).some((item) => item.status === 'error') ? 'error' : 'done';
    } catch (error) {
      job.status = 'error';
      job.error = String(error?.message || error);
    } finally {
      job.status = job.status === 'done' ? 'done' : 'error';
      job.finishedAt = now();
      job.updatedAt = job.finishedAt;
      activeJobId = null;
    }
  }

  async function uninstall(ids) {
    const requested = [...new Set((Array.isArray(ids) ? ids : [ids]).filter((id) => typeof id === 'string'))];
    const unknown = requested.filter((id) => !SUBPLUGIN_DEFINITIONS.some((definition) => definition.id === id));
    if (unknown.length) throw new Error(`未知子插件：${unknown.join(', ')}`);
    if (!requested.length) throw new Error('请选择要卸载的子插件');
    const records = await readRecords();
    const results = [];
    for (const id of requested) {
      const definition = SUBPLUGIN_DEFINITIONS.find((item) => item.id === id);
      const record = records.installed[id] || null;
      let removed = null;
      try {
        const legacy = legacyPath(definition);
        if (legacy && !record?.path) {
          // Never delete files from the ArcVista source checkout. Hide the
          // legacy asset so the platform version can be installed instead.
          await writeRecord(id, { ...(record || {}), version: record?.version || definition.version, kind: definition.kind, hidden: true, path: null });
          results.push({ id, ok: true, legacy: true, hidden: true, message: '已隐藏旧内置版本，可从平台重新安装。' });
          continue;
        }
        let note = null;
        if (definition.kind === 'dsh-bundle') {
          if (!dsh?.remove) throw new Error('DSH plugin manager 不支持卸载');
          const packageName = dshPackageName(definition);
          if (await trackedByDsh(dsh, packageName)) {
            removed = await dsh.remove(packageName);
            if (removed?.application === 'failed' || removed?.ok === false) {
              // A failure after pnpm removed the dependency is not retryable through the manager:
              // DSH no longer lists the bundle, so finish by cleaning the ArcVista-owned copy.
              if (await trackedByDsh(dsh, packageName)) throw new Error(removalFailure(packageName, removed));
              note = { recovered: true, message: 'DSH 已移除这个 bundle 的依赖，继续清理了本地副本。' };
            }
          } else {
            note = { dshMissing: true, message: 'DSH 已不再跟踪这个 bundle，只清理了本地副本。' };
          }
        }
        if (record?.path && insidePackages(record.path)) await rm(record.path, { recursive: true, force: true });
        await deleteRecord(id);
        results.push({ id, ok: true, restartRequired: removed?.application === 'restart-required', ...(note || {}) });
      } catch (error) {
        results.push({ id, ok: false, error: String(error?.message || error) });
      }
    }
    return { items: results };
  }

  return {
    definitions: SUBPLUGIN_DEFINITIONS,
    async status(platformUrl) {
      return mergeManifest(platformUrl);
    },
    async uninstall(ids) {
      return uninstall(ids);
    },
    async install(ids, platformUrl) {
      const requested = [...new Set((Array.isArray(ids) ? ids : [ids]).filter((id) => typeof id === 'string'))];
      const unknown = requested.filter((id) => !SUBPLUGIN_DEFINITIONS.some((definition) => definition.id === id));
      if (unknown.length) throw new Error(`未知子插件：${unknown.join(', ')}`);
      if (!requested.length) throw new Error('请选择要安装的子插件');
      if (activeJobId) throw Object.assign(new Error('已有子插件安装任务在运行'), { statusCode: 409 });
      const jobId = randomUUID();
      const job = {
        id: jobId, status: 'running', startedAt: now(), updatedAt: now(), finishedAt: null,
        items: Object.fromEntries(requested.map((id) => [id, { status: 'queued', progress: 0, stage: '等待安装', updatedAt: now() }])),
      };
      jobs.set(jobId, job);
      setImmediate(() => { runJob(jobId, requested, platformUrl).catch(() => null); });
      return { jobId, job };
    },
    job(jobId) {
      return jobs.get(jobId) || null;
    },
    async installedDirectory(id) {
      const records = await readRecords();
      const record = records.installed[id];
      return record?.path && existsSync(record.path) ? record.path : null;
    },
    async installedSkillDirectories() {
      const records = await readRecords();
      const record = records.installed.archify;
      const dirs = [];
      if (record?.path && existsSync(path.join(record.path, 'SKILL.md'))) dirs.push(record.path);
      return dirs;
    },
    async records() { return readRecords(); },
  };
}
