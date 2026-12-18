'use client';

import { ArrowLeft, ArrowRight, BookOpen, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { useNavigationBlocker } from '@/shared/lib/navigation-guard';
import { Button, buttonVariants } from '@/shared/ui/button';
import { Textarea } from '@/shared/ui/textarea';
import { FormSection } from '@/shared/ui/form-section';
import { NavigationLink } from '@/shared/ui/navigation-link';
import { Notice } from '@/shared/ui/notice';

import {
  emptyPreview,
  startPreviewJob,
} from '../../model/preview/preview-story';
import { formCopy } from '../../config/preview/form-copy';
import { previewCopy } from '../../config/preview/preview-copy';
import type { PreviewOutcome } from '../../model/preview/preview-story';
import { draftErrors } from '../../model/preview/story-draft';
import { usePreviewStory } from '../../model/preview/use-preview-story';
import {
  PreviewNotice,
  PreviewTools,
  PreviewUnavailable,
} from './preview-notice';
import { StoryFields } from './story-fields';

export function PreviewCreationPage() {
  const t = useCopy(previewCopy);
  const c = useCopy(commonCopy);
  const f = useCopy(formCopy);
  const { state, storageError, update } = usePreviewStory();
  const [submitted, setSubmitted] = useState(false);
  const [outcome, setOutcome] = useState<PreviewOutcome>('success');
  const [leaving, setLeaving] = useState(false);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const router = useRouter();
  useNavigationBlocker(storageError, t('leaveStorage'));
  useEffect(() => {
    if (!storageError) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [storageError]);
  const value = state.status === 'ready' ? state.value : null;
  const started = Boolean(value?.job || value?.chapters.length);
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-6xl flex-1 space-y-8 px-4 py-8 [overflow-wrap:anywhere] sm:px-8 sm:py-12"
    >
      <header className="space-y-3">
        <NavigationLink
          href="/my-stories/?preview=1"
          className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:underline"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {c('backMyStories')}
        </NavigationLink>
        <h1 className="text-3xl font-medium tracking-tight sm:text-4xl">
          {c('create')}
        </h1>
        <p className="max-w-2xl text-muted-foreground">{t('creationHint')}</p>
      </header>
      <PreviewNotice />
      {state.status !== 'ready' ? (
        <PreviewUnavailable status={state.status} />
      ) : started ? (
        <section className="space-y-4 rounded-2xl border border-border bg-background p-6">
          <h2 className="text-xl font-medium">{state.value.draft.title}</h2>
          <p>{t('started')}</p>
          <Link
            href="/stories/preview/"
            className={buttonVariants({ className: 'max-w-full' })}
          >
            {t('returnStory')}{' '}
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
          <div className="space-y-3 border-t border-border pt-4">
            {confirmRestart ? (
              <>
                <p>{t('restartQuestion')}</p>
                <div className="flex flex-wrap gap-3">
                  <Button
                    variant="destructive"
                    className="max-w-full"
                    onClick={() => {
                      if (update(() => emptyPreview())) {
                        setConfirmRestart(false);
                        setSubmitted(false);
                        setLeaving(false);
                      }
                    }}
                  >
                    {t('restart')}
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => setConfirmRestart(false)}
                  >
                    {c('cancel')}
                  </Button>
                </div>
              </>
            ) : (
              <Button
                className="max-w-full"
                variant="ghost"
                onClick={() => setConfirmRestart(true)}
              >
                {t('another')}
              </Button>
            )}
          </div>
          {storageError && (
            <Notice role="alert" tone="danger">
              {t('clearError')}
            </Notice>
          )}
        </section>
      ) : (
        <form
          noValidate
          aria-label={f('creationLabel')}
          className="grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]"
          onSubmit={(event) => {
            event.preventDefault();
            if (leaving) return;
            setSubmitted(true);
            const invalid = draftErrors(state.value.draft);
            if (Object.keys(invalid).length) {
              document
                .getElementById(`story-${Object.keys(invalid)[0]}`)
                ?.focus();
              return;
            }
            if (
              update((story) =>
                startPreviewJob(
                  story,
                  'first',
                  story.openingInstruction,
                  outcome,
                  Date.now(),
                  crypto.randomUUID(),
                ),
              )
            ) {
              setLeaving(true);
              router.push('/stories/preview/');
            }
          }}
        >
          {storageError && (
            <div className="lg:col-span-2">
              <Notice role="alert" tone="danger">
                {t('creationStorageError')}
              </Notice>
            </div>
          )}
          <fieldset disabled={leaving} className="min-w-0 space-y-6">
            <legend className="sr-only">{f('description')}</legend>
            <StoryFields
              draft={state.value.draft}
              errors={submitted ? draftErrors(state.value.draft) : {}}
              change={(draft) => update((story) => ({ ...story, draft }), true)}
            />
            <FormSection title={t('opening')} description={t('openingHint')}>
              <label
                htmlFor="opening-instruction"
                className="text-sm font-medium"
              >
                {t('openingInstruction')}
              </label>
              <Textarea
                className="h-auto min-h-11 text-base"
                id="opening-instruction"
                rows={4}
                maxLength={5000}
                value={state.value.openingInstruction}
                placeholder={t('openingPlaceholder')}
                onChange={(event) => {
                  const openingInstruction = event.target.value;
                  update((story) => ({ ...story, openingInstruction }), true);
                }}
              />
            </FormSection>
          </fieldset>
          <aside
            aria-label={t('opening')}
            className="min-w-0 space-y-5 rounded-2xl border border-border bg-background p-5 lg:sticky lg:top-6"
          >
            <div className="space-y-2">
              <BookOpen
                aria-hidden="true"
                className="size-5 text-muted-foreground"
              />
              <h2 className="text-lg font-medium">{t('startsHere')}</h2>
              <p className="text-sm text-muted-foreground">
                {t('startsHereHint')}
              </p>
            </div>
            <Button
              type="submit"
              className="w-full"
              loading={leaving}
              loadingLabel={t('openingLoading')}
              leadingIcon={<Sparkles />}
            >
              {c('create')}
            </Button>
            <p className="text-sm text-muted-foreground">{t('localHint')}</p>
            <PreviewTools
              outcome={outcome}
              change={setOutcome}
              disabled={leaving}
            />
          </aside>
        </form>
      )}
    </main>
  );
}
