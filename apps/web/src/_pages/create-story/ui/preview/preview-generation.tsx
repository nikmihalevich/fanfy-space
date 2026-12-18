'use client';

import { LoaderCircle, Sparkles } from 'lucide-react';

import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';

import type { PreviewJob } from '../../model/preview/preview-story';
import { previewCopy } from '../../config/preview/preview-copy';

export function PreviewGeneration({
  job,
  retry,
  check,
  edit,
}: {
  job: PreviewJob;
  retry: () => void;
  check: () => void;
  edit: () => void;
}) {
  const t = useCopy(previewCopy);
  const c = useCopy(commonCopy);
  const first = job.kind === 'first';
  return (
    <section
      aria-label={t('preparingLabel')}
      className="space-y-5 rounded-2xl border border-border bg-background p-5 [overflow-wrap:anywhere] sm:p-8"
    >
      {job.status === 'pending' ? (
        <div role="status" className="flex items-start gap-4">
          <LoaderCircle
            aria-hidden="true"
            className="mt-1 size-6 shrink-0 animate-spin text-primary motion-reduce:animate-none"
          />
          <div className="space-y-2">
            <h2 className="text-xl font-medium">
              {first
                ? t('preparingFirst')
                : job.kind === 'rewrite'
                  ? t('preparingAlternative')
                  : t('preparingNext')}
            </h2>
            <p className="text-muted-foreground">
              {first ? t('preparingFirstHint') : t('preparingNextHint')}
            </p>
            <p className="text-sm text-muted-foreground">{t('waitingHint')}</p>
          </div>
        </div>
      ) : (
        <Notice
          role="alert"
          tone={job.status === 'failed' ? 'danger' : 'neutral'}
        >
          <h2 className="text-lg font-medium">
            {job.status === 'failed' ? t('failed') : t('lostTitle')}
          </h2>
          <p>{job.status === 'failed' ? t('failedHint') : t('lostHint')}</p>
          <div className="flex flex-wrap gap-3 pt-2">
            {job.status === 'unknown' ? (
              <Button className="max-w-full" onClick={check}>
                {c('check')}
              </Button>
            ) : (
              <>
                <Button
                  className="max-w-full"
                  onClick={retry}
                  leadingIcon={<Sparkles />}
                >
                  {t('retry')}
                </Button>
                <Button className="max-w-full" variant="outline" onClick={edit}>
                  {first ? t('backSettings') : t('changeInstruction')}
                </Button>
              </>
            )}
          </div>
        </Notice>
      )}
      {job.instruction && (
        <details className="border-t border-border pt-3 text-sm">
          <summary className="min-h-11 cursor-pointer py-3 font-medium">
            {t('yourInstruction')}
          </summary>
          <p className="pt-2 [overflow-wrap:anywhere] whitespace-pre-wrap text-muted-foreground">
            {job.instruction}
          </p>
        </details>
      )}
    </section>
  );
}
