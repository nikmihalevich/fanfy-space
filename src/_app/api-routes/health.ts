import { buildCommit } from '@/shared/config';
import { apiOrigin, responseHeaders } from './story-read-bridge';

export function createHealthCheck({
  getApiOrigin,
  fetcher = fetch,
}: {
  getApiOrigin: () => string | undefined;
  fetcher?: typeof fetch;
}) {
  return async function health() {
    const origin = apiOrigin(getApiOrigin());
    let ok = false;
    if (origin) {
      try {
        const response = await fetcher(
          `${origin}/fanfy/api/stories/summaries`,
          {
            cache: 'no-store',
            redirect: 'error',
            signal: AbortSignal.timeout(3_000),
          },
        );
        ok =
          response.ok &&
          /^application\/json(?:;|$)/i.test(
            response.headers.get('content-type') ?? '',
          );
        await response.body?.cancel();
      } catch {
        // Диагностика не раскрывает адреса, данные или текст сетевой ошибки.
      }
    }
    return Response.json(
      { ok, commit: buildCommit() },
      { status: ok ? 200 : 503, headers: responseHeaders },
    );
  };
}
