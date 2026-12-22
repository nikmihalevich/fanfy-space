'use client';

import { BookOpen, ChevronDown, Globe2, Users } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';

import type { ReadingStory } from '../model/reading-story';
import { commonCopy, useCopy, useLocaleSettings } from '@/shared/lib/i18n';
import { languageLabel } from '@/shared/lib/language-label';

export function StoryHeader({
  story,
  children,
}: {
  story: ReadingStory;
  children?: ReactNode;
}) {
  const c = useCopy(commonCopy);
  const { locale } = useLocaleSettings();
  return (
    <header className="space-y-2 [overflow-wrap:anywhere]">
      <div className="space-y-1">
        <h1 className="text-2xl leading-tight font-semibold tracking-tight sm:text-3xl">
          {story.title || c('untitled')}
        </h1>
        <p className="text-sm text-muted-foreground">
          {story.fandom || c('noFandom')}
        </p>
      </div>
      <dl className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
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
            {c('chapters', { count: story.chapters.length })}
          </dd>
        </div>
      </dl>
      {(children ||
        story.world ||
        story.tags.length > 0 ||
        story.characters.length > 0) && (
        <details className="space-y-3">
          <summary className="w-fit cursor-pointer py-2 text-sm text-muted-foreground hover:text-foreground">
            {c('aboutStory')}
          </summary>
          {story.world && (
            <p className="max-w-3xl leading-relaxed whitespace-pre-wrap">
              {story.world}
            </p>
          )}
          {story.characters.length > 0 && (
            <details className="group max-w-3xl rounded-xl border border-border bg-background px-4 py-2">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg py-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
                <Users aria-hidden="true" className="size-4 shrink-0" />
                <span>
                  {c('characterCount', { count: story.characters.length })}
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className="ml-auto size-4 shrink-0 group-open:rotate-180"
                />
              </summary>
              <ul
                aria-label={c('characterList')}
                className="space-y-4 border-t border-border py-4"
              >
                {story.characters.map((character, index) => (
                  <li key={index} className="space-y-1">
                    <p className="font-medium">
                      {character.name || c('unnamed')}
                    </p>
                    {character.description && (
                      <p className="text-sm leading-relaxed whitespace-pre-wrap text-muted-foreground">
                        {character.description}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {story.tags.length > 0 && (
            <ul aria-label={c('tags')} className="flex flex-wrap gap-2">
              {story.tags.map((tag, index) => (
                <li key={`${tag}-${index}`} className="max-w-full min-w-0">
                  {story.tagSlugs?.[index] ? (
                    <Link
                      href={`/library/?tag=${encodeURIComponent(story.tagSlugs[index])}`}
                      className="inline-flex min-h-11 max-w-full items-center rounded-lg bg-muted px-3 py-2 text-sm text-foreground interaction-transition hover:bg-muted-hover"
                    >
                      {tag}
                    </Link>
                  ) : (
                    <span className="inline-flex rounded-lg bg-muted px-3 py-2 text-sm">
                      {tag}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {children}
        </details>
      )}{' '}
    </header>
  );
}
