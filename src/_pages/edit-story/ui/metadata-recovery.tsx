'use client';

import type { StoryMetadata } from '@/shared/api';
import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';

import { ServerMetadata } from './server-metadata';
import { editCopy } from '../config/messages';

export function MetadataRecovery({
  mode,
  latest,
  busy,
  compare,
  rebase,
}: {
  mode: 'editing' | 'unknown' | 'conflict';
  latest: StoryMetadata | null;
  busy: boolean;
  compare: () => void;
  rebase: () => void;
}) {
  const t = useCopy(editCopy);
  const c = useCopy(commonCopy);
  if (mode === 'editing') return null;
  if (mode === 'unknown')
    return (
      <Notice role="status">
        <p className="font-medium">{t('pending')}</p>
        <p>{t('pendingHint')}</p>
        <Button variant="outline" disabled={busy} onClick={compare}>
          {c('check')}
        </Button>
      </Notice>
    );
  return (
    <section
      aria-label={t('conflict')}
      className="space-y-5 rounded-2xl border border-border bg-background p-5 sm:p-6"
    >
      <div className="space-y-2">
        <h2 className="text-lg font-medium">{t('conflict')}</h2>
        <p className="text-sm text-muted-foreground">{t('conflictHint')}</p>
      </div>
      {!latest ? (
        <Button variant="outline" disabled={busy} onClick={compare}>
          {t('loadLatest')}
        </Button>
      ) : (
        <>
          <ServerMetadata story={latest} />
          <Notice>
            <p>{t('rebaseHint')}</p>
          </Notice>
          <div className="flex flex-wrap gap-3">
            <Button variant="outline" disabled={busy} onClick={rebase}>
              {t('keepFields')}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={compare}>
              {t('refreshLatest')}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
