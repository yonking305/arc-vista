/**
 * Locate and run the GitNexus CLI.
 *
 * The plugin host does not inherit the user's interactive PATH, so a bare
 * `gitnexus` spawn fails even when the CLI is installed. Resolve the real
 * script, then run it with a Node-compatible runtime (a sibling node binary or
 * the Electron runtime in Node mode) so the command works without a global
 * PATH change.
 */
import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, open, readFile, readdir, realpath } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const COMMON_DIRS = ['/usr/local/bin', '/opt/homebrew/bin', '/usr/bin', '/bin'];
const versionCache = new Map();

async function executable(file) {
  try {
    await access(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

async function isNodeScript(file) {
  try {
    const handle = await open(file, 'r');
    try {
      const buffer = Buffer.alloc(240);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      return /^#![^\n]*\bnode\b/.test(buffer.subarray(0, bytesRead).toString('utf8'));
    } finally {
      await handle.close();
    }
  } catch {
    return false;
  }
}

async function nvmCandidates() {
  const root = path.join(os.homedir(), '.nvm', 'versions', 'node');
  let versions = [];
  try { versions = await readdir(root); } catch { return []; }
  versions.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  return versions.map((version) => path.join(root, version, 'bin', 'gitnexus'));
}

function pluginRoot() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
}

function bundledPackageRoot() {
  return path.join(pluginRoot(), 'subplugins', 'gitnexus', 'runtime', 'node_modules', 'gitnexus');
}

async function candidates(projectPath) {
  const list = [];
  if (process.env.GITNEXUS_BIN) list.push(process.env.GITNEXUS_BIN);
  list.push(path.join(bundledPackageRoot(), 'dist', 'cli', 'index.js'));
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    if (dir) list.push(path.join(dir, 'gitnexus'));
  }
  list.push(...await nvmCandidates());
  list.push(
    path.join(os.homedir(), '.npm-global', 'bin', 'gitnexus'),
    path.join(os.homedir(), '.local', 'bin', 'gitnexus'),
    path.join(os.homedir(), '.hermes', 'node', 'bin', 'gitnexus'),
    path.join(os.homedir(), '.bun', 'bin', 'gitnexus'),
    ...COMMON_DIRS.map((dir) => path.join(dir, 'gitnexus')),
    path.join(pluginRoot(), 'node_modules', '.bin', 'gitnexus'),
  );
  if (projectPath) list.push(path.join(projectPath, 'node_modules', '.bin', 'gitnexus'));
  return [...new Set(list)];
}

async function runnerFor(file) {
  const dir = path.dirname(file);
  const sibling = path.join(dir, 'node');
  if (await executable(sibling)) return { node: sibling, electron: false };
  if (await executable(process.execPath)) return { node: process.execPath, electron: true };
  return { node: null, electron: false };
}

export async function resolveGitNexus(projectPath) {
  for (const candidate of await candidates(projectPath)) {
    if (!await executable(candidate)) continue;
    let file;
    try { file = await realpath(candidate); } catch { continue; }
    const nodeScript = await isNodeScript(file);
    if (nodeScript) {
      const runner = await runnerFor(candidate);
      if (!runner.node) continue;
      const bundled = candidate.startsWith(bundledPackageRoot());
      let bundledVersion = null;
      if (bundled) {
        try { bundledVersion = JSON.parse(await readFile(path.join(bundledPackageRoot(), 'package.json'), 'utf8')).version || null; } catch { bundledVersion = null; }
      }
      return {
        file,
        bin: candidate,
        node: runner.node,
        electron: runner.electron,
        source: candidate === process.env.GITNEXUS_BIN ? 'env' : bundled ? 'bundled' : candidate.includes(`${path.sep}node_modules${path.sep}.bin${path.sep}`) ? 'package' : 'path',
        version: bundledVersion,
        env: runner.electron ? { ELECTRON_RUN_AS_NODE: '1' } : {},
      };
    }
    return { file, bin: candidate, node: null, electron: false, source: 'binary', env: {} };
  }
  const error = new Error('未找到 GitNexus CLI：内置运行时缺失，也没有检测到系统安装。请重装 ArcVista，或设置 GITNEXUS_BIN。');
  error.code = 'gitnexus_missing';
  throw error;
}

function envFor(runtime) {
  const env = { ...process.env, ...runtime.env };
  const dirs = [runtime.node ? path.dirname(runtime.node) : null, ...COMMON_DIRS, env.PATH].filter(Boolean);
  env.PATH = [...new Set(dirs.flatMap((entry) => String(entry).split(path.delimiter)).filter(Boolean))].join(path.delimiter);
  return env;
}

export async function runGitNexus(runtime, args, { cwd, timeoutMs = 20 * 60_000, maxBuffer = 16 * 1024 * 1024 } = {}) {
  const started = Date.now();
  const command = runtime.node || runtime.file;
  const argv = runtime.node ? [runtime.file, ...args] : [...args];
  try {
    const result = await run(command, argv, { cwd, timeout: timeoutMs, maxBuffer, env: envFor(runtime) });
    return { stdout: result.stdout || '', stderr: result.stderr || '', exitCode: 0, durationMs: Date.now() - started };
  } catch (error) {
    const failure = new Error(String(error?.message || error));
    failure.exitCode = typeof error?.code === 'number' ? error.code : null;
    failure.stdout = String(error?.stdout || '');
    failure.stderr = String(error?.stderr || '');
    failure.durationMs = Date.now() - started;
    throw failure;
  }
}

export async function gitnexusVersion(runtime) {
  const key = `${runtime.file}:${runtime.node || ''}`;
  if (versionCache.has(key)) return versionCache.get(key);
  let version = null;
  try {
    const result = await runGitNexus(runtime, ['--version'], { timeoutMs: 20_000, maxBuffer: 1024 * 1024 });
    version = String(result.stdout || result.stderr || '').trim().split('\n').pop() || null;
  } catch {
    version = null;
  }
  versionCache.set(key, version);
  return version;
}
