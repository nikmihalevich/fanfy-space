'use client';

import type { ContinuationDraftModel } from '../model/use-continuation-draft';
import { useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { Textarea } from '@/shared/ui/textarea';
import { Notice } from '@/shared/ui/notice';
import { continuationCopy } from '../config/continuation-copy';

export function ContinuationForm({
  model,
  available,
  reserved,
  failed,
  reload,
}: {
  model: ContinuationDraftModel;
  available: number;
  reserved: number;
  failed: boolean;
  reload: () => void;
}) {
  const t = useCopy(continuationCopy);
  const blocked =
    model.busy ||
    Boolean(model.pendingStart || model.pendingSave) ||
    model.status === 'conflict';
  return (
    <section
      aria-label={t('start')}
      className="space-y-4 rounded-2xl border border-border bg-background p-4 sm:p-8"
    >
      {failed && <Notice role="status">{t('failed')}</Notice>}
      {!model.storage && <Notice role="alert">{t('storage')}</Notice>}
      {model.backup && !blocked && (
        <Notice>
          <p>{t('backup')}</p>
          <Button variant="outline" onClick={model.restore}>
            {t('restore')}
          </Button>
        </Notice>
      )}
      <div className="space-y-2">
        <label
          htmlFor="continuation-instructions"
          className="block font-medium"
        >
          {t('label')}
        </label>
        <Textarea
          id="continuation-instructions"
          value={model.instructions}
          maxLength={10_000}
          className="min-h-32 text-base"
          disabled={
            Boolean(model.pendingStart) ||
            model.launching ||
            model.status === 'conflict' ||
            model.status === 'saveError'
          }
          aria-describedby="continuation-hint continuation-save"
          onChange={(event) => model.edit(event.target.value)}
        />
        <p id="continuation-hint" className="text-sm text-muted-foreground">
          {t('optional')}
        </p>
        <p
          id="continuation-save"
          role="status"
          className="text-sm text-muted-foreground"
        >
          {t(model.status)}
        </p>
      </div>
      {model.message && <Notice role="alert">{t(model.message)}</Notice>}
      <p className="text-sm text-muted-foreground">
        {t('balance', { count: available })}
      </p>
      <div className="flex flex-wrap gap-3">
        {model.pendingStart ? (
          <Button
            disabled={model.busy || !model.storage}
            onClick={() => void model.start()}
          >
            {t('check')}
          </Button>
        ) : model.status === 'saveError' ? (
          <Button disabled={model.busy} onClick={() => void model.save()}>
            {t('check')}
          </Button>
        ) : (
          <Button
            disabled={
              blocked || !model.storage || reserved > 0 || available < 1
            }
            onClick={() => void model.start()}
          >
            {t(model.busy ? 'starting' : 'start')}
          </Button>
        )}
        {model.status === 'conflict' && (
          <Button variant="outline" onClick={reload}>
            {t('reload')}
          </Button>
        )}
      </div>
      {reserved > 0 && <p role="status">{t('active')}</p>}
      {available < 1 && !reserved && <p role="status">{t('insufficient')}</p>}
    </section>
  );
}
