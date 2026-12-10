import { apiOrigin, sessionCookie } from '@/shared/api';

export { apiOrigin, sessionCookie };

export type BridgeContext = { params: Promise<{ parts: string[] }> };
export type BridgeOptions = {
  getApiOrigin: () => string | undefined;
  fetcher?: typeof fetch;
  timeoutMs?: number;
};

export const responseHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
};

export function failure(status: number, error: string) {
  return Response.json({ error }, { status, headers: responseHeaders });
}

export function createStoryReadBridge({
  getApiOrigin,
  fetcher = fetch,
  timeoutMs = 12_000,
}: BridgeOptions) {
  return async function readStory(request: Request, context: BridgeContext) {
    const { parts } = await context.params;
    const path = parts.join('/');
    const accountPath = parts.length === 1 && path === 'account';
    const myStoriesPath =
      parts.length === 3 && path === 'account/stories/summaries';
    const editablePath =
      parts.length === 3 &&
      parts[0] === 'account' &&
      parts[1] === 'stories' &&
      /^[1-9]\d{0,17}$/.test(parts[2]);
    if (
      !accountPath &&
      !myStoriesPath &&
      !editablePath &&
      (parts.length !== 2 ||
        parts[0] !== 'stories' ||
        !/^(?:summaries|[1-9]\d{0,17})$/.test(parts[1]))
    ) {
      return failure(404, 'Not found');
    }
    if (!['GET', 'HEAD'].includes(request.method)) {
      return Response.json(
        { error: 'Method not allowed' },
        { status: 405, headers: { ...responseHeaders, Allow: 'GET, HEAD' } },
      );
    }
    if (new URL(request.url).search) {
      return failure(400, 'Query parameters are not supported');
    }
    const origin = apiOrigin(getApiOrigin());
    if (!origin) return failure(503, 'API unavailable');

    const session = sessionCookie(request.headers);
    if (session === null) return failure(400, 'Ambiguous or invalid session');
    if ((accountPath || myStoriesPath || editablePath) && !session)
      return failure(401, 'Account session required');
    // Никакие входящие Authorization, Cookie, X-Fanfy-Session или bridge
    // не копируются. Сессия выводится только из однозначной штатной cookie.
    const headers = new Headers();
    if (session) headers.set('X-Fanfy-Session', session);

    try {
      const response = await fetcher(`${origin}/fanfy/api/${path}`, {
        method: 'GET',
        headers,
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.any([
          request.signal,
          AbortSignal.timeout(timeoutMs),
        ]),
      });
      if (
        (response.status >= 300 && response.status < 400) ||
        !/^application\/json(?:;|$)/i.test(
          response.headers.get('content-type') ?? '',
        )
      ) {
        await response.body?.cancel();
        return failure(502, 'Invalid API response');
      }
      if (request.method === 'HEAD') await response.body?.cancel();
      return new Response(request.method === 'HEAD' ? null : response.body, {
        status: response.status,
        headers: {
          ...responseHeaders,
          'Content-Type': 'application/json; charset=utf-8',
        },
      });
    } catch {
      return failure(502, 'API unavailable');
    }
  };
}
