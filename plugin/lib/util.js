import { execFile } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export async function readTextSafe(file, maxBytes = 256 * 1024) {
  try {
    const info = await stat(file);
    if (!info.isFile() || info.size > maxBytes) return null;
    return await readFile(file, 'utf8');
  } catch {
    return null;
  }
}

export async function execSafe(command, args, options = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      timeout: options.timeout ?? 8_000,
      maxBuffer: options.maxBuffer ?? 2 * 1024 * 1024,
      ...options,
    });
    return { ok: true, stdout: String(stdout || '').trim(), stderr: String(stderr || '').trim() };
  } catch (error) {
    return {
      ok: false,
      stdout: String(error.stdout || '').trim(),
      stderr: String(error.stderr || error.message || '').trim(),
      code: error.code ?? null,
    };
  }
}

export function toPosix(value) {
  return value.split(path.sep).join('/');
}

export function unique(values) {
  return [...new Set(values)];
}

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function countBy(items, keyFn) {
  const result = {};
  for (const item of items) {
    const key = keyFn(item);
    result[key] = (result[key] || 0) + 1;
  }
  return result;
}
