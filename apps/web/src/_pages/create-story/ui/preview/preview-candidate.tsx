'use client';

import { useState } from 'react';
import type { Ref } from 'react';

import { useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';

import type { PreviewChapter } from '../../model/preview/preview-story';
import { previewCopy } from '../../config/preview/preview-copy';

export function PreviewCandidate({
  original,
  candidate,
  headingRef,
  decide,
}: {
  original: PreviewChapter;
  candidate: PreviewChapter;
  headingRef: Ref<HTMLHeadingElement>;
  decide: (accept: boolean) => void;
}) {
  const t = useCopy(previewCopy);
  const [showNew, setShowNew] = useState(true);
  const chapter = showNew ? candidate : original;
  return (
    <article
      aria-labelledby="preview-chapter-heading"
      className="min-w-0 space-y-6 rounded-2xl border border-border bg-background p-4 [overflow-wrap:anywhere] sm:p-8"
    >
      <div className="mx-auto max-w-[68ch] space-y-6">
        <header className="space-y-3">
          <p className="text-sm text-muted-foreground">
            {t('alternativeNumber', { number: original.id })}
          </p>
          <h2
            id="preview-chapter-heading"
            ref={headingRef}
            tabIndex={-1}
            className="scroll-mt-6 text-2xl font-medium"
          >
            {t('choose')}
          </h2>
          <Notice>{t('compareHint')}</Notice>
        </header>
        <div aria-label={t('compare')} className="flex flex-wrap gap-2">
          <Button
            className="max-w-full"
            variant={showNew ? 'ghost' : 'outline'}
            aria-pressed={!showNew}
            onClick={() => setShowNew(false)}
          >
            {t('oldText')}
          </Button>
          <Button
            className="max-w-full"
            variant={showNew ? 'outline' : 'ghost'}
            aria-pressed={showNew}
            onClick={() => setShowNew(true)}
          >
            {t('newText')}
          </Button>
        </div>
        <section
          aria-label={showNew ? t('newChapter') : t('oldChapter')}
          className="space-y-4"
        >
          <h3 className="text-xl font-medium [overflow-wrap:anywhere]">
            {chapter.title}
          </h3>
          <p className="text-lg leading-[1.8] [overflow-wrap:anywhere] whitespace-pre-wrap">
            {chapter.body}
          </p>
        </section>
        <div className="space-y-3 border-t border-border pt-6">
          <div className="flex flex-wrap gap-3">
            <Button className="max-w-full" onClick={() => decide(true)}>
              {t('accept')}
            </Button>
            <Button
              className="max-w-full"
              variant="outline"
              onClick={() => decide(false)}
            >
              {t('reject')}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">{t('decisionHint')}</p>
        </div>
      </div>
    </article>
  );
}
