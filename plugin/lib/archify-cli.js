/**
 * Locate and execute the bundled Archify CLI.
 *
 * ArcVista never re-implements Archify's schema or layout rules: the scoped
 * authoring agent runs the official CLI and reads its receipts. This module is
 * the only place that knows where the CLI lives and how its JSON is parsed.
 */
import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

function dataDir() {
  return process.env.ARCVISTA_DATA || path.join(os.homedir(), '.dsh', 'arcvista');
}

function installedSkillRoot() {
  const versionRoot = path.join(dataDir(), 'packages', 'archify');
  try {
    const versions = readdirSync(versionRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
      .reverse();
    for (const version of versions) {
      const candidate = path.join(versionRoot, version, 'bin', 'archify.mjs');
      if (existsSync(candidate)) return candidate;
    }
  } catch {
    // Not installed via the ArcVista subplugin manager.
  }
  return null;
}

/** Absolute path to the Archify CLI, or a clear error instead of a spawn failure. */
export function resolveArchifyCli() {
  if (process.env.ARCVISTA_ARCHIFY_BIN) {
    if (!existsSync(process.env.ARCVISTA_ARCHIFY_BIN)) {
      throw new Error(`ARCVISTA_ARCHIFY_BIN 指向的文件不存在：${process.env.ARCVISTA_ARCHIFY_BIN}`);
    }
    return process.env.ARCVISTA_ARCHIFY_BIN;
  }
  const installed = installedSkillRoot();
  if (installed) return installed;
  const devBundled = path.join(ROOT, '..', 'platform', 'subplugins', 'archify', 'bin', 'archify.mjs');
  if (existsSync(devBundled)) return devBundled;
  const legacy = path.join(ROOT, 'skills', 'archify', 'bin', 'archify.mjs');
  if (existsSync(legacy)) return legacy;
  const error = new Error('未找到 Archify：请先在 ArcVista 生态圈安装 Archify 子插件，或设置 ARCVISTA_ARCHIFY_BIN 指向 archify.mjs。');
  error.code = 'archify_missing';
  throw error;
}

/** Run the CLI with the current Node binary. Never throws for CLI failures. */
export function runArchifyCli({ cwd, args, timeoutMs = 240_000 }) {
  return new Promise((resolve) => {
    let executable;
    try {
      executable = resolveArchifyCli();
    } catch (error) {
      resolve({ error, stdout: '', stderr: String(error?.message || error) });
      return;
    }
    execFile(process.execPath, [executable, ...args], {
      cwd,
      timeout: timeoutMs,
      maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, NO_COLOR: '1' },
    }, (error, stdout, stderr) => {
      resolve({ error, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

/** Parse the JSON receipt printed by a CLI command (tolerates surrounding text). */
export function parseReceipt(stdout) {
  const text = String(stdout || '').trim();
  if (!text) return null;
  try {
    const whole = JSON.parse(text);
    if (whole && typeof whole === 'object') return whole;
  } catch {
    // Fall through to the first/last brace window.
  }
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

/** Compact receipt diagnostics for a model tool result. */
export function compactDiagnostics(receipt, { limit = 8, width = 260 } = {}) {
  const items = Array.isArray(receipt?.diagnostics) ? receipt.diagnostics : [];
  const out = [];
  for (const item of items.slice(0, limit)) {
    const message = String(item?.message || '').replace(/\s+/g, ' ').trim();
    if (message) out.push(message.slice(0, width));
  }
  if (!out.length && receipt?.error) {
    const lines = String(receipt.error).split('\n').map((line) => line.trim()).filter(Boolean);
    for (const line of lines.slice(0, limit)) out.push(line.slice(0, width));
  }
  return out;
}
