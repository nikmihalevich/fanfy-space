'use client';

import { HardDrive, Save } from 'lucide-react';

import { useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { editCopy } from '../config/messages';

export function MetadataSavePanel({
  accountId,
  revision,
  mode,
  pending,
  unsaved,
  busy,
}: {
  accountId: number;
  revision: number;
  mode: 'editing' | 'unknown' | 'conflict';
  pending: boolean;
  unsaved: boolean;
  busy: boolean;
}) {
  const t = useCopy(editCopy);
  return (
    <aside
      aria-label={t('saveTitle')}
      className="min-w-0 space-y-5 rounded-2xl border border-border bg-background p-5 lg:sticky lg:top-6"
    >
      <div className="space-y-2">
        <h2 className="text-lg font-medium">{t('saveTitle')}</h2>
        <p className="text-sm text-muted-foreground">{t('saveHint')}</p>
      </div>
      <p className="text-sm font-medium">
        {mode === 'conflict'
          ? t('resolveFirst')
          : pending
            ? t('awaiting')
            : unsaved
              ? t('unsaved')
              : t('clean')}
      </p>
      {mode !== 'conflict' && (
        <Button
          type="submit"
          loading={busy}
          loadingLabel={t('saving')}
          leadingIcon={<Save className="size-4" />}
          className="w-full"
        >
          {pending ? t('repeat') : t('save')}
        </Button>
      )}
      <div className="space-y-2 border-t border-border pt-4 text-sm text-muted-foreground">
        <p className="flex items-center gap-2 font-medium">
          <HardDrive aria-hidden="true" className="size-4 shrink-0" />
          {t('localDraft')}
        </p>
        <p>{t('localDraftHint')}</p>
        <p>{t('localNotServer')}</p>
        <p className="[overflow-wrap:anywhere]">
          {t('revision', { id: accountId, revision })}
        </p>
      </div>
    </aside>
  );
}
