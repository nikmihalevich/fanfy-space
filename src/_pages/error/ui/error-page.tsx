'use client';

import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { errorCopy } from '../config/messages';

export function ErrorPage({ retry }: { retry: () => void }) {
  const t = useCopy(errorCopy);
  const c = useCopy(commonCopy);
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto flex min-h-dvh max-w-3xl flex-col items-start justify-center gap-6 px-5 py-12"
    >
      <h1 className="text-3xl font-bold">{t('title')}</h1>
      <p role="alert" className="text-muted-foreground">
        {t('hint')}
      </p>
      <Button onClick={retry}>{c('retry')}</Button>
    </main>
  );
}
