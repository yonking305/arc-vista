/**
 * Build self-contained subplugin archives and the platform manifest.
 *
 * Run from plugin/: `node scripts/build-subplugins.mjs`
 * Output: ../platform/web/public/plugins/
 */
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, rm, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as tar from 'tar';

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginRoot = path.resolve(here, '..');
const repoRoot = path.resolve(pluginRoot, '..');
const sourceRoot = path.join(repoRoot, 'platform', 'subplugins');
const outRoot = path.join(repoRoot, 'platform', 'web', 'public', 'plugins');
const stageRoot = path.join(os.tmpdir(), `arcvista-subplugins-${process.pid}`);

const definitions = [
  { id: 'comet', kind: 'dsh-bundle', source: path.join(sourceRoot, 'comet'), layout: 'package' },
  { id: 'superpowers', kind: 'dsh-bundle', source: path.join(sourceRoot, 'superpowers'), layout: 'package' },
  { id: 'openspec', kind: 'dsh-bundle', source: path.join(sourceRoot, 'openspec'), layout: 'package' },
  { id: 'archify', kind: 'asset', source: path.join(sourceRoot, 'archify'), layout: 'archify' },
  { id: 'graphify', kind: 'asset', source: path.join(sourceRoot, 'graphify'), layout: 'graphify' },
];

/** Direct dependencies a bundle archive would ship without, because nothing installed them in its source. */
export function dependencyGaps(source, pkg) {
  return Object.keys(pkg.dependencies ?? {}).filter((name) => !existsSync(path.join(source, 'node_modules', ...name.split('/'), 'package.json')));
}

function versionOf(source, id) {
  if (id === 'graphify') return path.join(source, 'runtime', 'node_modules', '@dreamtree-org', 'graphify', 'package.json');
  return path.join(source, 'package.json');
}

async function copyPackage(source, destination) {
  // Dereference pnpm symlinks so the archive is self-contained.
  await cp(source, destination, { recursive: true, dereference: true, errorOnExist: false, filter: (entry) => !entry.split(path.sep).includes('.bin') });
}

async function buildOne(definition) {
  const packageFile = versionOf(definition.source, definition.id);
  const pkg = JSON.parse(await readFile(packageFile, 'utf8'));

  if (definition.kind === 'dsh-bundle') {
    const gaps = dependencyGaps(definition.source, pkg);
    if (gaps.length > 0) {
      throw new Error(`子插件 ${definition.id} 缺少依赖：${gaps.join('、')}；请先在 ${definition.source} 运行 npm install --omit=dev --ignore-scripts 再打包。`);
    }
  }
  const version = pkg.version;
  const fileName = `${definition.id}-${version}.tgz`;
  const relative = path.join(definition.id, version, fileName);
  const destinationDir = path.dirname(path.join(outRoot, relative));
  const stage = path.join(stageRoot, definition.id);
  await rm(stage, { recursive: true, force: true });
  await mkdir(stage, { recursive: true });
  await copyPackage(definition.source, path.join(stage, definition.layout));
  await mkdir(destinationDir, { recursive: true });
  const file = path.join(destinationDir, fileName);
  await tar.c({ gzip: true, cwd: stage, file }, [definition.layout]);
  const buffer = await readFile(file);
  const digest = createHash('sha256').update(buffer).digest('hex');
  const info = await stat(file);
  return {
    id: definition.id,
    name: pkg.description?.split(/[。.]/)[0] || definition.id,
    kind: definition.kind,
    packageName: definition.kind === 'dsh-bundle' ? pkg.name : null,
    version,
    file: relative.split(path.sep).join('/'),
    layout: definition.layout,
    sha256: digest,
    size: info.size,
    description: pkg.description || '',
  };
}

async function main() {
  await rm(stageRoot, { recursive: true, force: true });
  await mkdir(outRoot, { recursive: true });
  const plugins = [];
  for (const definition of definitions) {
    if (!(await stat(definition.source).catch(() => null))) throw new Error(`缺少子插件源目录：${definition.source}`);
    plugins.push(await buildOne(definition));
  }
  const core = JSON.parse(await readFile(path.join(pluginRoot, 'package.json'), 'utf8'));
  const manifest = { schema: 1, generatedAt: new Date().toISOString(), arcvista: core.version, plugins };
  await mkdir(outRoot, { recursive: true });
  await rm(path.join(outRoot, '.manifest.tmp'), { force: true });
  await import('node:fs/promises').then(({ writeFile }) => writeFile(path.join(outRoot, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8'));
  await rm(stageRoot, { recursive: true, force: true });
  console.log(JSON.stringify({ outRoot, count: plugins.length, bytes: plugins.reduce((sum, item) => sum + item.size, 0) }, null, 2));
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error); process.exitCode = 1; });
}
