'use client';

import { BookOpen, Globe2, NotebookPen } from 'lucide-react';
import Link from 'next/link';

import type { OwnedStorySummary } from '@/shared/api';
import { commonCopy, useCopy, useLocaleSettings } from '@/shared/lib/i18n';
import { languageLabel } from '@/shared/lib/language-label';
import { Badge } from '@/shared/ui/badge';
import { buttonVariants } from '@/shared/ui/button';
import { IconTile } from '@/shared/ui/icon-tile';
import { myStoriesCopy } from '../config/messages';
import { ownedCollectionCopy } from '../config/owned-collection-copy';
import type { GenerationOperation } from '@fanfy/api-contracts/authoring';

type StoryCard = Pick<
  OwnedStorySummary,
  | 'title'
  | 'fandom'
  | 'world'
  | 'tags'
  | 'language'
  | 'chapterCount'
  | 'excerpt'
  | 'publicationStatus'
> & {
  id: string | number;
  continuation?: GenerationOperation | null;
  rewrite?: GenerationOperation | null;
  pendingCandidate?: { id: string; chapterId: string } | null;
};
export function OwnedStoryCard({ story }: { story: StoryCard }) {
  const t = useCopy(myStoriesCopy);
  const c = useCopy(commonCopy);
  const p = useCopy(ownedCollectionCopy);
  const operation = story.continuation;
  const active = operation && ['queued', 'running'].includes(operation.status);
  const rewriteActive =
    story.rewrite && ['queued', 'running'].includes(story.rewrite.status);
  const target =
    story.pendingCandidate?.chapterId ??
    (rewriteActive ? story.rewrite?.baseChapterId : null);
  const href = `/stories/${story.id}/${active ? `?chapter=${operation.id}` : target ? `?chapter=${target}` : ''}`;
  const { locale } = useLocaleSettings();
  const title = story.title || c('untitled');
  const hasChapters = story.chapterCount > 0;
  return (
    <article className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-background p-5 [overflow-wrap:anywhere] sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <IconTile icon={<NotebookPen />} />
        <Badge
          variant={
            story.publicationStatus === 'published' ? 'accent' : 'outline'
          }
          className="text-right"
        >
          {story.publicationStatus === 'draft' ? t('draft') : t('published')}
        </Badge>
      </div>
      <div className="space-y-2">
        <h3 className="text-xl leading-snug font-medium tracking-tight">
          <Link
            href={href}
            className="inline-flex min-h-11 items-center py-1 underline-offset-4 hover:underline"
          >
            {title}
          </Link>
        </h3>
        <p className="text-sm text-muted-foreground">
          {story.fandom || c('noFandom')}
        </p>
      </div>
      {active && (
        <p role="status" className="text-sm text-muted-foreground">
          {p('continuing', {
            number: operation.chapterNumber ?? story.chapterCount + 1,
          })}
        </p>
      )}
      {(rewriteActive || story.pendingCandidate) && (
        <p role="status" className="text-sm text-muted-foreground">
          {p(rewriteActive ? 'rewriting' : 'candidatePending')}
        </p>
      )}
      <p className="line-clamp-3 text-sm leading-relaxed text-muted-foreground">
        {story.excerpt ||
          story.world ||
          (hasChapters ? t('readHint') : t('noChaptersHint'))}
      </p>
      {story.tags.length > 0 && (
        <ul aria-label={t('tags')} className="flex flex-wrap gap-2">
          {story.tags.slice(0, 3).map((tag, index) => (
            <li key={`${index}:${tag}`} className="max-w-full min-w-0">
              <Badge>{tag}</Badge>
            </li>
          ))}
          {story.tags.length > 3 && (
            <li>
              <Badge
                variant="outline"
                aria-label={t('moreTags', { count: story.tags.length - 3 })}
              >
                {`+${story.tags.length - 3}`}
              </Badge>
            </li>
          )}
        </ul>
      )}
      <dl className="mt-auto flex flex-wrap gap-x-4 gap-y-2 pt-2 text-sm text-muted-foreground">
        <div className="flex items-center gap-1.5">
          <dt className="sr-only">{c('language')}</dt>
          <dd className="flex items-center gap-1.5">
            <Globe2 aria-hidden="true" className="size-4 shrink-0" />
            {languageLabel(story.language, locale)}
          </dd>
        </div>
        <div className="flex items-center gap-1.5">
          <dt className="sr-only">{c('chapterCountLabel')}</dt>
          <dd className="flex items-center gap-1.5">
            <BookOpen aria-hidden="true" className="size-4 shrink-0" />
            {c('chapters', { count: story.chapterCount })}
          </dd>
        </div>
      </dl>
      <div className="flex flex-wrap gap-2 border-t border-border pt-4">
        <Link
          href={href}
          aria-label={c(hasChapters ? 'readLabel' : 'openLabel', { title })}
          className={buttonVariants({
            variant: 'outline',
            className: 'flex-1 px-3 [overflow-wrap:normal]',
          })}
        >
          <BookOpen aria-hidden="true" className="size-4 shrink-0" />
          {c(hasChapters ? 'read' : 'open')}
        </Link>
      </div>
    </article>
  );
}
