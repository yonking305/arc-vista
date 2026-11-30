/**
 * Probe the platform's public health endpoint from the local Host.
 * Keeping this on the host avoids browser CORS and lets the plugin report
 * reachability even when the platform is on a different port.
 */
export async function probePlatformHealth(baseUrl, options = {}) {
  const started = Date.now();
  let target;
  try {
    target = new URL('/api/health', String(baseUrl).endsWith('/') ? baseUrl : `${baseUrl}/`);
  } catch {
    return { ok: false, status: 'invalid_url', error: 'invalid_platform_url', checkedAt: new Date().toISOString() };
  }
  if (!['http:', 'https:'].includes(target.protocol)) {
    return { ok: false, status: 'invalid_url', error: 'unsupported_protocol', checkedAt: new Date().toISOString() };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs || 4000);
  try {
    const response = await fetch(target, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: controller.signal,
    });
    const text = await response.text();
    let body = null;
    try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 300) }; }
    return {
      ok: response.ok,
      status: response.ok ? 'online' : 'offline',
      httpStatus: response.status,
      latencyMs: Date.now() - started,
      version: body?.version || null,
      service: body?.name || body?.service || null,
      checkedAt: new Date().toISOString(),
      error: response.ok ? null : `http_${response.status}`,
    };
  } catch (error) {
    return {
      ok: false,
      status: 'offline',
      httpStatus: null,
      latencyMs: Date.now() - started,
      checkedAt: new Date().toISOString(),
      error: String(error?.message || error).slice(0, 300),
    };
  } finally {
    clearTimeout(timeout);
  }
}
