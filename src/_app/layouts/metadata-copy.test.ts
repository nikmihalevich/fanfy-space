import { expect, test } from 'vitest';

import { commonCopy, createCopy, locales } from '@/shared/lib/i18n';
import { metadataCopy } from './metadata-copy';

test.each(locales)(
  'название проекта едино в метаданных и подписи главной: %s',
  (locale) => {
    const metadata = createCopy(metadataCopy, locale);
    const common = createCopy(commonCopy, locale);
    for (const key of [
      'home',
      'library',
      'uiKit',
      'myStories',
      'create',
      'edit',
      'reader',
      'preview',
    ] as const) {
      expect(metadata(key)).toMatch(/ — Fanfy Space$/);
    }
    expect(metadata('homeDescription')).toContain('Fanfy Space');
    expect(metadata('libraryDescription')).toContain('Fanfy Space');
    expect(common('homeLabel')).toMatch(/^Fanfy Space — /);
  },
);
