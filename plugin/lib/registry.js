import { mkdir, readFile, rename, stat, writeFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { detectProject, normalizeDescription } from './manifest.js';

const STORE_FILE = 'projects.json';

function emptyStore() {
  return { version: 1, projects: [] };
}

function slugify(value) {
  const base = String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || `project-${Date.now().toString(36)}`;
}

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

export class ProjectRegistry {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.file = path.join(dataDir, STORE_FILE);
    this.projects = [];
    this.ready = false;
    this.initializing = null;
  }

  async init() {
    if (this.ready) return this;
    if (!this.initializing) {
      this.initializing = (async () => {
        await mkdir(this.dataDir, { recursive: true });
        const stored = await readJson(this.file);
        this.projects = Array.isArray(stored?.projects) ? stored.projects : [];
        this.ready = true;
        return this;
      })();
    }
    return this.initializing;
  }

  async save() {
    const payload = JSON.stringify({ version: 1, projects: this.projects }, null, 2);
    const temp = `${this.file}.${process.pid}.tmp`;
    await writeFile(temp, `${payload}\n`, 'utf8');
    await rename(temp, this.file);
  }

  async list() {
    await this.init();
    return this.projects.slice();
  }

  async get(id) {
    await this.init();
    return this.projects.find((project) => project.id === id) || null;
  }

  async add({ projectPath, name, description }) {
    await this.init();
    if (!projectPath) throw new Error('projectPath is required');
    const resolved = path.resolve(projectPath);
    const info = await stat(resolved);
    if (!info.isDirectory()) throw new Error('projectPath must be a directory');
    const real = await realpath(resolved);
    const duplicate = this.projects.find((project) => project.path === real);
    const detected = await detectProject(real);
    if (duplicate) {
      const patch = {};
      if (!duplicate.kind) Object.assign(patch, { kind: detected.kind, type: detected.type, stack: detected.stack, manifests: detected.manifests, manifestVersion: detected.version, packageManager: detected.packageManager });
      if (name) patch.name = name;
      if (description) patch.description = normalizeDescription(description) || '';
      if (Object.keys(patch).length) await this.update(duplicate.id, patch);
      return { project: duplicate, created: false, detected };
    }

    const base = slugify(name || detected.name || path.basename(real));
    let id = base;
    let index = 2;
    while (this.projects.some((project) => project.id === id)) {
      id = `${base}-${index}`;
      index += 1;
    }
    const now = new Date().toISOString();
    const project = {
      id,
      name: name || detected.name || path.basename(real),
      description: normalizeDescription(description) || detected.description || '',
      path: real,
      mode: 'local',
      kind: detected.kind,
      type: detected.type,
      stack: detected.stack,
      manifests: detected.manifests,
      manifestVersion: detected.version,
      packageManager: detected.packageManager,
      status: 'idle',
      latestVersion: null,
      health: null,
      createdAt: now,
      updatedAt: now,
    };
    this.projects.push(project);
    await this.save();
    return { project, created: true, detected };
  }

  async update(id, patch) {
    await this.init();
    const project = this.projects.find((item) => item.id === id);
    if (!project) return null;
    Object.assign(project, patch, { updatedAt: new Date().toISOString() });
    await this.save();
    return project;
  }

  async remove(id) {
    await this.init();
    const before = this.projects.length;
    this.projects = this.projects.filter((project) => project.id !== id);
    if (this.projects.length === before) return false;
    await this.save();
    return true;
  }
}
