import { expect, test, vi } from 'vitest';

import { commonCopy } from './messages';
import { createCopy, locales } from './locale';
import type { Catalog } from './locale';

// Проверяем реальные словари всех страниц, не тестовый набор переводов.
const modules = import.meta.glob('../../../_pages/**/config/*copy.ts', {
  eager: true,
});
const messages = import.meta.glob('../../../_pages/**/config/messages.ts', {
  eager: true,
});
const metadata = import.meta.glob('../../../_app/layouts/metadata-copy.ts', {
  eager: true,
});

test('каждый ключ имеет четыре непустых перевода с одинаковыми ICU-параметрами', () => {
  const error = vi.spyOn(console, 'error');
  const catalogs: Catalog[] = [commonCopy];
  for (const entry of Object.values({
    ...modules,
    ...import.meta.glob('../../../features/buy-chapters/config/*.ts', {
      eager: true,
    }),
    ...messages,
    ...metadata,
  })) {
    expect(entry).toBeTypeOf('object');
    for (const catalog of Object.values(entry as Record<string, Catalog>))
      catalogs.push(catalog);
  }
  expect(catalogs.length).toBeGreaterThan(10);
  const parameters = (message: string) =>
    [
      ...new Set(
        [...message.matchAll(/\{(\w+)\s*[,}]/g)].map((match) => match[1]),
      ),
    ].sort();
  for (const catalog of catalogs) {
    for (const translations of Object.values(catalog)) {
      expect(translations).toHaveLength(4);
      for (const translation of translations) {
        expect(translation.trim()).not.toBe('');
        expect(parameters(translation)).toEqual(parameters(translations[0]));
      }
    }
    for (const locale of locales) {
      const t = createCopy(catalog, locale);
      for (const key of Object.keys(catalog)) {
        for (const count of [0, 1, 2, 5, 21])
          expect(
            t(key, {
              count,
              n: count,
              code: 'PROMO',
              time: '02:00:00',
              id: 1,
              revision: 1,
              number: 2,
              current: 1,
              total: 3,
              limit: 10_000,
              title: 'USER_TITLE',
              language: 'USER_LANGUAGE',
            }),
          ).not.toBe(key);
      }
    }
  }
  expect(error).not.toHaveBeenCalled();
});
