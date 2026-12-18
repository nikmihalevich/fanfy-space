import 'server-only';
import {
  googleRedirectSchema,
  googleStartSchema,
} from '@fanfy/api-contracts/session';
import { readStageConfiguration } from '@/shared/api/index.server';

const headers = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
};
const failure = (status: number) => new Response(null, { status, headers });

export async function googleBridge(request: Request) {
  const config = readStageConfiguration();
  if (!config || process.env.FNF_GOOGLE_OAUTH_ENABLED !== '1')
    return failure(404);
  const { webOrigin, apiOrigin } = config;
  if (request.headers.get('host') !== new URL(webOrigin).host)
    return failure(403);
  const start = request.method === 'POST';
  if (!start && request.method !== 'GET') return failure(405);
  const upstream = new Headers();
  let body: string | undefined;
  if (start) {
    if (
      request.headers.get('origin') !== webOrigin ||
      request.headers.get('sec-fetch-site') === 'cross-site'
    )
      return failure(403);
    const size = Number(request.headers.get('content-length'));
    if (
      !(size > 0 && size <= 16384) ||
      request.headers.get('content-type') !== 'application/json'
    )
      return failure(400);
    const parsed = googleStartSchema.safeParse(
      await request.json().catch(() => null),
    );
    if (!parsed.success) return failure(400);
    body = JSON.stringify(parsed.data);
    upstream.set('origin', webOrigin);
    upstream.set('content-type', 'application/json');
  } else {
    const cookies = (request.headers.get('cookie') ?? '')
      .split(';')
      .map((part) => part.trim())
      .filter((part) => /^(?:fnf_session|__Host-fnf_google)=/.test(part));
    upstream.set('cookie', cookies.join('; '));
  }
  const result = (location: string, success: boolean) => {
    const response = new Response(null, {
      status: 303,
      headers: { ...headers, Location: location },
    });
    response.headers.append(
      'Set-Cookie',
      `__Host-fnf_login=${success ? 'ok' : 'failed'}; Path=/; Secure; SameSite=Lax; Max-Age=60`,
    );
    return response;
  };
  try {
    const path = start ? 'start' : `callback${new URL(request.url).search}`;
    const api = await fetch(`${apiOrigin}/api/auth/google/${path}`, {
      method: request.method,
      headers: upstream,
      body,
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(13000),
    });
    const cookies = api.headers.getSetCookie();
    if (start) {
      if (!api.ok) return failure(api.status === 429 ? 429 : 503);
      const cookie = cookies.find((value) =>
        value.startsWith('__Host-fnf_google='),
      );
      if (!cookie) return failure(503);
      return Response.json(googleRedirectSchema.parse(await api.json()), {
        headers: { ...headers, 'Set-Cookie': cookie },
      });
    }
    const location = api.headers.get('location');
    if (
      api.status === 303 &&
      location &&
      new URL(location).origin === webOrigin &&
      cookies.some((c) => c.startsWith('fnf_session='))
    ) {
      const response = result(location, true);
      for (const cookie of cookies)
        if (/^(?:fnf_session|__Host-fnf_google)=/.test(cookie))
          response.headers.append('Set-Cookie', cookie);
      return response;
    }
  } catch {
    // Код, URL и подробности обмена не должны попадать в журнал.
  }
  return start ? failure(503) : result(`${webOrigin}/`, false);
}
