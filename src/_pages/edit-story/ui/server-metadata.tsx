'use client';

import type { StoryMetadata } from '@/shared/api';
import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { editCopy } from '../config/messages';

export function ServerMetadata({ story }: { story: StoryMetadata }) {
  const t = useCopy(editCopy);
  const c = useCopy(commonCopy);
  const rows = [
    [c('title'), story.title],
    [c('language'), story.language],
    [c('fandom'), story.fandom],
    [c('world'), story.world],
    [c('tags'), story.tags.join('\n')],
    [
      c('characters'),
      story.characters.map((c) => `${c.name}\n${c.description}`).join('\n\n'),
    ],
  ];
  return (
    <section
      aria-label={t('latest')}
      className="min-w-0 space-y-4 rounded-xl border border-border bg-surface p-4 [overflow-wrap:anywhere] sm:p-5"
    >
      <h3 className="text-base font-medium">
        {t('serverRevision', { revision: story.revision })}
      </h3>
      <dl className="grid min-w-0 gap-4 text-sm sm:grid-cols-2">
        {rows.map(([label, text]) => (
          <div key={label} className="min-w-0 space-y-1">
            <dt className="font-medium text-muted-foreground">{label}</dt>
            <dd className="whitespace-pre-wrap">{text || c('unspecified')}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
