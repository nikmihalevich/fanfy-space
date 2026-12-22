'use client';

import type { ReactNode, Ref } from 'react';

import type { ReadingChapter } from '../model/reading-story';
import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { readerCopy } from '../config/messages';

export function ReaderChapter({
  chapter,
  index,
  count,
  headingRef,
  navigation,
}: {
  chapter: ReadingChapter;
  index: number;
  count: number;
  headingRef: Ref<HTMLHeadingElement>;
  navigation: ReactNode;
}) {
  const t = useCopy(readerCopy);
  const c = useCopy(commonCopy);
  return (
    <article
      aria-labelledby="chapter-heading"
      className="min-w-0 rounded-2xl border border-border bg-background p-4 sm:p-8"
    >
      <div className="mx-auto max-w-[68ch] space-y-5">
        {count > 1 && <div className="group chapter-start">{navigation}</div>}
        <header className="space-y-2">
          <p className="text-sm text-muted-foreground">
            {t('chapterPosition', { current: index + 1, total: count })}
          </p>
          <h2
            id="chapter-heading"
            ref={headingRef}
            tabIndex={-1}
            className="scroll-mt-6 text-2xl leading-snug font-medium tracking-tight [overflow-wrap:anywhere] sm:text-3xl"
          >
            {chapter.title || c('chapterNumber', { number: index + 1 })}
          </h2>
        </header>
        <div className="text-lg leading-[1.8] [overflow-wrap:anywhere] whitespace-pre-wrap">
          {chapter.body}
        </div>
        {count > 1 && (
          <div className="border-t border-border pt-5">{navigation}</div>
        )}
      </div>
    </article>
  );
}
