'use client';

import { ArrowLeft, ArrowRight, ChevronDown, List } from 'lucide-react';
import Link from 'next/link';
import type { Ref } from 'react';

import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { Button, buttonVariants } from '@/shared/ui/button';

import type { PreviewChapter } from '../../model/preview/preview-story';

export const previewChapterHref = (id: number) =>
  `/stories/preview/?chapter=${id}#preview-chapter-heading`;

export function PreviewContents({
  chapters,
  currentId,
  contentsRef,
  select,
}: {
  chapters: PreviewChapter[];
  currentId: number;
  contentsRef: Ref<HTMLDetailsElement>;
  select: () => void;
}) {
  const c = useCopy(commonCopy);
  return (
    <aside className="min-w-0 lg:sticky lg:top-6">
      <details
        ref={contentsRef}
        aria-label={c('contentsLabel')}
        className="group rounded-2xl border border-border bg-background p-4"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
          <List aria-hidden="true" className="size-4 shrink-0" />
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            {c('contentsCount', { count: chapters.length })}
          </span>
          <ChevronDown
            aria-hidden="true"
            className="size-4 shrink-0 group-open:rotate-180"
          />
        </summary>
        <ol className="space-y-1 border-t border-border pt-3">
          {chapters.map((chapter, index) => (
            <li key={chapter.id}>
              <Link
                href={previewChapterHref(chapter.id)}
                onNavigate={select}
                aria-current={currentId === chapter.id ? 'page' : undefined}
                className="block min-h-11 rounded-xl px-3 py-2 text-sm [overflow-wrap:anywhere] text-muted-foreground hover:bg-muted aria-[current=page]:bg-muted aria-[current=page]:text-foreground"
              >
                {index + 1}. {chapter.title}
              </Link>
            </li>
          ))}
        </ol>
      </details>
    </aside>
  );
}

export function PreviewChapterNavigation({
  previous,
  next,
  openContents,
}: {
  previous?: PreviewChapter;
  next?: PreviewChapter;
  openContents: () => void;
}) {
  const c = useCopy(commonCopy);
  return (
    <nav
      aria-label={c('chapterNavigation')}
      className="flex flex-wrap gap-2 [overflow-wrap:anywhere]"
    >
      {previous ? (
        <Link
          href={previewChapterHref(previous.id)}
          className={buttonVariants({
            variant: 'outline',
            size: 'small',
            className: 'max-w-full',
          })}
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {c('back')}
        </Link>
      ) : (
        <Button variant="outline" size="small" className="max-w-full" disabled>
          {c('back')}
        </Button>
      )}
      <Button
        variant="outline"
        size="small"
        className="max-w-full"
        onClick={openContents}
      >
        <List aria-hidden="true" className="size-4" />
        {c('contents')}
      </Button>
      {next ? (
        <Link
          href={previewChapterHref(next.id)}
          className={buttonVariants({
            variant: 'outline',
            size: 'small',
            className: 'max-w-full',
          })}
        >
          {c('next')}
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      ) : (
        <Button variant="outline" size="small" className="max-w-full" disabled>
          {c('next')}
        </Button>
      )}
    </nav>
  );
}
