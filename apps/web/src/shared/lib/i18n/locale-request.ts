import 'server-only';

import { cookies, headers } from 'next/headers';
import { cache } from 'react';

import { detectLocale, localeCookie } from './locale';

export const requestLocale = cache(async () => {
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  return detectLocale(
    cookieStore.get(localeCookie)?.value,
    headerStore.get('accept-language') ?? '',
  );
});
