/**
 * ArcVista v1 · Host half.
 *
 * v1.0.0 is the plugin/platform split foundation. This host plugin mounts the
 * stable ArcVista HTTP surface so the platform and future client can talk to
 * the local side; analyzers are migrated in subsequent iterations.
 */
export const inject = ['webServer'];

const VERSION = '1.0.0';

function json(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

export function apply(ctx, config = {}) {
  const handler = async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    if (!url.pathname.startsWith('/arcvista')) {
      json(res, 404, { error: 'not_found' });
      return;
    }

    const path = url.pathname.replace(/^\/arcvista/, '') || '/';
    if (path === '/' || path === '/health') {
      json(res, 200, {
        name: 'ArcVista',
        cn: '观界',
        version: VERSION,
        status: 'foundation',
        localFirst: true,
        capabilities: [],
        message: '插件端 v1 基础已挂载；分析能力按插件逐步接入。',
      });
      return;
    }

    json(res, 404, { error: 'not_found', path });
  };

  ctx.effect(
    () => ctx.webServer.register({ kind: 'prefix', path: '/arcvista', handler }),
    'arcvista:http-surface',
  );
}
