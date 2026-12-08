'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { useCopy } from '@/shared/lib/i18n';
import { useNavigationBlocker } from '@/shared/lib/navigation-guard';
import { Button } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';

import { draftErrors } from '../model/story-draft';
import { useStoryDraft } from '../model/use-story-draft';
import { CreationLoading } from './creation-feedback';
import { CreationSavePanel } from './creation-save-panel';
import { StoryFields } from './story-fields';
import { formCopy } from '../config/form-copy';

export function CreationForm({
  accountId,
  invalidateSession,
}: {
  accountId: number;
  invalidateSession: () => void;
}) {
  const t = useCopy(formCopy);
  const workflow = useStoryDraft(accountId, invalidateSession);
  const { state, storageError, busy, message } = workflow;
  const [submitted, setSubmitted] = useState(false);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const saved = state.status === 'ready' ? state.value.savedStoryId : null;
  const pendingRequest =
    state.status === 'ready' && Boolean(state.value.pending);
  useEffect(() => {
    // На телефоне сохранение находится после полей, а результат — над ними.
    if (!busy && (message || pendingRequest))
      feedbackRef.current?.scrollIntoView({ block: 'nearest' });
  }, [busy, message, pendingRequest]);
  useNavigationBlocker(
    !saved && (storageError || pendingRequest),
    storageError ? t('leaveStorage') : t('leavePending'),
  );
  useEffect(() => {
    if (!storageError || saved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [storageError, saved]);
  useEffect(() => {
    if (saved) router.replace(`/stories/${saved}/`);
  }, [router, saved]);
  // Очистка после подтверждения и ухода со страницы, не после одного HTTP-status.
  const finish = workflow.finish;
  useEffect(
    () => () => {
      if (saved) finish();
    },
    [saved, finish],
  );

  if (state.status === 'loading')
    return <CreationLoading>{t('restoring')}</CreationLoading>;
  if (state.status !== 'ready') {
    return (
      <section className="space-y-4 rounded-2xl border border-border bg-background p-6 sm:p-8">
        <h2 className="text-lg font-medium">{t('unavailable')}</h2>
        <p>
          {state.status === 'locked'
            ? t('locked')
            : state.status === 'damaged'
              ? t('damaged')
              : t('unsupported')}
        </p>
        <Button variant="outline" onClick={() => window.location.reload()}>
          {t('repeat')}
        </Button>
      </section>
    );
  }
  const { draft, pending } = state.value;
  const errors = submitted ? draftErrors(draft) : {};
  return (
    <form
      noValidate
      aria-label={t('creationLabel')}
      className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start"
      onSubmit={(event) => {
        event.preventDefault();
        setSubmitted(true);
        const invalid = draftErrors(draft);
        if (Object.keys(invalid).length) {
          document.getElementById(`story-${Object.keys(invalid)[0]}`)?.focus();
          return;
        }
        void workflow.submit();
      }}
    >
      {(storageError || message || pending) && (
        <div ref={feedbackRef} className="space-y-3 lg:col-span-2">
          {storageError && (
            <Notice tone="danger" role="alert">
              <p>{t('storageError')}</p>
            </Notice>
          )}
          {message && (
            <Notice role="status" tone={saved ? 'success' : 'neutral'}>
              <p className="whitespace-pre-wrap">{t.message(message)}</p>
            </Notice>
          )}
          {pending && !saved && (
            <Notice role="status">
              <p className="font-medium">{t('pendingTitle')}</p>
              <p>{t('pendingHint')}</p>
              {!message && <p>{t('unknownHint')}</p>}
            </Notice>
          )}
        </div>
      )}
      <fieldset
        disabled={busy || Boolean(pending) || Boolean(saved)}
        className="min-w-0 space-y-6 [&_input:disabled]:text-foreground [&_input:disabled]:opacity-100 [&_textarea:disabled]:text-foreground [&_textarea:disabled]:opacity-100"
      >
        <legend className="sr-only">{t('description')}</legend>
        <StoryFields draft={draft} errors={errors} change={workflow.change} />
      </fieldset>
      <CreationSavePanel
        accountId={accountId}
        pending={Boolean(pending)}
        saved={saved}
        busy={busy}
        clear={() => {
          workflow.clear();
          setSubmitted(false);
        }}
        finish={workflow.finish}
      />
    </form>
  );
}
