import 'server-only';

import { headers } from 'next/headers';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import { ApiError, sessionCookie } from '@/shared/api';
import { canReadStory, readPublicStory } from '@/shared/api/index.server';

export const readerRequest = cache(async (id: string) => {
  // Авторское UUID-чтение отдаёт только оболочку, без cookie-зависимого SSR.
  if (/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id)) return undefined;
  if (!/^[1-9]\d{0,17}$/.test(id)) notFound();
  try {
    return await readPublicStory(id);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) return undefined;
  }
  const session = sessionCookie(await headers());
  if (!session) notFound();
  try {
    await canReadStory(id, session);
    // Владелец получает только оболочку: приватный текст загружает браузер.
    return undefined;
  } catch (error) {
    if (error instanceof ApiError && [401, 403, 404].includes(error.status))
      notFound();
    return undefined;
  }
});
