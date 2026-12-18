import { commonCopy, createCopy } from '@/shared/lib/i18n';
import type { Locale } from '@/shared/lib/i18n';

import { previewCopy } from '../../config/preview/preview-copy';
import type { PreviewStory } from './preview-story';

export function previewSummary(story: PreviewStory, locale: Locale = 'ru') {
  const t = createCopy(previewCopy, locale);
  const c = createCopy(commonCopy, locale);
  const last = story.chapters.at(-1);
  const chapterId = story.candidate?.id ?? story.lastReadChapterId ?? last?.id;
  const href = chapterId
    ? `/stories/preview/?chapter=${chapterId}#preview-chapter-heading`
    : '/stories/preview/';
  if (story.job) {
    const job = story.job;
    if (job.status === 'failed')
      return {
        status: t('failed'),
        description: t('failedSummary'),
        action: t('fix'),
        tone: 'error' as const,
        href: '/stories/preview/#preview-generation',
      };
    if (job.status === 'unknown')
      return {
        status: t('needsCheck'),
        description: t('unknownSummary'),
        action: c('check'),
        tone: 'attention' as const,
        href: '/stories/preview/#preview-generation',
      };
    return {
      status:
        job.kind === 'first'
          ? t('firstPending')
          : job.kind === 'rewrite'
            ? t('rewritePending')
            : t('nextPending'),
      description: t('pendingSummary'),
      action: c('open'),
      tone: 'pending' as const,
      href: '/stories/preview/#preview-generation',
    };
  }
  if (story.candidate)
    return {
      status: t('candidatePending'),
      description: t('candidateSummary'),
      action: t('chooseVersion'),
      tone: 'attention' as const,
      href,
    };
  return {
    status: t('ready'),
    description: story.lastReadChapterId
      ? t('resumeChapter', { number: story.lastReadChapterId })
      : t('resumeLast'),
    action: t('resume'),
    tone: 'ready' as const,
    href,
  };
}
