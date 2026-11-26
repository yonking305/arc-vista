/**
 * ArcVista v1 · Host half.
 *
 * Local project registry, read-only scan, optional DSH model enrichment,
 * .arcvista snapshot artifacts and platform sync, exposed under /arcvista.
 */
import os from 'node:os';
import path from 'node:path';
import { ProjectRegistry } from './lib/registry.js';
import { createLlmBridge } from './lib/llm.js';
import { createArcVistaHandler } from './lib/http.js';
import { createDshBridge } from './lib/dsh.js';

export const inject = ['webServer'];

export function apply(ctx, config = {}) {
  const dataDir = path.resolve(
    config.dataDir ||
    process.env.ARCVISTA_DATA ||
    path.join(os.homedir(), '.dsh', 'arcvista'),
  );
  const registry = new ProjectRegistry(dataDir);
  const llm = createLlmBridge(ctx);

  let picker = null;
  try {
    picker = ctx.get('directoryPicker')?.capability?.() || null;
  } catch {
    picker = null;
  }

  const dsh = createDshBridge(ctx);
  const handler = createArcVistaHandler({ registry, llm, dataDir, picker, dsh });

  ctx.effect(
    () => ctx.webServer.register({ kind: 'prefix', path: '/arcvista', handler }),
    'arcvista:http',
  );

  // Warm the registry early; requests also await init(), so this is best-effort.
  registry.init().catch((error) => {
    ctx.logger?.warn?.('arcvista registry init failed: %s', error?.message || error);
  });
}
