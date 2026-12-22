'use client';

import { ArrowLeft, ArrowRight, List } from 'lucide-react';
import Link from 'next/link';

import type {
  ReadingChapter,
  ReaderNavigation,
} from '../../model/reading-story';
import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { Button, buttonVariants } from '@/shared/ui/button';

export function ChapterNavigation({
  getChapterHref,
  previous,
  next,
  openContents,
}: {
  getChapterHref: ReaderNavigation['getChapterHref'];
  previous?: ReadingChapter;
  next?: ReadingChapter;
  openContents: () => void;
}) {
  const c = useCopy(commonCopy);
  const linkClassName = buttonVariants({
    variant: 'outline',
    size: 'small',
    className: 'min-w-0 flex-1 sm:flex-none',
  });
  return (
    <nav aria-label={c('chapterNavigation')} className="flex flex-wrap gap-2">
      {previous ? (
        <Link className={linkClassName} href={getChapterHref(previous.id)}>
          <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />{' '}
          {c('back')}
        </Link>
      ) : (
        <Button
          variant="outline"
          size="small"
          className="min-w-0 flex-1 sm:flex-none"
          disabled
        >
          <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
          {c('back')}
        </Button>
      )}
      <Button
        variant="ghost"
        size="small"
        className="min-w-0 flex-1 group-[.chapter-start]:hidden sm:flex-none"
        onClick={openContents}
      >
        <List aria-hidden="true" className="size-4 shrink-0" />
        {c('contents')}
      </Button>
      {next ? (
        <Link className={linkClassName} href={getChapterHref(next.id)}>
          {c('next')}
          <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
        </Link>
      ) : (
        <Button
          variant="outline"
          size="small"
          className="min-w-0 flex-1 sm:flex-none"
          disabled
        >
          {c('next')}
          <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
        </Button>
      )}
    </nav>
  );
}
