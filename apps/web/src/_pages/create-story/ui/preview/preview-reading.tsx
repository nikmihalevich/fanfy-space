'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { buttonVariants } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';

import {
  completePreviewJob,
  decidePreviewCandidate,
  startPreviewJob,
} from '../../model/preview/preview-story';
import type {
  PreviewJob,
  PreviewOutcome,
  PreviewStory,
} from '../../model/preview/preview-story';
import { PreviewAuthorActions } from './preview-author-actions';
import { PreviewCandidate } from './preview-candidate';
import { PreviewChapter } from './preview-chapter';
import {
  PreviewChapterNavigation,
  PreviewContents,
  previewChapterHref,
} from './preview-chapter-navigation';
import { PreviewGeneration } from './preview-generation';
import { PreviewTools } from './preview-notice';
import { PreviewStoryHeader } from './preview-story-header';
import { previewCopy } from '../../config/preview/preview-copy';

export function PreviewReading({
  story,
  update,
}: {
  story: PreviewStory;
  update: (
    transform: (story: PreviewStory) => PreviewStory,
    keepInputOnFailure?: boolean,
  ) => boolean;
}) {
  const t = useCopy(previewCopy);
  const c = useCopy(commonCopy);
  const params = useSearchParams();
  const router = useRouter();
  const [outcome, setOutcome] = useState<PreviewOutcome>('success');
  const [notice, setNotice] = useState('');
  const [editingRewrite, setEditingRewrite] = useState(false);
  const contents = useRef<HTMLDetailsElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  const previousJob = useRef(story.job);
  const selected = params.get('chapter');
  const resumedChapter = selected ?? story.lastReadChapterId?.toString();
  const index = resumedChapter
    ? story.chapters.findIndex((entry) => String(entry.id) === resumedChapter)
    : story.chapters.length - 1;
  const missing = Boolean(selected && index < 0 && story.chapters.length);
  const safeIndex = index < 0 ? 0 : index;
  const chapter = story.chapters[safeIndex];
  const chapterId = chapter?.id;
  const hasChapter = Boolean(chapter);
  const last = chapter?.id === story.chapters.at(-1)?.id;
  const candidate = last ? story.candidate : null;

  useEffect(() => {
    const media = window.matchMedia('(min-width: 64rem)');
    const sync = () => {
      if (contents.current) contents.current.open = media.matches;
    };
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, [hasChapter]);
  useEffect(() => {
    if (chapterId) heading.current?.focus();
  }, [chapterId, candidate, story.job?.status]);
  useEffect(() => {
    if (
      !chapterId ||
      story.job ||
      story.candidate ||
      previousJob.current ||
      story.lastReadChapterId === chapterId
    )
      return;
    update((value) =>
      value.lastReadChapterId === chapterId
        ? value
        : { ...value, lastReadChapterId: chapterId },
    );
  }, [chapterId, story.job, story.candidate, story.lastReadChapterId, update]);
  useEffect(() => {
    const before = previousJob.current;
    previousJob.current = story.job;
    if (before && !story.job && story.chapters.length) {
      const id = story.chapters.at(-1)?.id;
      if (id) router.replace(previewChapterHref(id), { scroll: false });
    }
    if (story.job) feedback.current?.focus();
  }, [story.job, story.chapters, router]);

  const start = (kind: PreviewJob['kind'], instruction: string) => {
    const changed = update((value) =>
      startPreviewJob(
        value,
        kind,
        instruction,
        outcome,
        Date.now(),
        crypto.randomUUID(),
      ),
    );
    if (changed) {
      setNotice('');
      setEditingRewrite(false);
      setOutcome('success');
    }
  };
  const openContents = () => {
    if (!contents.current) return;
    contents.current.open = true;
    contents.current.querySelector('summary')?.focus();
  };
  const navigation = (
    <PreviewChapterNavigation
      previous={story.chapters[safeIndex - 1]}
      next={story.chapters[safeIndex + 1]}
      openContents={openContents}
    />
  );
  return (
    <div className="space-y-6">
      <PreviewStoryHeader story={story} />
      {notice && (
        <Notice role="status" tone="success">
          {t.message(notice)}
        </Notice>
      )}
      {missing && <Notice role="status">{c('missingChapter')}</Notice>}
      {story.job && (
        <div
          id="preview-generation"
          ref={feedback}
          tabIndex={-1}
          className="scroll-mt-6"
        >
          <PreviewGeneration
            job={story.job}
            retry={() => {
              update((value) => {
                if (value.job?.status !== 'failed') return value;
                const job = value.job;
                return startPreviewJob(
                  { ...value, job: null },
                  job.kind,
                  job.instruction,
                  outcome,
                  Date.now(),
                  crypto.randomUUID(),
                );
              });
            }}
            check={() => {
              if (!story.job) return;
              const id = story.job.id;
              update((value) => completePreviewJob(value, id, true));
            }}
            edit={() => {
              if (story.job?.status !== 'failed') return;
              const first = story.job.kind === 'first';
              setEditingRewrite(story.job.kind === 'rewrite');
              if (update((value) => ({ ...value, job: null })) && first)
                router.push('/stories/new/?preview=1');
            }}
          />
        </div>
      )}
      {chapter && (
        <div className="grid items-start gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <PreviewContents
            chapters={story.chapters}
            currentId={chapter.id}
            contentsRef={contents}
            select={() => {
              if (contents.current)
                contents.current.open =
                  window.matchMedia('(min-width: 64rem)').matches;
              heading.current?.focus();
            }}
          />
          <div className="min-w-0 space-y-6">
            {candidate ? (
              <PreviewCandidate
                key={candidate.body}
                original={chapter}
                candidate={candidate}
                headingRef={heading}
                decide={(accept) => {
                  if (update((value) => decidePreviewCandidate(value, accept)))
                    setNotice(
                      accept
                        ? 'В демонстрации выбран новый вариант главы.'
                        : 'Прежний текст главы оставлен без изменений.',
                    );
                }}
              />
            ) : (
              <PreviewChapter
                chapter={chapter}
                index={safeIndex}
                count={story.chapters.length}
                headingRef={heading}
                navigation={navigation}
              />
            )}
            {last && !story.job && !story.candidate && (
              <PreviewAuthorActions
                instruction={story.continuationInstruction}
                changeInstruction={(continuationInstruction) =>
                  update(
                    (value) => ({ ...value, continuationInstruction }),
                    true,
                  )
                }
                start={start}
                limitReached={story.chapters.length >= 100}
                initialRewrite={editingRewrite}
              />
            )}
            {!last && (
              <Notice>
                {story.candidate ? t('pendingDecision') : t('lastOnly')}
                <p className="pt-2">
                  <Link
                    href={previewChapterHref(story.chapters.at(-1)?.id ?? 1)}
                    className={buttonVariants({
                      variant: 'outline',
                      size: 'small',
                    })}
                  >
                    {t('lastChapter')}
                  </Link>
                </p>
              </Notice>
            )}
            {candidate && (
              <p className="text-sm text-muted-foreground">
                {t('chooseFirst')}
              </p>
            )}
          </div>
        </div>
      )}
      <PreviewTools
        outcome={outcome}
        change={setOutcome}
        disabled={Boolean(story.job || story.candidate)}
      />
    </div>
  );
}
