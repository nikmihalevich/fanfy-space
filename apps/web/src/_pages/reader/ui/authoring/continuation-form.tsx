'use client';

import { useEffect, useRef, useState } from 'react';
import { BuyChaptersLink } from '@/features/buy-chapters';
import type { AiReason } from '@fanfy/api-contracts/authoring';
import type { ContinuationDraftModel } from '@/features/continuation-draft';
import { useCopy, useLocaleSettings } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { Textarea } from '@/shared/ui/textarea';
import { Notice } from '@/shared/ui/notice';
import { continuationCopy } from '../../config/continuation-copy';
import { rewriteCopy } from '../../config/rewrite-copy';

export function ContinuationForm({
  storyId,
  chapterId,
  aiRestricted,
  model,
  available,
  reserved,
  failed,
  reason,
  reload,
  kind = 'continuation',
  chapterNumber,
  onSwitch,
  switchDisabled = false,
}: {
  model: ContinuationDraftModel;
  storyId: string;
  chapterId: string;
  aiRestricted?: boolean;
  available: number;
  reserved: number;
  failed: boolean;
  reason?: AiReason;
  reload: () => void;
  kind?: 'continuation' | 'rewrite';
  chapterNumber: number;
  onSwitch?: () => void;
  switchDisabled?: boolean;
}) {
  const t = useCopy(kind === 'rewrite' ? rewriteCopy : continuationCopy);
  const r = useCopy(rewriteCopy);
  const continuation = useCopy(continuationCopy);
  const [expanded, setExpanded] = useState(Boolean(model.instructions));
  const showInstructions =
    expanded ||
    kind === 'rewrite' ||
    Boolean(model.instructions) ||
    Boolean(model.pendingStart) ||
    model.status !== 'saved' ||
    failed;
  const { locale } = useLocaleSettings();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const previousKind = useRef(kind);
  useEffect(() => {
    if (previousKind.current !== kind)
      textarea.current?.focus({ preventScroll: true });
    previousKind.current = kind;
  }, [kind]);
  const blocked =
    model.busy ||
    model.launching ||
    Boolean(model.pendingStart || model.pendingSave) ||
    model.status === 'conflict';
  return (
    <section
      aria-labelledby={`${kind}-heading`}
      className="space-y-4 rounded-2xl border border-border bg-background p-4 sm:p-8"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`${kind}-heading`} className="text-xl font-medium">
          {t('title', { number: chapterNumber })}
        </h3>
        {onSwitch && (
          <Button
            variant="ghost"
            size="small"
            disabled={switchDisabled}
            onClick={() => {
              setExpanded(true);
              onSwitch();
            }}
          >
            {r(kind === 'rewrite' ? 'back' : 'rewrite')}
          </Button>
        )}
      </header>
      {failed && <Notice role="status">{t(reason ?? 'failed')}</Notice>}
      {aiRestricted && model.message !== 'AI_RESTRICTED' && (
        <Notice role="status">{t('AI_RESTRICTED')}</Notice>
      )}
      {!model.storage && <Notice role="alert">{t('storage')}</Notice>}
      {model.backup && !blocked && (
        <Notice>
          <p>{t('backup')}</p>
          <Button variant="outline" onClick={model.restore}>
            {t('restore')}
          </Button>
        </Notice>
      )}
      {!showInstructions && (
        <Button
          variant="outline"
          size="small"
          aria-expanded="false"
          onClick={() => {
            setExpanded(true);
            requestAnimationFrame(() => textarea.current?.focus());
          }}
        >
          + {continuation('addWishes')}
        </Button>
      )}
      <div className="space-y-2" hidden={!showInstructions}>
        <label htmlFor={`${kind}-instructions`} className="block font-medium">
          {t('label')}
        </label>
        <Textarea
          ref={textarea}
          id={`${kind}-instructions`}
          value={model.instructions}
          placeholder={t('placeholder')}
          maxLength={10_000}
          className="min-h-32 text-base"
          disabled={
            Boolean(model.pendingStart) ||
            model.launching ||
            model.status === 'conflict'
          }
          aria-describedby={`${kind}-hint ${kind}-count ${kind}-save`}
          onChange={(event) => model.edit(event.target.value)}
        />
        <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <p id={`${kind}-hint`}>{t('optional')}</p>
          <p id={`${kind}-count`} className="tabular-nums">
            {t('count', {
              count: model.instructions.length.toLocaleString(locale),
              limit: (10_000).toLocaleString(locale),
            })}
          </p>
        </div>
        <p
          id={`${kind}-save`}
          role="status"
          className="text-sm text-muted-foreground"
        >
          {t(model.status)}
        </p>
        {model.status === 'saveError' && (
          <Button
            variant="outline"
            disabled={model.busy}
            onClick={() => void model.save()}
          >
            {t('checkSave')}
          </Button>
        )}
      </div>
      {model.message && model.message !== 'conflict' && (
        <Notice role="alert">{t(model.message)}</Notice>
      )}
      {kind === 'rewrite' && (
        <p className="text-sm text-muted-foreground">{r('resultHint')}</p>
      )}
      <p className="text-sm text-muted-foreground">
        {t('balance', { count: available })}
      </p>
      <div className="flex flex-wrap gap-3">
        {model.pendingStart && !model.launching ? (
          <>
            <Button disabled={model.busy} onClick={reload}>
              {t('check')}
            </Button>
            <Button
              variant="outline"
              disabled={model.busy || !model.storage}
              onClick={() => void model.start()}
            >
              {t('retryStart')}
            </Button>
          </>
        ) : (
          <Button
            disabled={
              aiRestricted ||
              blocked ||
              !model.storage ||
              reserved > 0 ||
              available < 1
            }
            onClick={() => void model.start()}
          >
            {t(model.launching ? 'starting' : 'start')}
          </Button>
        )}
        {model.status === 'conflict' && (
          <Button variant="outline" onClick={reload}>
            {t('reload')}
          </Button>
        )}
      </div>
      {reserved > 0 && <p role="status">{t('active')}</p>}
      {available < 1 && !reserved && <p role="status">{t('insufficient')}</p>}
      <BuyChaptersLink fromStory={{ book: storyId, chapter: chapterId }} />
    </section>
  );
}
