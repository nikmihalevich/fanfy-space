'use client';

import { ArrowLeft, BookOpen } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { useNavigationBlocker } from '@/shared/lib/navigation-guard';
import { Notice } from '@/shared/ui/notice';

import { editErrors } from '../model/metadata-draft';
import { useMetadataEditor } from '../model/use-metadata-editor';
import { EditAccessFeedback } from './edit-access-feedback';
import { MetadataFields } from './metadata-fields';
import { MetadataLoading } from './metadata-loading';
import { MetadataRecovery } from './metadata-recovery';
import { MetadataSavePanel } from './metadata-save-panel';
import { editCopy } from '../config/messages';

export function MetadataEditor({ id }: { id: string }) {
  const t = useCopy(editCopy);
  const c = useCopy(commonCopy);
  const workflow = useMetadataEditor(id);
  const { record, access, storageError, busy, mode, latest, message } =
    workflow;
  const [submitted, setSubmitted] = useState(false);
  const feedbackRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (access === 'ready' && !busy && (message || mode !== 'editing'))
      feedbackRef.current?.scrollIntoView({ block: 'nearest' });
  }, [access, busy, message, mode]);
  const leaveMessage = storageError ? t('leaveStorage') : t('leave');
  useNavigationBlocker(workflow.unsaved, leaveMessage);
  const guard = (event: { preventDefault: () => void }) => {
    if (workflow.unsaved && !window.confirm(leaveMessage))
      event.preventDefault();
  };
  const navigation = (
    <nav
      aria-label={t('navigation')}
      className="flex flex-wrap gap-x-6 gap-y-2"
    >
      <Link
        href="/my-stories/"
        onNavigate={guard}
        className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {c('backMyStories')}
      </Link>
      {access === 'ready' && (
        <Link
          href={`/stories/${id}/`}
          onNavigate={guard}
          className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          <BookOpen aria-hidden="true" className="size-4" />
          {t('backReading')}
        </Link>
      )}
    </nav>
  );
  if (access === 'checking')
    return <MetadataLoading>{t('checking')}</MetadataLoading>;
  if (access !== 'ready' || !record)
    return (
      <div className="space-y-5">
        {navigation}
        <EditAccessFeedback
          access={access}
          busy={busy}
          verify={() => void workflow.verify()}
        />
      </div>
    );
  const errors = submitted ? editErrors(record) : {};
  return (
    <div className="space-y-5">
      {navigation}
      <form
        noValidate
        aria-label={t('formLabel')}
        className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start"
        onSubmit={(event) => {
          event.preventDefault();
          setSubmitted(true);
          const invalid = editErrors(record);
          if (Object.keys(invalid).length) {
            document.getElementById(`edit-${Object.keys(invalid)[0]}`)?.focus();
            return;
          }
          void workflow.submit();
        }}
      >
        {(storageError || message || mode !== 'editing') && (
          <div ref={feedbackRef} className="space-y-3 lg:col-span-2">
            {storageError && (
              <Notice role="alert" tone="danger">
                <p>{t('storageError')}</p>
              </Notice>
            )}
            {message && (
              <Notice
                role="status"
                tone={
                  mode === 'editing' && !workflow.unsaved
                    ? 'success'
                    : 'neutral'
                }
              >
                <p>{t.message(message)}</p>
              </Notice>
            )}
            <MetadataRecovery
              mode={mode}
              latest={latest}
              busy={busy}
              compare={() => void workflow.compare()}
              rebase={workflow.rebase}
            />
          </div>
        )}
        <fieldset
          disabled={busy || Boolean(record.pending) || mode === 'conflict'}
          className="min-w-0 space-y-6 [&_input:disabled]:text-foreground [&_input:disabled]:opacity-100 [&_textarea:disabled]:text-foreground [&_textarea:disabled]:opacity-100"
        >
          <legend className="sr-only">{t('yourFields')}</legend>
          {mode === 'conflict' && (
            <p className="text-sm font-medium">{t('fieldsKept')}</p>
          )}
          <MetadataFields
            draft={record.draft}
            errors={errors}
            change={workflow.change}
          />
        </fieldset>
        <MetadataSavePanel
          accountId={record.accountId}
          revision={record.base.revision}
          mode={mode}
          pending={Boolean(record.pending)}
          unsaved={workflow.unsaved}
          busy={busy}
        />
      </form>
    </div>
  );
}
