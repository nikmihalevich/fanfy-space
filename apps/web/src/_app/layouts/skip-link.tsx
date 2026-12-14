'use client';

import { commonCopy, useCopy } from '@/shared/lib/i18n';

export function SkipLink() {
  const t = useCopy(commonCopy);
  return (
    <a
      href="#main-content"
      className="sr-only z-50 rounded-md bg-surface px-4 py-3 text-foreground focus:not-sr-only focus:fixed focus:top-4 focus:left-4"
    >
      {t('skip')}
    </a>
  );
}
