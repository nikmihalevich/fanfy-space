'use client';

import { ArrowRight, BookOpen, Globe2 } from 'lucide-react';
import Link from 'next/link';

import type { StorySummary } from '@/shared/api';
import { commonCopy, useCopy, useLocaleSettings } from '@/shared/lib/i18n';
import { languageLabel } from '@/shared/lib/language-label';
import { buttonVariants } from '@/shared/ui/button';
import { libraryCopy } from '../../config/messages';
import {
  addLibraryTag,
  emptyLibraryFilters,
  libraryHref,
} from '../../model/filters/filter-stories';
import type { LibraryFilters } from '../../model/filters/filter-stories';

export function StoryCard({
  story,
  filters = emptyLibraryFilters,
}: {
  story: StorySummary;
  filters?: LibraryFilters;
}) {
  const t = useCopy(libraryCopy);
  const c = useCopy(commonCopy);
  const { locale } = useLocaleSettings();
  const title = story.title || c('untitled');
  const hasChapters = story.chapterCount > 0;
  const tags = [
    ...new Map(
      story.tags.map((label, i) => [story.tagSlugs?.[i] ?? label, label]),
    ),
  ];
  const excerpt = story.excerpt || (hasChapters ? '' : t('noChapters'));
  return (
    <article className="relative flex min-w-0 flex-col gap-3 rounded-2xl border border-border bg-background p-5 [overflow-wrap:anywhere] interaction-transition hover:border-muted-foreground sm:p-6">
      <div className="space-y-1">
        <h3 className="text-xl leading-snug font-medium tracking-tight">
          <Link
            className="inline-flex min-h-11 items-center py-1 underline-offset-4 after:absolute after:inset-0 after:rounded-2xl hover:underline"
            href={`/stories/${story.id}/`}
          >
            {title}
          </Link>
        </h3>
        {story.fandom && story.fandomSlug !== '' ? (
          <Link
            href={libraryHref({
              ...filters,
              fandom: story.fandomSlug ?? story.fandom,
            })}
            scroll={false}
            className="relative inline-flex min-h-11 items-center text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            {story.fandom}
          </Link>
        ) : (
          <p className="text-sm text-muted-foreground">
            {story.fandom || c('noFandom')}
          </p>
        )}
      </div>
      <p className="line-clamp-3 text-sm leading-relaxed whitespace-pre-wrap text-muted-foreground empty:hidden">
        {excerpt.slice(0, 180)}
        {excerpt.length > 180 && '…'}
      </p>
      {tags.length > 0 && (
        <div className="space-y-1">
          <ul aria-label={c('tags')} className="flex flex-wrap gap-2">
            {tags.slice(0, 3).map(([tag, label]) => (
              <li key={tag} className="max-w-full min-w-0">
                <Link
                  className="relative inline-flex min-h-11 max-w-full items-center rounded-lg bg-muted px-3 py-2 text-sm text-foreground interaction-transition hover:bg-muted-hover"
                  href={libraryHref(addLibraryTag(filters, tag))}
                  scroll={false}
                >
                  {label}
                </Link>
              </li>
            ))}
          </ul>
          {tags.length > 3 && (
            <details className="group relative">
              <summary className="flex min-h-11 w-fit cursor-pointer items-center rounded-lg px-2 text-sm text-muted-foreground underline-offset-4 hover:underline">
                {t('moreTags', { count: tags.length - 3 })}
              </summary>
              <ul aria-label={c('tags')} className="flex flex-wrap gap-2 pt-2">
                {tags.slice(3).map(([tag, label]) => (
                  <li key={tag} className="max-w-full min-w-0">
                    <Link
                      href={libraryHref(addLibraryTag(filters, tag))}
                      scroll={false}
                      className="relative inline-flex min-h-11 max-w-full items-center rounded-lg bg-muted px-3 py-2 text-sm text-foreground interaction-transition hover:bg-muted-hover"
                    >
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
      <dl className="mt-auto flex flex-wrap gap-x-4 gap-y-2 pt-2 text-sm text-muted-foreground">
        <div>
          <dt className="sr-only">{c('language')}</dt>
          <dd className="flex items-center gap-1.5">
            <Globe2 aria-hidden="true" className="size-4 shrink-0" />
            {languageLabel(story.language, locale)}
          </dd>
        </div>
        <div>
          <dt className="sr-only">{c('chapterCountLabel')}</dt>
          <dd className="flex items-center gap-1.5">
            <BookOpen aria-hidden="true" className="size-4 shrink-0" />
            {c('chapters', { count: story.chapterCount })}
          </dd>
        </div>
      </dl>
      <div className="relative">
        <Link
          href={`/stories/${story.id}/`}
          aria-label={c(hasChapters ? 'readLabel' : 'openLabel', { title })}
          className={buttonVariants({
            variant: 'outline',
            className: 'w-full',
          })}
        >
          {c(hasChapters ? 'read' : 'open')}
          <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
        </Link>
      </div>
    </article>
  );
}
