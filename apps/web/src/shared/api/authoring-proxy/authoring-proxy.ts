import 'server-only';
import { suggestionQuerySchema } from '@fanfy/api-contracts/authoring';

const paths: Record<
  string,
  {
    method: string;
    path: string;
    query?: 'id' | 'requestKey' | 'cursor';
    suffix?: string;
  }
> = {
  session: { method: 'GET', path: '/api/session' },
  'sales-access': { method: 'GET', path: '/api/sales/access' },
  store: { method: 'GET', path: '/api/sales/store' },
  orders: { method: 'GET', path: '/api/me/orders', query: 'cursor' },
  quote: { method: 'POST', path: '/api/sales/quote' },
  redeem: { method: 'POST', path: '/api/sales/redeem' },
  'test-payment': { method: 'POST', path: '/api/sales/test-payment' },
  suggestions: { method: 'GET', path: '/api/dictionary/suggestions' },
  'save-tags': {
    method: 'PUT',
    path: '/api/me/stories/',
    query: 'id',
    suffix: '/tags',
  },
  dictionary: { method: 'GET', path: '/api/admin/dictionary' },
  'dictionary-page': { method: 'POST', path: '/api/admin/dictionary/page' },
  console: { method: 'POST', path: '/api/admin/query' },
  'console-reveal': { method: 'POST', path: '/api/admin/reveal' },
  'console-change': { method: 'POST', path: '/api/admin/change' },
  'dictionary-preview': {
    method: 'POST',
    path: '/api/admin/dictionary/preview',
  },
  'dictionary-change': { method: 'POST', path: '/api/admin/dictionary' },
  workspace: { method: 'GET', path: '/api/me/creation-workspace' },
  consent: { method: 'GET', path: '/api/me/ai-consent?id=', query: 'id' },
  'save-consent': { method: 'PUT', path: '/api/me/ai-consent' },
  save: { method: 'PUT', path: '/api/me/creation-draft' },
  new: { method: 'POST', path: '/api/me/creation-draft/new' },
  start: { method: 'POST', path: '/api/generation-operations' },
  operation: {
    method: 'GET',
    path: '/api/generation-operations/',
    query: 'id',
  },
  find: {
    method: 'GET',
    path: '/api/me/generation-operations',
    query: 'requestKey',
  },
  story: { method: 'GET', path: '/api/me/stories/', query: 'id' },
  continuation: {
    method: 'GET',
    path: '/api/me/stories/',
    query: 'id',
    suffix: '/continuation',
  },
  'save-continuation': {
    method: 'PUT',
    path: '/api/me/stories/',
    query: 'id',
    suffix: '/continuation',
  },
  stories: { method: 'GET', path: '/api/me/stories', query: 'cursor' },
  'save-rewrite': {
    method: 'PUT',
    path: '/api/me/stories/',
    query: 'id',
    suffix: '/rewrite',
  },
  'decide-candidate': {
    method: 'PUT',
    path: '/api/me/stories/',
    query: 'id',
    suffix: '/rewrite/decision',
  },
  balance: { method: 'GET', path: '/api/me/chapter-balance' },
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

export async function authoringProxy(
  request: Request,
  context: { params: Promise<{ action: string }> },
  configuration: { webOrigin: string; apiOrigin: string } | null,
) {
  if (!configuration) return failure(404, 'RESOURCE_NOT_FOUND');
  const { action } = await context.params;
  if (
    action === 'test-payment' &&
    (process.env.NODE_ENV === 'production' ||
      new URL(configuration.apiOrigin).hostname !== '127.0.0.1')
  )
    return failure(404, 'RESOURCE_NOT_FOUND');
  const route = Object.hasOwn(paths, action) ? paths[action] : undefined;
  if (!route || route.method !== request.method)
    return failure(404, 'RESOURCE_NOT_FOUND');
  if (request.headers.get('host') !== new URL(configuration.webOrigin).host)
    return failure(403, 'CSRF_REJECTED');
  const mutation = request.method !== 'GET';
  if (
    mutation &&
    (request.headers.get('origin') !== configuration.webOrigin ||
      request.headers.get('sec-fetch-site') === 'cross-site')
  )
    return failure(403, 'CSRF_REJECTED');
  const query = new URL(request.url).searchParams;
  let path = route.path;
  if (action === 'suggestions') {
    if (
      query.size !== 3 ||
      !suggestionQuerySchema.safeParse(Object.fromEntries(query)).success
    )
      return failure(400, 'INVALID_REQUEST');
    path += `?${query}`;
  } else if (
    action === 'store' &&
    query.size === 1 &&
    /^[A-Z]{2,3}$/.test(query.get('preference') ?? '')
  ) {
    path += `?${query}`;
  } else if (route.query) {
    const value = query.get(route.query);
    if (route.query === 'cursor' && query.size === 0) {
      // Первая страница не требует курсора.
    } else {
      if (
        [...query.keys()].length !== 1 ||
        !value ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          value,
        )
      )
        return failure(400, 'INVALID_REQUEST');
      path +=
        route.query === 'id'
          ? value + (route.suffix ?? '')
          : `?${route.query}=${value}`;
    }
  } else if (query.size) return failure(400, 'INVALID_REQUEST');
  let body: string | undefined;
  if (mutation) {
    if (
      request.headers.get('content-type')?.split(';')[0] !== 'application/json'
    )
      return failure(400, 'INVALID_REQUEST');
    const reader = request.body?.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    if (reader) {
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 262144) {
            await reader.cancel();
            return failure(413, 'INVALID_REQUEST');
          }
          chunks.push(value);
        }
      } catch {
        return failure(400, 'INVALID_REQUEST');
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
      'idempotency-key',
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
    const upstream = await fetch(`${configuration.apiOrigin}${path}`, {
      method: route.method,
      body,
      headers: upstreamHeaders,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    const responseHeaders = new Headers(headers);
    responseHeaders.set('Content-Type', 'application/json');
    for (const cookie of upstream.headers.getSetCookie())
      responseHeaders.append('Set-Cookie', cookie);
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
