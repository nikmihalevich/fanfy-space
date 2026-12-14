'use client';

import { SiteFooter } from '@/widgets/site-footer';
import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { errorCopy } from '../config/messages';

export function ErrorPage({ retry }: { retry: () => void }) {
  const t = useCopy(errorCopy);
  const c = useCopy(commonCopy);
  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-start justify-center gap-6 px-5 py-12"
      >
        <h1 className="text-3xl font-bold">{t('title')}</h1>
        <p role="alert" className="text-muted-foreground">
          {t('hint')}
        </p>
        <Button onClick={retry}>{c('retry')}</Button>
      </main>
      <SiteFooter />
    </div>
  );
}
