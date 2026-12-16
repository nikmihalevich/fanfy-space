import 'server-only';

import { cache } from 'react';
import { requestLocale } from '@/shared/lib/i18n/index.server';
import { readPublicCatalog } from '@/shared/api/index.server';
import type { CatalogQuery } from '@fanfy/api-contracts/reading';

export const publicCatalog = cache(
  async (query: Partial<CatalogQuery> = {}) => {
    try {
      const locale = await requestLocale();
      return await readPublicCatalog({ ...query, locale });
    } catch {
      // Dev без backend и явный клиентский повтор остаются рабочими.
      return undefined;
    }
  },
);
