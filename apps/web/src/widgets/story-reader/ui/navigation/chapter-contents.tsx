'use client';

import { ChevronDown, List } from 'lucide-react';
import Link from 'next/link';
import type { Ref } from 'react';

import type {
  ReadingChapter,
  ReaderNavigation,
} from '../../model/reading-story';
import { commonCopy, useCopy } from '@/shared/lib/i18n';

export function ChapterContents({
  getChapterHref,
  chapters,
  currentId,
  contentsRef,
  focusChapter,
}: {
  getChapterHref: ReaderNavigation['getChapterHref'];
  chapters: ReadingChapter[];
  currentId: string | number;
  contentsRef: Ref<HTMLDetailsElement>;
  focusChapter: () => void;
}) {
  const c = useCopy(commonCopy);
  return (
    <nav
      aria-label={c('contentsLabel')}
      className="min-w-0 lg:sticky lg:top-6 lg:self-start"
    >
      <details
        ref={contentsRef}
        aria-label={c('contentsLabel')}
        className="group rounded-2xl border border-border bg-background px-4 py-1 lg:py-3"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg py-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
          <List aria-hidden="true" className="size-4 shrink-0" />
          <span>{c('contentsCount', { count: chapters.length })}</span>
          <ChevronDown
            aria-hidden="true"
            className="ml-auto size-4 shrink-0 group-open:rotate-180"
          />
        </summary>
        <ol className="space-y-1 border-t border-border pt-3">
          {chapters.map((chapter, index) => (
            <li key={chapter.id}>
              <Link
                href={getChapterHref(chapter.id)}
                aria-current={chapter.id === currentId ? 'page' : undefined}
                className="block min-h-11 rounded-xl px-3 py-2 text-sm [overflow-wrap:anywhere] text-muted-foreground interaction-transition hover:bg-muted hover:text-foreground aria-[current=page]:bg-muted aria-[current=page]:font-medium aria-[current=page]:text-foreground"
                onNavigate={() => {
                  if (chapter.id === currentId) focusChapter();
                }}
              >
                {index + 1}.{' '}
                {chapter.title || c('chapterNumber', { number: index + 1 })}
              </Link>
            </li>
          ))}
        </ol>
      </details>
    </nav>
  );
}
