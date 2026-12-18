'use client';

import { useState } from 'react';
import type { ReactNode, Ref } from 'react';
import type { ChapterCandidate as Candidate } from '@fanfy/api-contracts/authoring';
import { useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { rewriteCopy } from '../../config/rewrite-copy';
import type { CandidateDecisionModel } from '../../model/authoring/use-candidate-decision';

export function ChapterCandidate({
  candidate,
  title,
  navigation,
  heading,
  decision,
}: {
  candidate: Candidate;
  title: string;
  navigation: ReactNode;
  heading: Ref<HTMLHeadingElement>;
  decision: CandidateDecisionModel;
}) {
  const t = useCopy(rewriteCopy);
  const [showNew, setShowNew] = useState(true);
  const blocked = decision.status !== 'idle' || Boolean(decision.pending);
  return (
    <article
      aria-labelledby="chapter-heading"
      className="min-w-0 space-y-6 rounded-2xl border border-border bg-background p-4 [overflow-wrap:anywhere] sm:p-8"
    >
      <div className="mx-auto max-w-[68ch] space-y-6">
        {navigation}
        <header className="space-y-3">
          <h2
            id="chapter-heading"
            ref={heading}
            tabIndex={-1}
            className="scroll-mt-6 text-2xl font-medium"
          >
            {title}
          </h2>
          <h3 className="text-xl font-medium">{t('choose')}</h3>
          <p className="text-sm text-muted-foreground">{t('hint')}</p>
        </header>
        <div
          role="group"
          aria-label={t('compare')}
          className="flex flex-wrap gap-2"
        >
          <Button
            variant={!showNew ? 'outline' : 'ghost'}
            aria-pressed={!showNew}
            onClick={() => setShowNew(false)}
          >
            {t('current')}
          </Button>
          <Button
            variant={showNew ? 'outline' : 'ghost'}
            aria-pressed={showNew}
            onClick={() => setShowNew(true)}
          >
            {t('alternative')}
          </Button>
        </div>
        <section aria-label={t(showNew ? 'alternative' : 'current')}>
          <p className="text-lg leading-[1.8] whitespace-pre-wrap">
            {showNew ? candidate.text : candidate.originalText}
          </p>
        </section>
        <div className="flex flex-wrap gap-3 border-t border-border pt-6">
          <Button
            disabled={blocked}
            onClick={() => void decision.decide('accept')}
          >
            {t('accept')}
          </Button>
          <Button
            disabled={blocked}
            variant="outline"
            onClick={() => void decision.decide('keep_current')}
          >
            {t('keep')}
          </Button>
        </div>
      </div>
    </article>
  );
}
