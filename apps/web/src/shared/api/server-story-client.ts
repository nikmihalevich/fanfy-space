import { ApiError } from './stories';
import type { Story, StorySummary } from './stories';

// Новый read API ещё не подключён. Не читаем старый upstream даже из local env.
export async function readPublicStory(id: string): Promise<Story> {
  if (!/^[1-9]\d{0,17}$/.test(id)) throw new ApiError(404);
  throw new ApiError(503);
}

export async function listPublicStories(): Promise<StorySummary[]> {
  throw new ApiError(503);
}

export async function canReadStory(id: string, session: string): Promise<void> {
  if (!/^[1-9]\d{0,17}$/.test(id)) throw new ApiError(404);
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(session)) throw new ApiError(400);
  throw new ApiError(503);
}
