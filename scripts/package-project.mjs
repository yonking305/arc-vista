#!/usr/bin/env node
/**
 * Package the whole repository into a zip, then wrap it as a .txt file with
 * the four-byte header 74 78 74 0A (ASCII "txt\n").
 *
 * Usage:
 *   node scripts/package-project.mjs
 *   node scripts/package-project.mjs --output=/path/to/package.txt
 *
 * The script intentionally uses the system `zip` command. It excludes common
 * dependency, VCS, build, cache, log, environment and editor artifacts.
 */
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const HEADER = Buffer.from([0x74, 0x78, 0x74, 0x0a]);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Keep this list explicit: no accidental source/build directories in a package.
const IGNORE_PATTERNS = [
  '.git/*', '*/.git/*',
  '.svn/*', '*/.svn/*',
  '.hg/*', '*/.hg/*',
  'node_modules/*',
  'plugin/node_modules/.bin/*',
  'platform/web/node_modules/*',
  'platform/server/node_modules/*',
  '.pnpm-store/*', '*/.pnpm-store/*',
  'bower_components/*', '*/bower_components/*',
  'platform/web/dist/*',
  'build/*', '*/build/*',
  'out/*', '*/out/*',
  'target/*', '*/target/*',
  'coverage/*', '*/coverage/*',
  '.nyc_output/*', '*/.nyc_output/*',
  '.next/*', '*/.next/*',
  '.nuxt/*', '*/.nuxt/*',
  '.svelte-kit/*', '*/.svelte-kit/*',
  '.turbo/*', '*/.turbo/*',
  '.cache/*', '*/.cache/*',
  '.parcel-cache/*', '*/.parcel-cache/*',
  '.vite/*', '*/.vite/*',
  '.idea/*', '*/.idea/*',
  '.history/*', '*/.history/*',
  '.venv/*', '*/.venv/*',
  'venv/*', '*/venv/*',
  '__pycache__/*', '*/__pycache__/*',
  '*.pyc',
  '.DS_Store', '*/.DS_Store',
  'Thumbs.db',
  '*.log',
  'pnpm-debug.log*',
  'npm-debug.log*',
  'yarn-error.log*',
  '.env', '.env.*', '!.env.example',
  '.arcvista/*', '*/.arcvista/*',
  '.build/*', '*/.build/*',
  '.archify/*', '*/.archify/*',
  '.gitnexus/*',
  'logs/*', '*/logs/*',
  'tmp/*', '*/tmp/*',
  'temp/*', '*/temp/*',
  '*.tsbuildinfo', '*/.tsbuildinfo',
  '*.tgz', '*.tar.gz',
  '*.pem', '*.key',
  '*.orig', '*.rej',
  'playwright-report/*', '*/playwright-report/*',
  'test-results/*', '*/test-results/*',
  '.eslintcache', '*/.eslintcache',
  '*.swp', '*.swo',
  '*.zip',
  'arcvista-*.txt',
];

function timestamp() {
  const date = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function parseOutput(argv) {
  const arg = argv.find((value) => value.startsWith('--output='));
  if (arg) return path.resolve(ROOT, arg.slice('--output='.length));
  if (process.env.ARCVISTA_PACKAGE_OUTPUT) return path.resolve(ROOT, process.env.ARCVISTA_PACKAGE_OUTPUT);
  return path.join(ROOT, '.build', `arcvista-${timestamp()}.txt`);
}

function runPnpm(script) {
  return new Promise((resolve, reject) => {
    const child = spawn('pnpm', ['run', script], { stdio: 'inherit', shell: true });
    child.on('error', reject);
    child.on('exit', (code) => code === 0 ? resolve() : reject(new Error(`${script} exited with code ${code}`)));
  });
}

async function main() {
  const output = parseOutput(process.argv.slice(2));
  if (!process.argv.includes('--skip-build')) {
    console.log('构建平台子插件安装包…');
    await runPnpm('build:subplugins');
  }
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'arcvista-package-'));
  const zipPath = path.join(tempDir, 'project.zip');
  try {
    const outputRelative = path.relative(ROOT, output);
    const excludes = [...IGNORE_PATTERNS];
    if (outputRelative && !outputRelative.startsWith('..') && !path.isAbsolute(outputRelative)) excludes.push(outputRelative);
    const args = ['-r', '-q', zipPath, '.', '-x', ...excludes];
    try {
      await execFileAsync('zip', args, { cwd: ROOT, maxBuffer: 1024 * 1024 * 32 });
      // Generated subplugin packages are intentionally ignored by Git and
      // otherwise excluded by the global *.tgz rule. Add the deployed plugin
      // directory explicitly so the handoff package is self-contained.
      for (const directory of ['platform/web/public/plugins', 'vendor/npm']) {
        const target = path.join(ROOT, directory);
        try {
          await access(target);
          await execFileAsync('zip', ['-r', '-q', zipPath, directory], { cwd: ROOT, maxBuffer: 1024 * 1024 * 32 });
        } catch (error) {
          if (error?.code !== 'ENOENT') throw error;
        }
      }
    } catch (error) {
      throw new Error(
        `zip 打包失败：${error?.message || error}\n` +
        '请确认系统已安装 zip 命令（macOS/Linux 通常自带）。',
      );
    }
    const zip = await readFile(zipPath);
    if (!zip.length) throw new Error('zip 产物为空');
    const result = Buffer.concat([HEADER, zip]);
    await mkdir(path.dirname(output), { recursive: true });
    await writeFile(output, result);
    const digest = createHash('sha256').update(result).digest('hex');
    const stats = await stat(output);
    console.log(`已生成：${output}`);
    console.log(`大小：${(stats.size / (1024 * 1024)).toFixed(2)} MB`);
    console.log(`头信息：${HEADER.toString('hex').match(/../g).join(' ')}`);
    console.log(`SHA-256：${digest}`);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error?.message || error);
  process.exitCode = 1;
});
