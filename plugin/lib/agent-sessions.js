import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

const VERSION = 1;

export class AgentSessionStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.file = path.join(dataDir, 'agent-sessions.json');
    this.state = null;
  }

  async load() {
    if (this.state) return this.state;
    try {
      const parsed = JSON.parse(await readFile(this.file, 'utf8'));
      this.state = parsed?.version === VERSION && parsed.projects ? parsed : { version: VERSION, projects: {} };
    } catch {
      this.state = { version: VERSION, projects: {} };
    }
    return this.state;
  }

  async get(projectId) {
    const state = await this.load();
    return state.projects[projectId] || null;
  }

  async save() {
    await mkdir(this.dataDir, { recursive: true });
    const tmp = `${this.file}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, `${JSON.stringify(this.state, null, 2)}\n`, 'utf8');
    await rename(tmp, this.file);
  }

  async ensureProject(projectId) {
    const state = await this.load();
    state.projects[projectId] ||= { supervisorSessionId: null, groups: {}, modules: {}, updatedAt: new Date().toISOString() };
    return state.projects[projectId];
  }

  async setSupervisor(projectId, sessionId) {
    const project = await this.ensureProject(projectId);
    project.supervisorSessionId = sessionId;
    project.updatedAt = new Date().toISOString();
    await this.save();
  }

  async setGroup(projectId, group, sessionId) {
    const project = await this.ensureProject(projectId);
    project.groups[group] = { sessionId };
    project.updatedAt = new Date().toISOString();
    await this.save();
  }

  async setModule(projectId, moduleId, sessionId, version) {
    const project = await this.ensureProject(projectId);
    project.modules[moduleId] = { sessionId, lastVersion: version || null };
    project.updatedAt = new Date().toISOString();
    await this.save();
  }

  async clear(projectId) {
    const state = await this.load();
    if (!state.projects[projectId]) return false;
    delete state.projects[projectId];
    await this.save();
    return true;
  }
}
