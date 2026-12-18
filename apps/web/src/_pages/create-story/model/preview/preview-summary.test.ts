import { expect, it } from 'vitest';

import {
  completePreviewJob,
  emptyPreview,
  startPreviewJob,
} from './preview-story';
import { previewSummary } from './preview-summary';

const pending = () =>
  startPreviewJob(
    {
      ...emptyPreview(),
      draft: { ...emptyPreview().draft, title: 'История' },
    },
    'first',
    '',
    'success',
    0,
    'first',
  );

it('показывает подготовку первой главы вместо обычной пустой книги', () => {
  expect(previewSummary(pending())).toMatchObject({
    status: 'Первая глава готовится',
    tone: 'pending',
    href: '/stories/preview/#preview-generation',
  });
});

it('ошибка, неизвестный результат и кандидат ведут к нужному действию', () => {
  const failed = {
    ...pending(),
    job: { ...pending().job!, status: 'failed' as const },
  };
  expect(previewSummary(failed).action).toBe('Исправить и продолжить');
  expect(
    previewSummary({ ...failed, job: { ...failed.job, status: 'unknown' } })
      .action,
  ).toBe('Проверить результат');
  const reading = completePreviewJob(pending(), 'first');
  const candidate = completePreviewJob(
    startPreviewJob(reading, 'rewrite', '', 'success', 0, 'rewrite'),
    'rewrite',
  );
  expect(previewSummary(candidate)).toMatchObject({
    status: 'Новый вариант ждёт выбора',
    href: '/stories/preview/?chapter=1#preview-chapter-heading',
  });
});

it('возвращает к последней открытой главе, но при выборе версии — к кандидату', () => {
  const first = completePreviewJob(pending(), 'first');
  const next = completePreviewJob(
    startPreviewJob(first, 'continue', '', 'success', 0, 'next'),
    'next',
  );
  expect(previewSummary({ ...next, lastReadChapterId: 1 }).href).toBe(
    '/stories/preview/?chapter=1#preview-chapter-heading',
  );
  const candidate = completePreviewJob(
    startPreviewJob(next, 'rewrite', '', 'success', 0, 'rewrite'),
    'rewrite',
  );
  expect(previewSummary({ ...candidate, lastReadChapterId: 1 }).href).toBe(
    '/stories/preview/?chapter=2#preview-chapter-heading',
  );
});
