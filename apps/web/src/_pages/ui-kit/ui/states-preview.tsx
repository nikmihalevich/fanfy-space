'use client';

import { BookOpen, Sparkles } from 'lucide-react';

import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { Avatar } from '@/shared/ui/avatar';
import { AvatarGroup } from '@/shared/ui/avatar-group';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { IconTile } from '@/shared/ui/icon-tile';
import { Skeleton } from '@/shared/ui/skeleton';

import { PreviewSection } from './preview-section';
import { kitCopy } from '../config/messages';

export function StatesPreview() {
  const t = useCopy(kitCopy);
  const c = useCopy(commonCopy);
  return (
    <PreviewSection
      id="states"
      title={t('statesTitle')}
      description={t('statesHint')}
    >
      <div className="flex flex-wrap items-center gap-5">
        <Avatar name="Анна Волкова" fallback="АВ" size="large" />
        <AvatarGroup
          label={t('authors')}
          more={{ text: '+3', label: t('moreAuthors') }}
        >
          <Avatar name="Анна Волкова" fallback="АВ" />
          <Avatar name="Михаил Орлов" fallback="МО" />
        </AvatarGroup>
        <IconTile icon={<Sparkles />} />
      </div>
      <div className="grid min-w-0 gap-6 md:grid-cols-2">
        <div className="min-w-0 rounded-xl border border-border px-4">
          <EmptyState
            icon={<BookOpen />}
            title={t('emptyTitle')}
            description={t('emptyHint')}
            action={<Button disabled>{c('create')}</Button>}
          />
        </div>
        <div
          role="status"
          aria-label={t('loadingExample')}
          className="flex min-w-0 flex-col gap-4 rounded-xl border border-border p-6"
        >
          <span className="sr-only">{t('loadingHint')}</span>
          <Skeleton className="h-32 w-full rounded-xl" />
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
    </PreviewSection>
  );
}
