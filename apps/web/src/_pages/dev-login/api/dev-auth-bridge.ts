import 'server-only';
import { readDevWebConfiguration } from '../config/dev-configuration';

const paths: Record<string, { method: string; path: string }> = {
  login: { method: 'POST', path: '/api/dev/login' },
  session: { method: 'GET', path: '/api/session' },
  me: { method: 'GET', path: '/api/me' },
  logout: { method: 'POST', path: '/api/logout' },
};
const headers = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};
const failure = (status: number, code: string) =>
  Response.json({ error: { code } }, { status, headers });

export async function devAuthBridge(
  request: Request,
  context: { params: Promise<{ action: string }> },
) {
  const configuration = readDevWebConfiguration();
  if (!configuration) return failure(404, 'RESOURCE_NOT_FOUND');
  const { action } = await context.params;
  const route = Object.hasOwn(paths, action) ? paths[action] : undefined;
  if (!route || route.method !== request.method)
    return failure(404, 'RESOURCE_NOT_FOUND');
  if (request.headers.get('host') !== new URL(configuration.webOrigin).host) {
    return failure(403, 'CSRF_REJECTED');
  }
  if (
    request.method === 'POST' &&
    (request.headers.get('origin') !== configuration.webOrigin ||
      request.headers.get('sec-fetch-site') === 'cross-site')
  )
    return failure(403, 'CSRF_REJECTED');
  if (new URL(request.url).search) return failure(400, 'INVALID_REQUEST');
  if (
    request.method === 'POST' &&
    request.headers.get('content-type')?.split(';')[0] !== 'application/json'
  ) {
    return failure(400, 'INVALID_REQUEST');
  }
  let body: string | undefined;
  if (request.method === 'POST') {
    // Ограничиваем чтение потока до выделения большого буфера.
    const reader = request.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (reader) {
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 1024) {
            await reader.cancel();
            return failure(400, 'INVALID_REQUEST');
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
    }
    body = Buffer.concat(chunks).toString('utf8');
  }
  try {
    const upstreamHeaders = new Headers();
    for (const name of [
      'origin',
      'content-type',
      'x-csrf-token',
      'sec-fetch-site',
    ]) {
      const value = request.headers.get(name);
      if (value) upstreamHeaders.set(name, value);
    }
    const cookies = (request.headers.get('cookie') ?? '')
      .split(';')
      .map((cookie) => cookie.trim())
      .filter((cookie) => cookie.startsWith('fnf_session='));
    if (cookies.length) upstreamHeaders.set('cookie', cookies.join('; '));
    const upstream = await fetch(`${configuration.apiOrigin}${route.path}`, {
      method: route.method,
      body,
      headers: upstreamHeaders,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    const responseHeaders = new Headers(headers);
    responseHeaders.set('Content-Type', 'application/json');
    for (const cookie of upstream.headers.getSetCookie()) {
      responseHeaders.append('Set-Cookie', cookie);
    }
    return new Response(
      upstream.status === 204 ? null : await upstream.text(),
      {
        status: upstream.status,
        headers: responseHeaders,
      },
    );
  } catch {
    return failure(503, 'SERVICE_UNAVAILABLE');
  }
}
