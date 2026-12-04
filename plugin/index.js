/**
 * ArcVista v1 · Host half.
 *
 * Local project registry, read-only scan, optional DSH model enrichment,
 * .arcvista snapshot artifacts and platform sync, exposed under /arcvista.
 */
import os from 'node:os';
import path from 'node:path';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ProjectRegistry } from './lib/registry.js';
import { createLlmBridge } from './lib/llm.js';
import { createArcVistaHandler } from './lib/http.js';
import { createDshBridge } from './lib/dsh.js';
import { startArcVistaWeb } from './lib/web.js';
import { createSubpluginService } from './lib/subplugins.js';

export const inject = ['webServer'];

export function apply(ctx, config = {}) {
  const dataDir = path.resolve(
    config.dataDir ||
    process.env.ARCVISTA_DATA ||
    path.join(os.homedir(), '.dsh', 'arcvista'),
  );
  process.env.ARCVISTA_DATA = dataDir;
  const registry = new ProjectRegistry(dataDir);
  // A prior host process cannot still own a running analysis job after restart.
  registry.list().then(async (projects) => {
    for (const project of projects || []) {
      if (project.analysisStatus !== 'running') continue;
      await registry.update(project.id, {
        analysisStatus: 'error',
        analysisStage: '中断',
        analysisError: '分析任务因 DSH 重启中断，请重新分析。',
      }).catch(() => null);
    }
  }).catch(() => null);
  const llm = createLlmBridge(ctx);

  let picker = null;
  try {
    picker = ctx.get('directoryPicker')?.capability?.() || null;
  } catch {
    picker = null;
  }

  // Register Archify from legacy bundled assets and from the user data
  // directory. The npm core no longer ships the heavy skill/runtime assets.
  const pluginRoot = path.dirname(fileURLToPath(import.meta.url));
  const skillService = (() => { try { return ctx.get('skills') || null; } catch { return null; } })();
  const registeredSkillNames = new Set();
  const registerSkillDir = (skillDir, source) => {
    if (!skillService || !skillDir) return false;
    try {
      const text = readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8');
      const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
      const frontmatter = match?.[1] || '';
      const body = (match?.[2] || text).trim();
      const name = frontmatter.match(/^name:\s*(.+)$/m)?.[1]?.trim().replace(/^['"]|['"]$/g, '') || path.basename(skillDir);
      if (registeredSkillNames.has(name)) return false;
      const rawDescription = frontmatter.match(/^description:\s*(.+)$/m)?.[1]?.trim() || name;
      let description = rawDescription;
      try { if (rawDescription.startsWith('"')) description = JSON.parse(rawDescription); } catch { /* keep */ }
      const disposer = skillService.register({
        name,
        description: String(description).slice(0, 1200),
        content: body,
        source,
        resourceBase: { kind: 'directory', path: skillDir },
        invocation: { modelInvocable: true, userInvocable: true },
      });
      registeredSkillNames.add(name);
      return disposer;
    } catch (error) {
      ctx.logger?.warn?.('arcvista skill registration failed: %s', error?.message || error);
      return false;
    }
  };
  const discoverSkillDirs = () => {
    const dirs = [];
    const installed = path.join(dataDir, 'packages', 'archify');
    try {
      for (const entry of readdirSync(installed, { withFileTypes: true })) {
        if (entry.isDirectory()) dirs.push({ dir: path.join(installed, entry.name), source: 'installed' });
      }
    } catch { /* no installed skill */ }
    const legacy = path.join(pluginRoot, 'skills');
    try {
      for (const entry of readdirSync(legacy, { withFileTypes: true })) {
        if (entry.isDirectory()) dirs.push({ dir: path.join(legacy, entry.name), source: 'bundled' });
      }
    } catch { /* no legacy skills */ }
    return dirs;
  };
  const refreshInstalledSkills = () => {
    for (const { dir, source } of discoverSkillDirs()) registerSkillDir(dir, source);
  };
  refreshInstalledSkills();

  const dsh = createDshBridge(ctx);
  const subplugins = createSubpluginService({ dataDir, pluginRoot, dsh, onSkillsChanged: refreshInstalledSkills });
  let web = null;
  let handler = null;
  const webPortFile = path.join(dataDir, 'web-port.json');
  let preferredWebPort = 0;
  try {
    preferredWebPort = Number(JSON.parse(readFileSync(webPortFile, 'utf8')).port) || 0;
  } catch {
    preferredWebPort = 0;
  }
  const webReady = startArcVistaWeb({ root: pluginRoot, getHandler: () => handler, port: preferredWebPort })
    .then((instance) => {
      web = instance;
      try {
        mkdirSync(dataDir, { recursive: true });
        if (instance.port !== preferredWebPort) writeFileSync(webPortFile, `${JSON.stringify({ port: instance.port })}\n`, 'utf8');
      } catch { /* best effort */ }
      ctx.logger?.info?.('ArcVista web available at %s', instance.url);
    })
    .catch((error) => {
      ctx.logger?.warn?.('ArcVista web failed to start: %s', error?.message || error);
    });

  handler = createArcVistaHandler({ registry, llm, dataDir, picker, dsh, subplugins, getWeb: () => web });

  ctx.effect(
    () => () => { webReady.then((instance) => instance?.close?.()).catch(() => {}); },
    'arcvista:web',
  );

  ctx.effect(
    () => ctx.webServer.register({ kind: 'prefix', path: '/arcvista', handler }),
    'arcvista:http',
  );

  // Warm the registry early; requests also await init(), so this is best-effort.
  registry.init().catch((error) => {
    ctx.logger?.warn?.('arcvista registry init failed: %s', error?.message || error);
  });
}
