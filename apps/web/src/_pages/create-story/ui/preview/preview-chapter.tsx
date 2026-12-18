'use client';

import type { ReactNode, Ref } from 'react';

import { useCopy } from '@/shared/lib/i18n';
import { previewCopy } from '../../config/preview/preview-copy';
import type { PreviewChapter as Chapter } from '../../model/preview/preview-story';

export function PreviewChapter({
  chapter,
  index,
  count,
  headingRef,
  navigation,
}: {
  chapter: Chapter;
  index: number;
  count: number;
  headingRef: Ref<HTMLHeadingElement>;
  navigation: ReactNode;
}) {
  const t = useCopy(previewCopy);
  return (
    <article
      aria-labelledby="preview-chapter-heading"
      className="min-w-0 rounded-2xl border border-border bg-background p-4 sm:p-8"
    >
      <div className="mx-auto max-w-[68ch] space-y-8">
        {navigation}
        <header className="space-y-3 border-b border-border pb-6">
          <p className="text-sm text-muted-foreground">
            {t('chapterPosition', { current: index + 1, total: count })}
          </p>
          <h2
            id="preview-chapter-heading"
            ref={headingRef}
            tabIndex={-1}
            className="scroll-mt-6 text-2xl leading-snug font-medium tracking-tight [overflow-wrap:anywhere] sm:text-3xl"
          >
            {chapter.title}
          </h2>
        </header>
        <p className="text-lg leading-[1.8] [overflow-wrap:anywhere] whitespace-pre-wrap">
          {chapter.body}
        </p>
        <div className="border-t border-border pt-6">{navigation}</div>
      </div>
    </article>
  );
}
