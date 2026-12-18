'use client';

import { FlaskConical } from 'lucide-react';
import Link from 'next/link';

import { useCopy } from '@/shared/lib/i18n';
import { Notice } from '@/shared/ui/notice';
import { Select } from '@/shared/ui/select';

import type { PreviewOutcome } from '../../model/preview/preview-story';
import { previewCopy } from '../../config/preview/preview-copy';

export function PreviewNotice() {
  const t = useCopy(previewCopy);
  return (
    <Notice>
      <p className="flex items-center gap-2 font-medium">
        <FlaskConical aria-hidden="true" className="size-4 shrink-0" />
        {t('demo')}
      </p>
      <p>{t('demoHint')}</p>
      <p>
        {t('separated')}{' '}
        <Link
          href="/my-stories/"
          className="inline-flex min-h-11 items-center underline underline-offset-4"
        >
          {t('exit')}
        </Link>
      </p>
    </Notice>
  );
}

export function PreviewTools({
  outcome,
  change,
  disabled,
}: {
  outcome: PreviewOutcome;
  change: (outcome: PreviewOutcome) => void;
  disabled: boolean;
}) {
  const t = useCopy(previewCopy);
  return (
    <details className="rounded-xl border border-dashed border-border p-4 text-sm">
      <summary className="flex min-h-11 cursor-pointer items-center font-medium">
        {t('tools')}
      </summary>
      <div className="space-y-2 pt-3">
        <label htmlFor="preview-outcome">{t('outcome')}</label>
        <Select
          id="preview-outcome"
          value={outcome}
          disabled={disabled}
          className="h-auto min-h-11 py-2 text-base"
          onValueChange={(value) => {
            if (value === 'success' || value === 'error' || value === 'unknown')
              change(value);
          }}
          items={[
            { value: 'success', label: t('success') },
            { value: 'error', label: t('error') },
            { value: 'unknown', label: t('unknown') },
          ]}
        />
        <p className="text-muted-foreground">{t('toolsHint')}</p>
      </div>
    </details>
  );
}

export function PreviewUnavailable({
  status,
}: {
  status: 'loading' | 'unavailable' | 'damaged';
}) {
  const t = useCopy(previewCopy);
  if (status === 'loading') return <p role="status">{t('restoring')}</p>;
  return (
    <Notice role="alert" tone="danger">
      <p className="font-medium">{t('unavailable')}</p>
      <p>{status === 'damaged' ? t('damaged') : t('storageRequired')}</p>
    </Notice>
  );
}
