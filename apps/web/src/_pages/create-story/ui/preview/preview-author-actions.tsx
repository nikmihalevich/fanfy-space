'use client';

import { ArrowRight, RotateCcw, Sparkles } from 'lucide-react';
import { useState } from 'react';

import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { Textarea } from '@/shared/ui/textarea';

import type { PreviewJob } from '../../model/preview/preview-story';
import { previewCopy } from '../../config/preview/preview-copy';

export function PreviewAuthorActions({
  instruction,
  changeInstruction,
  start,
  limitReached,
  initialRewrite = false,
}: {
  instruction: string;
  changeInstruction: (value: string) => void;
  start: (kind: PreviewJob['kind'], instruction: string) => void;
  limitReached: boolean;
  initialRewrite?: boolean;
}) {
  const t = useCopy(previewCopy);
  const c = useCopy(commonCopy);
  const [rewrite, setRewrite] = useState(initialRewrite);
  return (
    <section
      aria-labelledby="author-actions-heading"
      className="space-y-5 rounded-2xl border border-border bg-background p-5 [overflow-wrap:anywhere] sm:p-8"
    >
      <header className="space-y-2">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Sparkles aria-hidden="true" className="size-4" />
          {t('forAuthor')}
        </p>
        <h2 id="author-actions-heading" className="text-xl font-medium">
          {rewrite ? t('rewriteQuestion') : t('continueQuestion')}
        </h2>
        <p className="text-sm text-muted-foreground">
          {rewrite ? t('rewriteHint') : t('continueHint')}
        </p>
      </header>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          start(rewrite ? 'rewrite' : 'continue', instruction);
        }}
      >
        <div className="space-y-2">
          <label htmlFor="chapter-instruction" className="text-sm font-medium">
            {rewrite ? t('rewriteInstruction') : t('continuationInstruction')}
            <span className="ml-1 font-normal text-muted-foreground">
              {t('optional')}
            </span>
          </label>
          <Textarea
            className="h-auto min-h-11 text-base"
            id="chapter-instruction"
            rows={4}
            maxLength={5000}
            value={instruction}
            onChange={(event) => changeInstruction(event.target.value)}
            placeholder={
              rewrite ? t('rewritePlaceholder') : t('continuationPlaceholder')
            }
          />
        </div>
        <div className="flex flex-wrap gap-3">
          <Button
            type="submit"
            className="max-w-full"
            disabled={!rewrite && limitReached}
            leadingIcon={rewrite ? <RotateCcw /> : <ArrowRight />}
          >
            {rewrite ? t('prepareAlternative') : t('nextChapter')}
          </Button>
          {rewrite && (
            <Button variant="outline" onClick={() => setRewrite(false)}>
              {c('cancel')}
            </Button>
          )}
        </div>
        {limitReached && !rewrite && (
          <p className="text-sm text-muted-foreground">{t('limit')}</p>
        )}
      </form>
      {!rewrite && (
        <div className="border-t border-border pt-3">
          <Button
            variant="ghost"
            className="max-w-full"
            leadingIcon={<RotateCcw />}
            onClick={() => {
              setRewrite(true);
              document.getElementById('chapter-instruction')?.focus();
            }}
          >
            {t('rewrite')}
          </Button>
        </div>
      )}
    </section>
  );
}
