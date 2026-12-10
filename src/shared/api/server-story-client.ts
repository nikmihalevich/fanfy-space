import { ApiError, isStory, isSummary } from './stories';
import type { Story, StorySummary } from './stories';
import { apiOrigin } from './api-boundary';

export function createServerStoryClient({
  getApiOrigin,
  fetcher = fetch,
  timeoutMs = 12_000,
}: {
  getApiOrigin: () => string | undefined;
  fetcher?: typeof fetch;
  timeoutMs?: number;
}) {
  async function request(path: string, session?: string): Promise<unknown> {
    const origin = apiOrigin(getApiOrigin());
    if (!origin) throw new ApiError(503);
    // У Python ограничено число потоков: idle keep-alive SSR не должен занимать
    // слоты параллельных пользовательских запросов.
    const headers = new Headers({ Connection: 'close' });
    if (session) headers.set('X-Fanfy-Session', session);
    const response = await fetcher(`${origin}/fanfy/api/${path}`, {
      headers,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new ApiError(response.status);
    }
    if (
      !/^application\/json(?:;|$)/i.test(
        response.headers.get('content-type') ?? '',
      )
    ) {
      await response.body?.cancel();
      throw new ApiError(502);
    }
    return response.json();
  }

  async function readStory(id: string, session?: string): Promise<Story> {
    if (!/^[1-9]\d{0,17}$/.test(id)) throw new ApiError(404);
    if (session && !/^[A-Za-z0-9_-]{1,128}$/.test(session))
      throw new ApiError(400);
    const value = await request(`stories/${id}`, session);
    if (!isStory(value) || String(value.id) !== id) throw new ApiError(502);
    return value;
  }

  return {
    // У публичных методов намеренно нет аргумента сессии.
    readPublicStory: (id: string) => readStory(id),
    async listPublicStories(): Promise<StorySummary[]> {
      const value = await request('stories/summaries');
      if (!Array.isArray(value) || !value.every(isSummary))
        throw new ApiError(502);
      return value;
    },
    async canReadStory(id: string, session: string) {
      // Приватный ответ не возвращается в RSC, метаданные или сериализацию.
      await readStory(id, session);
    },
  };
}
