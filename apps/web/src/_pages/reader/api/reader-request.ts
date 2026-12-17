import 'server-only';

import { headers } from 'next/headers';
import { cache } from 'react';
import { requestLocale } from '@/shared/lib/i18n/index.server';
import { notFound } from 'next/navigation';
import { ApiError, sessionCookie } from '@/shared/api';
import { canReadStory, readPublicStory } from '@/shared/api/index.server';
import { publicStoryIdSchema } from '@fanfy/api-contracts/reading';

export const readerRequest = cache(async (id: string) => {
  if (!publicStoryIdSchema.safeParse(id).success) notFound();
  try {
    return await readPublicStory(id, await requestLocale());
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
