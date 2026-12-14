export const responseHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
};

type RouteContext = { params: Promise<{ parts: string[] }> };

// Сохраняем состояния экранов, но не направляем запросы в удалённый backend.
export async function unavailableApi(request: Request, context: RouteContext) {
  const { parts } = await context.params;
  const path = parts.join('/');
  const readable =
    path === 'stories/summaries' ||
    path === 'account/stories/summaries' ||
    (parts.length === 2 &&
      parts[0] === 'stories' &&
      /^[1-9]\d{0,17}$/.test(parts[1]));
  const status =
    readable && ['GET', 'HEAD'].includes(request.method) ? 503 : 404;
  return new Response(
    request.method === 'HEAD'
      ? null
      : JSON.stringify({
          error: status === 503 ? 'API unavailable' : 'Not found',
        }),
    {
      status,
      headers: {
        ...responseHeaders,
        'Content-Type': 'application/json; charset=utf-8',
      },
    },
  );
}
