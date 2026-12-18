'use client';

import {
  ArrowRight,
  BookOpen,
  CircleAlert,
  GitCompareArrows,
  LoaderCircle,
  NotebookPen,
} from 'lucide-react';
import Link from 'next/link';

import { commonCopy, useCopy, useLocaleSettings } from '@/shared/lib/i18n';
import { languageLabel } from '@/shared/lib/language-label';
import { Badge } from '@/shared/ui/badge';
import { buttonVariants } from '@/shared/ui/button';
import { IconTile } from '@/shared/ui/icon-tile';

import type { PreviewStory } from '../../model/preview/preview-story';
import { previewSummary } from '../../model/preview/preview-summary';
import { previewCopy } from '../../config/preview/preview-copy';

export function PreviewStoryCard({ story }: { story: PreviewStory }) {
  const { locale } = useLocaleSettings();
  const t = useCopy(previewCopy);
  const c = useCopy(commonCopy);
  const summary = previewSummary(story, locale);
  const chapter = story.chapters.at(-1);
  const tags = story.draft.tagsText
    .split(/[,\n]/)
    .map((tag) => tag.trim())
    .filter(Boolean);
  const Icon =
    summary.tone === 'pending'
      ? LoaderCircle
      : summary.tone === 'error'
        ? CircleAlert
        : summary.tone === 'attention'
          ? GitCompareArrows
          : BookOpen;
  return (
    <article
      aria-labelledby="preview-story-card-title"
      className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-background p-5 [overflow-wrap:anywhere] sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <IconTile icon={<NotebookPen />} />
        <Badge variant="outline" className="max-w-full">
          {t('unpublished')}
        </Badge>
      </div>
      <div className="space-y-2">
        <h3
          id="preview-story-card-title"
          className="text-xl leading-snug font-medium tracking-tight"
        >
          <Link
            href={summary.href}
            className="inline-flex min-h-11 items-center py-1 underline-offset-4 hover:underline"
          >
            {story.draft.title}
          </Link>
        </h3>
        <p className="text-sm text-muted-foreground">
          {story.draft.fandom || t('original')}
        </p>
      </div>
      <div
        role="status"
        className="space-y-2 rounded-xl bg-surface p-4 text-sm"
      >
        <p className="flex items-start gap-2 font-medium">
          <Icon
            aria-hidden="true"
            className={`mt-0.5 size-4 shrink-0 ${summary.tone === 'pending' ? 'animate-spin motion-reduce:animate-none' : ''}`}
          />
          {summary.status}
        </p>
        <p className="text-muted-foreground">{summary.description}</p>
      </div>
      {(chapter || story.draft.world) && (
        <p className="line-clamp-3 text-sm leading-relaxed text-muted-foreground">
          {chapter?.body || story.draft.world}
        </p>
      )}
      {tags.length > 0 && (
        <ul aria-label={t('storyTags')} className="flex flex-wrap gap-2">
          {tags.slice(0, 3).map((tag, index) => (
            <li key={`${index}:${tag}`} className="max-w-full min-w-0">
              <Badge>{tag}</Badge>
            </li>
          ))}
          {tags.length > 3 && (
            <li>
              <Badge variant="outline">{`+${tags.length - 3}`}</Badge>
            </li>
          )}
        </ul>
      )}
      <dl className="mt-auto flex flex-wrap gap-x-4 gap-y-2 text-sm text-muted-foreground">
        <div>
          <dt className="sr-only">{c('language')}</dt>
          <dd>{languageLabel(story.draft.language, locale)}</dd>
        </div>
        <div>
          <dt className="sr-only">{c('chapterCountLabel')}</dt>
          <dd className="flex items-center gap-2">
            <BookOpen aria-hidden="true" className="size-4 shrink-0" />
            {c('chapters', { count: story.chapters.length })}
          </dd>
        </div>
      </dl>
      <div className="border-t border-border pt-4">
        <Link
          href={summary.href}
          className={buttonVariants({ className: 'w-full max-w-full' })}
        >
          <span className="min-w-0">{summary.action}</span>
          <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
        </Link>
      </div>
    </article>
  );
}
