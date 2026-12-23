'use client';

import { ArrowRight } from 'lucide-react';
import Link from 'next/link';

import type { StorySummary } from '@/shared/api';
import { commonCopy, useCopy, useLocaleSettings } from '@/shared/lib/i18n';
import { languageLabel } from '@/shared/lib/language-label';
import { buttonVariants } from '@/shared/ui/button';

export function HomeStoryCard({ story }: { story: StorySummary }) {
  const c = useCopy(commonCopy);

  const { locale } = useLocaleSettings();
  const title = story.title || c('untitled');
  const hasChapters = story.chapterCount > 0;
  const excerpt = story.excerpt || '';
  const href = `/stories/${story.id}/`;

  return (
    <article className="relative flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-background p-5 [overflow-wrap:anywhere] interaction-transition hover:border-muted-foreground sm:p-6">
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">
          {story.fandom || c('noFandom')}
        </p>
        <h3 className="text-xl leading-snug font-medium tracking-tight">
          <Link
            href={href}
            className="inline-flex min-h-11 items-center underline-offset-4 after:absolute after:inset-0 after:rounded-2xl hover:underline"
          >
            {title}
          </Link>
        </h3>
      </div>
      <p className="line-clamp-3 text-sm leading-relaxed whitespace-pre-wrap text-muted-foreground empty:hidden">
        {excerpt.slice(0, 180)}
        {excerpt.length > 180 && '…'}
      </p>
      <dl className="mt-auto flex flex-wrap gap-x-4 gap-y-2 text-sm text-muted-foreground">
        <div>
          <dt className="sr-only">{c('language')}</dt>
          <dd>{languageLabel(story.language, locale)}</dd>
        </div>
        <div>
          <dt className="sr-only">{c('chapterCountLabel')}</dt>
          <dd>{c('chapters', { count: story.chapterCount })}</dd>
        </div>
      </dl>
      <Link
        href={href}
        aria-label={c(hasChapters ? 'readLabel' : 'openLabel', { title })}
        className={buttonVariants({
          variant: 'outline',
          className: 'relative w-full',
        })}
      >
        {c(hasChapters ? 'read' : 'open')}
        <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
      </Link>
    </article>
  );
}
