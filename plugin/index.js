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

export const inject = ['webServer'];

export function apply(ctx, config = {}) {
  const dataDir = path.resolve(
    config.dataDir ||
    process.env.ARCVISTA_DATA ||
    path.join(os.homedir(), '.dsh', 'arcvista'),
  );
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

  // Register bundled skills (Archify) into the global skill registry. The
  // skill files travel with this package, so no separate install is needed.
  const pluginRoot = path.dirname(fileURLToPath(import.meta.url));
  const skillsRoot = path.join(pluginRoot, 'skills');
  try {
    const skills = ctx.get('skills');
    if (skills) {
      for (const entry of readdirSync(skillsRoot, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const skillDir = path.join(skillsRoot, entry.name);
        const text = readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8');
        const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
        const frontmatter = match?.[1] || '';
        const body = (match?.[2] || text).trim();
        const name = frontmatter.match(/^name:\s*(.+)$/m)?.[1]?.trim().replace(/^['"]|['"]$/g, '') || entry.name;
        const rawDescription = frontmatter.match(/^description:\s*(.+)$/m)?.[1]?.trim() || name;
        let description = rawDescription;
        try { if (rawDescription.startsWith('"')) description = JSON.parse(rawDescription); } catch { /* keep */ }
        ctx.effect(() => skills.register({
          name,
          description: String(description).slice(0, 1200),
          content: body,
          source: 'bundled',
          resourceBase: { kind: 'directory', path: skillDir },
          invocation: { modelInvocable: true, userInvocable: true },
        }), `arcvista:skill:${name}`);
      }
    }
  } catch (error) {
    ctx.logger?.warn?.('arcvista bundled skill registration failed: %s', error?.message || error);
  }

  const dsh = createDshBridge(ctx);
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

  handler = createArcVistaHandler({ registry, llm, dataDir, picker, dsh, getWeb: () => web });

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
