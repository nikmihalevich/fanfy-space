'use client';

import { FileCheck2, HardDrive, Save } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { Button, buttonVariants } from '@/shared/ui/button';
import { formCopy } from '../config/form-copy';

export function CreationSavePanel({
  accountId,
  pending,
  saved,
  busy,
  clear,
  finish,
}: {
  accountId: number;
  pending: boolean;
  saved: number | null;
  busy: boolean;
  clear: () => void;
  finish: () => void;
}) {
  const t = useCopy(formCopy);
  const c = useCopy(commonCopy);
  const [confirmClear, setConfirmClear] = useState(false);
  return (
    <aside
      aria-label={t('saveTitle')}
      className="min-w-0 space-y-5 rounded-2xl border border-border bg-background p-5 lg:sticky lg:top-6"
    >
      <div className="space-y-2">
        <h2 className="text-lg font-medium">{t('saveTitle')}</h2>
        <p className="text-sm text-muted-foreground">{t('saveHint')}</p>
      </div>
      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <FileCheck2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        {t('noGeneration')}
      </p>
      <div className="space-y-3 border-t border-border pt-4">
        {saved ? (
          <Link
            href={`/stories/${saved}/`}
            onNavigate={finish}
            className={buttonVariants({ className: 'w-full' })}
          >
            {t('openSaved')}
          </Link>
        ) : (
          <div className="flex flex-col gap-2">
            <Button
              type="submit"
              loading={busy}
              loadingLabel={t('savingStory')}
              leadingIcon={<Save className="size-4" />}
            >
              {pending ? t('repeatRequest') : c('create')}
            </Button>
            {!pending && (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => setConfirmClear(true)}
              >
                {t('clearDraft')}
              </Button>
            )}
          </div>
        )}
        {confirmClear && !pending && (
          <section
            aria-label={t('clearLabel')}
            className="space-y-3 border-t border-border pt-4"
          >
            <p>{t('clearQuestion')}</p>
            <div className="flex flex-wrap gap-3">
              <Button
                variant="destructive"
                onClick={() => {
                  clear();
                  setConfirmClear(false);
                }}
              >
                {t('clearConfirm')}
              </Button>
              <Button variant="outline" onClick={() => setConfirmClear(false)}>
                {c('cancel')}
              </Button>
            </div>
          </section>
        )}
      </div>
      <div className="space-y-2 border-t border-border pt-4 text-sm text-muted-foreground">
        <p className="flex items-center gap-2 font-medium">
          <HardDrive aria-hidden="true" className="size-4 shrink-0" />
          {t('localDraft')}
        </p>
        <p role="status">{pending ? t('pendingStatus') : t('draftStatus')}</p>
        <p>{t('accountHint', { id: accountId })}</p>
      </div>
    </aside>
  );
}
