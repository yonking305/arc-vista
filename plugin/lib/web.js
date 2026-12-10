/**
 * Local-only browser entry for ArcVista. The DSH panel is the primary client;
 * this server exposes the same UI and API on a random loopback port protected
 * by a per-boot bearer token.
 */
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const STATIC = new Map([
  ['/', ['web/index.html', 'text/html; charset=utf-8']],
  ['/arcvista/web/shell.js', ['web/shell.js', 'text/javascript; charset=utf-8']],
  ['/arcvista/web/render.js', ['web/render.js', 'text/javascript; charset=utf-8']],
  ['/arcvista/web/client.js', ['client.js', 'text/javascript; charset=utf-8']],
  ['/arcvista/web/standalone.css', ['web/standalone.css', 'text/css; charset=utf-8']],
  ['/arcvista/web/vendor/react.production.min.js', ['web/vendor/react.production.min.js', 'text/javascript; charset=utf-8']],
  ['/arcvista/web/vendor/react-dom.production.min.js', ['web/vendor/react-dom.production.min.js', 'text/javascript; charset=utf-8']],
  ['/arcvista/web/vendor/LICENSE.react', ['web/vendor/LICENSE.react', 'text/plain; charset=utf-8']],
]);

function securityHeaders() {
  return {
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY',
  };
}

function tokenMatches(provided, token) {
  const left = Buffer.from(String(provided || ''));
  const right = Buffer.from(token);
  return left.length === right.length && timingSafeEqual(left, right);
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...securityHeaders() });
  res.end(JSON.stringify(body));
}

export async function startArcVistaWeb({ root, getHandler, host = '127.0.0.1', port = 0 }) {
  const token = randomBytes(32).toString('hex');
  const pluginRoot = path.resolve(root);
  let portActual = 0;

  const server = createServer(async (req, res) => {
    let url;
    try {
      url = new URL(req.url || '/', 'http://127.0.0.1');
    } catch {
      sendJson(res, 400, { error: 'invalid_url' });
      return;
    }
    const pathname = url.pathname;
    const protectedPath = pathname === '/arcvista/health' || pathname.startsWith('/arcvista/api');
    if (protectedPath) {
      // The panel authenticates with a header; an <iframe> (native Archify
      // artifact) can only pass the token as a query parameter.
      const provided = req.headers['x-arcvista-token'] || url.searchParams.get('token') || '';
      if (!tokenMatches(provided, token)) {
        sendJson(res, 401, { error: 'token_required' });
        return;
      }
      let handler = null;
      try { handler = getHandler?.() || null; } catch { handler = null; }
      if (!handler) {
        sendJson(res, 503, { error: 'web_handler_unavailable' });
        return;
      }
      try {
        await handler(req, res);
      } catch (error) {
        if (!res.headersSent) sendJson(res, 500, { error: 'handler_failed', message: String(error?.message || error) });
        else res.end();
      }
      return;
    }

    const entry = STATIC.get(pathname);
    if (!entry) {
      sendJson(res, 404, { error: 'not_found' });
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { error: 'method_not_allowed' });
      return;
    }
    let body;
    try {
      body = await readFile(path.join(pluginRoot, entry[0]));
    } catch {
      sendJson(res, 404, { error: 'not_found' });
      return;
    }
    res.writeHead(200, {
      'content-type': entry[1],
      'cache-control': 'no-store',
      ...securityHeaders(),
    });
    if (req.method === 'HEAD') res.end();
    else res.end(body);
  });

  const listen = (targetPort) => new Promise((resolve, reject) => {
    const onError = (error) => { server.off('listening', onListening); reject(error); };
    const onListening = () => { server.off('error', onError); resolve(); };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(targetPort, host);
  });
  try {
    await listen(port);
  } catch (error) {
    if (port !== 0 && error?.code === 'EADDRINUSE') await listen(0);
    else throw error;
  }
  const address = server.address();
  portActual = typeof address === 'object' && address ? address.port : 0;
  const url = `http://${host}:${portActual}/`;

  function urlFor({ projectId, tab, theme } = {}) {
    const target = new URL(url);
    target.searchParams.set('token', token);
    if (projectId) target.searchParams.set('project', String(projectId).slice(0, 200));
    if (tab) target.searchParams.set('tab', String(tab).slice(0, 40));
    if (theme) target.searchParams.set('theme', String(theme).slice(0, 20));
    return target.href;
  }

  async function close() {
    await new Promise((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections?.();
    });
  }

  return { url, token, port: portActual, urlFor, close, server };
}
