import 'server-only';

import { cache } from 'react';
import { listPublicStories } from '@/shared/api/index.server';

export const publicCatalog = cache(async () => {
  try {
    return await listPublicStories();
  } catch {
    // Dev без backend и явный клиентский повтор остаются рабочими.
    return undefined;
  }
});
