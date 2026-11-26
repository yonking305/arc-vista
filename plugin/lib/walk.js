import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';
import { toPosix } from './util.js';

const DEFAULT_IGNORES = new Set([
  '.git', 'node_modules', 'dist', 'build', 'target', 'out', '.next', '.nuxt',
  '.turbo', '.cache', 'coverage', 'vendor', '.pnpm-store', 'logs', '.arcvista', '.gitnexus',
  '.idea', '.vscode', '.gradle', '.mvn', 'tmp', 'temp',
]);

export async function walkProject(root, options = {}) {
  const maxFiles = options.maxFiles ?? 20_000;
  const maxDepth = options.maxDepth ?? 10;
  const ignored = new Set([...(options.ignore || []), ...DEFAULT_IGNORES]);
  const files = [];
  const dirs = [];
  let truncated = false;

  async function visit(absolute, relative, depth) {
    if (files.length >= maxFiles) {
      truncated = true;
      return;
    }
    let entries;
    try {
      entries = await readdir(absolute, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const rel = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.name.startsWith('.DS_Store')) continue;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (ignored.has(entry.name)) continue;
        if (depth >= maxDepth) {
          truncated = true;
          continue;
        }
        dirs.push({ rel: toPosix(rel), name: entry.name });
        await visit(path.join(absolute, entry.name), rel, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      let info;
      try {
        info = await lstat(path.join(absolute, entry.name));
      } catch {
        continue;
      }
      files.push({
        rel: toPosix(rel),
        name: entry.name,
        ext: path.extname(entry.name).toLowerCase(),
        bytes: info.size,
        depth,
      });
      if (files.length >= maxFiles) {
        truncated = true;
        return;
      }
    }
  }

  await visit(root, '', 0);
  return { files, dirs, truncated };
}
