import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

async function read(file) {
  try { return await readFile(file, 'utf8'); } catch { return null; }
}

function packageFrameworks(pkg) {
  const deps = Object.keys({ ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}), ...(pkg.peerDependencies || {}) });
  const stack = [];
  const has = (name) => deps.includes(name);
  if (has('react')) stack.push('React');
  if (has('react-native') || has('expo')) stack.push('React Native');
  if (has('vue')) stack.push('Vue');
  if (has('@angular/core')) stack.push('Angular');
  if (has('svelte')) stack.push('Svelte');
  if (has('next')) stack.push('Next.js');
  if (has('nuxt')) stack.push('Nuxt');
  if (has('@tarojs/taro')) stack.push('Taro');
  if (has('vite')) stack.push('Vite');
  if (has('express') || has('fastify') || has('koa') || has('@nestjs/core')) stack.push('Node HTTP');
  if (has('typescript') || deps.some((item) => item.startsWith('@types/'))) stack.push('TypeScript');
  return { deps, stack, frontend: stack.some((item) => /React|Vue|Angular|Svelte|Next|Nuxt|Taro/i.test(item)), backend: stack.includes('Node HTTP') };
}

function xmlValue(text, tag) {
  return text?.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'))?.[1]?.trim() || null;
}

function decodeDescriptionEntities(value) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return String(value || '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, code) => {
    if (code[0] === '#') {
      const hex = code[1] === 'x' || code[1] === 'X';
      const point = Number.parseInt(hex ? code.slice(2) : code.slice(1), hex ? 16 : 10);
      return Number.isFinite(point) && point >= 0 && point <= 0x10ffff ? String.fromCodePoint(point) : match;
    }
    return entities[code] ?? match;
  });
}

export function cleanDescriptionText(value) {
  return decodeDescriptionEntities(String(value || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/<[^>]*$/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^>\s?/gm, ''))
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeDescription(value) {
  return cleanDescriptionText(value).slice(0, 320) || null;
}

async function readmeSummary(root) {
  const text = await read(path.join(root, 'README.md')) || await read(path.join(root, 'readme.md')) || await read(path.join(root, 'README.MD'));
  if (!text) return null;
  const paragraphs = text.split(/\n\s*\n/)
    .map((item) => item.replace(/^#+\s+.*$/gm, '').replace(/```[\s\S]*?```/g, ''))
    .map(cleanDescriptionText)
    .filter((item) => item.length > 20);
  return normalizeDescription(paragraphs[0]);
}

export async function detectProject(root) {
  const stacks = [];
  let description = null;
  const manifests = [];
  let name = null;
  let version = null;
  let kind = null;
  let type = 'unknown';
  let packageManager = null;
  const add = (value) => { if (value && !stacks.includes(value)) stacks.push(value); };

  const pkgText = await read(path.join(root, 'package.json'));
  if (pkgText) {
    try {
      const pkg = JSON.parse(pkgText);
      const info = packageFrameworks(pkg);
      manifests.push('package.json');
      name = pkg.name || null;
      version = pkg.version || null;
      description = normalizeDescription(pkg.description);
      info.stack.forEach(add);
      if (info.frontend && info.backend) { type = 'fullstack'; kind = '全栈应用'; }
      else if (info.frontend) { type = 'frontend'; kind = '前端应用'; }
      else if (info.backend) { type = 'backend'; kind = '后端服务'; }
      else { type = 'node'; kind = 'Node 项目'; }
      if (pkg.workspaces) kind = '多项目组合';
      if (pkg.packageManager) packageManager = String(pkg.packageManager).split('@')[0];
    } catch { /* malformed package.json is ignored */ }
  }

  const pomText = await read(path.join(root, 'pom.xml'));
  if (pomText) {
    manifests.push('pom.xml');
    const artifact = xmlValue(pomText, 'artifactId');
    const projectName = xmlValue(pomText, 'name');
    if (!name) name = projectName || artifact;
    version ||= xmlValue(pomText, 'version');
    description ||= normalizeDescription(xmlValue(pomText, 'description'));
    add('Java');
    add('Maven');
    if (/spring-boot/i.test(pomText)) add('Spring Boot');
    if (/spring-cloud/i.test(pomText)) add('Spring Cloud');
    if (/quarkus/i.test(pomText)) add('Quarkus');
    if (!type || type === 'unknown') { type = 'backend'; kind = 'Java 服务'; }
    else if (type === 'frontend') { type = 'fullstack'; kind = '全栈应用'; }
  }

  const gradleText = (await read(path.join(root, 'build.gradle'))) || (await read(path.join(root, 'build.gradle.kts')));
  if (gradleText) {
    manifests.push('build.gradle');
    const gradleName = gradleText.match(/rootProject\.name\s*=\s*['"]([^'"]+)/)?.[1];
    if (!name) name = gradleName;
    add('Java');
    add('Gradle');
    if (/spring-boot/i.test(gradleText)) add('Spring Boot');
    if (!type || type === 'unknown') { type = 'backend'; kind = 'Java 服务'; }
  }

  const goText = await read(path.join(root, 'go.mod'));
  if (goText) {
    manifests.push('go.mod');
    const moduleName = goText.match(/^module\s+(.+)$/m)?.[1]?.trim();
    if (!name) name = moduleName?.split('/').pop();
    add('Go');
    if (!type || type === 'unknown') { type = 'backend'; kind = 'Go 服务'; }
  }

  const cargoText = await read(path.join(root, 'Cargo.toml'));
  if (cargoText) {
    manifests.push('Cargo.toml');
    const cargoName = cargoText.match(/^\s*name\s*=\s*"([^"]+)"/m)?.[1];
    if (!name) name = cargoName;
    version ||= cargoText.match(/^\s*version\s*=\s*"([^"]+)"/m)?.[1];
    description ||= normalizeDescription(cargoText.match(/^\s*description\s*=\s*"([^"]+)"/m)?.[1]);
    add('Rust');
    if (!type || type === 'unknown') { type = 'backend'; kind = 'Rust 项目'; }
  }

  const pyproject = await read(path.join(root, 'pyproject.toml'));
  const requirements = await read(path.join(root, 'requirements.txt'));
  if (pyproject || requirements) {
    manifests.push(pyproject ? 'pyproject.toml' : 'requirements.txt');
    if (pyproject) {
      const projectName = pyproject.match(/^name\s*=\s*"([^"]+)"/m)?.[1];
      if (!name) name = projectName;
      version ||= pyproject.match(/^version\s*=\s*"([^"]+)"/m)?.[1];
      description ||= normalizeDescription(pyproject.match(/^description\s*=\s*"([^"]+)"/m)?.[1]);
    }
    add('Python');
    if (/fastapi/i.test(`${pyproject || ''}${requirements || ''}`)) add('FastAPI');
    if (/django/i.test(`${pyproject || ''}${requirements || ''}`)) add('Django');
    if (!type || type === 'unknown') { type = 'data'; kind = 'Python 项目'; }
  }

  const composerText = await read(path.join(root, 'composer.json'));
  if (composerText) {
    try {
      const composer = JSON.parse(composerText);
      manifests.push('composer.json');
      if (!name) name = composer.name;
      description ||= normalizeDescription(composer.description);
      add('PHP');
      add('Composer');
      if (composer.require?.['laravel/framework']) add('Laravel');
      if (!type || type === 'unknown') { type = 'backend'; kind = 'PHP 项目'; }
    } catch { /* ignore */ }
  }

  const rootEntries = await readdir(root, { withFileTypes: true }).catch(() => []);
  const csprojEntry = rootEntries.find((entry) => entry.isFile() && /\.csproj$/i.test(entry.name));
  const slnEntry = rootEntries.find((entry) => entry.isFile() && /\.sln$/i.test(entry.name));
  if (csprojEntry || slnEntry) {
    const file = csprojEntry || slnEntry;
    manifests.push(file.name);
    const text = await read(path.join(root, file.name));
    if (!name) {
      const assembly = text?.match(/<AssemblyName>([^<]+)<\/AssemblyName>/i)?.[1]?.trim();
      const rootNamespace = text?.match(/<RootNamespace>([^<]+)<\/RootNamespace>/i)?.[1]?.trim();
      name = assembly || rootNamespace || file.name.replace(/\.(csproj|sln)$/i, '');
    }
    description ||= normalizeDescription(text?.match(/<Description>([^<]+)<\/Description>/i)?.[1]);
    add('.NET');
    add(csprojEntry ? 'C#' : '.NET Solution');
    if (!type || type === 'unknown') { type = 'backend'; kind = '.NET 项目'; }
    else if (type === 'frontend') { type = 'fullstack'; kind = '全栈应用'; }
  }

  const pubspecText = await read(path.join(root, 'pubspec.yaml'));
  if (pubspecText) {
    manifests.push('pubspec.yaml');
    const dartName = pubspecText.match(/^name:\s*([^\s#]+)/m)?.[1];
    if (!name) name = dartName;
    description ||= normalizeDescription(pubspecText.match(/^description:\s*(.+)$/m)?.[1]?.replace(/^['"]|['"]$/g, ''));
    add('Dart');
    if (/flutter:/i.test(pubspecText)) add('Flutter');
    if (!type || type === 'unknown') { type = 'frontend'; kind = 'Flutter 应用'; }
  }

  description ||= await readmeSummary(root);
  return {
    name: name || null,
    description,
    version,
    kind: kind || '未知项目',
    type,
    stack: stacks,
    manifests,
    packageManager,
  };
}
