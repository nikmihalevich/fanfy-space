'use client';

import { BookOpen, LockKeyhole } from 'lucide-react';

import { commonCopy, useCopy, useLocaleSettings } from '@/shared/lib/i18n';
import { languageLabel } from '@/shared/lib/language-label';

import { formCopy } from '../../config/preview/form-copy';
import { previewCopy } from '../../config/preview/preview-copy';
import type { PreviewStory } from '../../model/preview/preview-story';

export function PreviewStoryHeader({ story }: { story: PreviewStory }) {
  const t = useCopy(previewCopy);
  const c = useCopy(commonCopy);
  const f = useCopy(formCopy);
  const { locale } = useLocaleSettings();
  const { draft } = story;
  return (
    <header className="space-y-4 rounded-2xl border border-border bg-background p-5 sm:p-8">
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <LockKeyhole aria-hidden="true" className="size-4 shrink-0" />
        {t('privateStory')}
      </p>
      <h1 className="text-3xl leading-tight font-medium tracking-tight [overflow-wrap:anywhere] sm:text-4xl">
        {draft.title}
      </h1>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
        {draft.fandom && (
          <span className="[overflow-wrap:anywhere]">{draft.fandom}</span>
        )}
        <span className="[overflow-wrap:anywhere]">
          {t('language', { language: languageLabel(draft.language, locale) })}
        </span>
        <span className="inline-flex items-center gap-2">
          <BookOpen aria-hidden="true" className="size-4" />
          {c('chapters', { count: story.chapters.length })}
        </span>
      </div>
      {(draft.world || draft.characters.length > 0) && (
        <details className="border-t border-border pt-3">
          <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium">
            {t('worldCharacters')}
          </summary>
          <div className="max-w-prose space-y-4 pt-3 text-sm [overflow-wrap:anywhere] whitespace-pre-wrap text-muted-foreground">
            {draft.world && <p>{draft.world}</p>}
            {draft.characters.map((character, index) => (
              <p key={index}>
                <strong className="font-medium text-foreground">
                  {character.name || f('character', { number: index + 1 })}
                </strong>
                {character.description && ` — ${character.description}`}
              </p>
            ))}
          </div>
        </details>
      )}
    </header>
  );
}
