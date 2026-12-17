export const responseHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
};

type RouteContext = { params: Promise<{ parts: string[] }> };

// Сохраняем состояния экранов, но не направляем запросы в удалённый backend.
export const unavailableApi: (
  request: Request,
  context: RouteContext,
) => Promise<Response> = async (request) => {
  const status = 404;
  return new Response(
    request.method === 'HEAD'
      ? null
      : JSON.stringify({
          error: 'Not found',
        }),
    {
      status,
      headers: {
        ...responseHeaders,
        'Content-Type': 'application/json; charset=utf-8',
      },
    },
  );
};
