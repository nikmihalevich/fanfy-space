'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

import { createCopy, useLocaleSettings } from '@/shared/lib/i18n';

import { metadataCopy } from './metadata-copy';

export function DocumentLocale() {
  const { locale } = useLocaleSettings();
  const pathname = usePathname();
  useEffect(() => {
    if (
      document
        .querySelector('meta[property="og:type"]')
        ?.getAttribute('content') === 'book'
    )
      return;
    const t = createCopy(metadataCopy, locale);
    const translateKnown = (value: string) => {
      for (const [key, values] of Object.entries(metadataCopy)) {
        if (values.includes(value)) return t(key as keyof typeof metadataCopy);
      }
      // Названия и выдержки книг не являются переводами интерфейса.
      return value;
    };
    document.title = translateKnown(document.title);
    for (const element of document.querySelectorAll(
      'meta[name="description"], meta[property="og:title"], meta[property="og:description"], meta[name="twitter:title"], meta[name="twitter:description"]',
    )) {
      const current = element.getAttribute('content') ?? '';
      const translated = translateKnown(current);
      if (current !== translated) element.setAttribute('content', translated);
    }
  }, [locale, pathname]);
  return null;
}
