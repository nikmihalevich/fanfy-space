import { Sparkles } from 'lucide-react';
import { BuyChaptersLink } from '@/features/buy-chapters';
import type { ComponentProps } from 'react';
import { CreationPublication } from '@/features/creation-workspace';
import { useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { formCopy } from '../config/messages';
import { DraftSaveStatus, type DraftSave } from './draft-save-status';
import { MobileChapterAction } from './mobile-chapter-action';

export type FirstChapterProps = ComponentProps<typeof CreationPublication> & {
  availableChapters: number;
  aiRestricted?: boolean;
  busy: boolean;
  draft: DraftSave;
};

export function FirstChapterPanel(props: FirstChapterProps) {
  const {
    input,
    change,
    disabled,
    busy,
    draft,
    availableChapters,
    canCreatePrivateStories,
  } = props;
  const t = useCopy(formCopy);
  return (
    <aside
      tabIndex={-1}
      className="min-w-0 scroll-mt-4 space-y-4 rounded-2xl border border-border bg-background p-5 lg:sticky lg:top-6"
      aria-label={t('firstChapter')}
    >
      <div className="space-y-2">
        <h2 className="text-lg font-medium">{t('firstChapter')}</h2>
        <p className="text-sm text-muted-foreground">{t('immutable')}</p>
      </div>
      {!disabled && !busy && <MobileChapterAction input={input} />}
      <DraftSaveStatus {...draft} busy={busy} disabled={disabled} />
      <dl className="flex flex-wrap justify-between gap-2 text-sm">
        <dt>{t('available')}</dt>
        <dd className="tabular-nums">{availableChapters}</dd>
      </dl>
      <BuyChaptersLink
        fromStory="new"
        onFollow={draft.saveState === 'dirty' ? draft.retrySave : undefined}
      />
      <CreationPublication
        input={input}
        change={change}
        disabled={disabled}
        canCreatePrivateStories={canCreatePrivateStories}
      />
      <Button
        type="submit"
        className="w-full"
        loading={busy}
        leadingIcon={<Sparkles />}
        disabled={
          disabled ||
          props.aiRestricted ||
          (!canCreatePrivateStories && !input.publish) ||
          draft.saveState !== 'saved' ||
          !draft.hasDraft ||
          availableChapters < 1
        }
      >
        {t(busy ? 'starting' : 'create')}
      </Button>
      <p className="text-sm text-muted-foreground">
        {t(
          props.aiRestricted
            ? 'aiRestricted'
            : availableChapters < 1
              ? 'noBalance'
              : 'cost',
        )}
      </p>
    </aside>
  );
}
