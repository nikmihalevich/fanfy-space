'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

import { createCopy, useLocaleSettings } from '@/shared/lib/i18n';

import { metadataCopy } from './metadata-copy';

export function DocumentLocale() {
  const { locale } = useLocaleSettings();
  const pathname = usePathname();
  useEffect(() => {
    const t = createCopy(metadataCopy, locale);
    for (const [key, values] of Object.entries(metadataCopy)) {
      if (
        key !== 'description' &&
        values.some((text) => text === document.title)
      ) {
        document.title = t(key as keyof typeof metadataCopy);
        break;
      }
    }
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute('content', t('description'));
  }, [locale, pathname]);
  return null;
}
