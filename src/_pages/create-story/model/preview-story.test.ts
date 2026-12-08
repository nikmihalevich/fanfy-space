import { describe, expect, it } from 'vitest';

import {
  completePreviewJob,
  decidePreviewCandidate,
  emptyPreview,
  readPreview,
  startPreviewJob,
} from './preview-story';

const draft = () => ({
  ...emptyPreview(),
  draft: {
    ...emptyPreview().draft,
    title: 'История',
    characters: [{ name: 'Мира', description: '' }],
  },
});
const first = () =>
  startPreviewJob(draft(), 'first', 'Начать с письма', 'success', 0, 'first');
const reading = () => completePreviewJob(first(), 'first');

describe('изолированный сценарий создания и глав', () => {
  it('читает прежние записи без позиции и проверяет новый ID главы', () => {
    const original = reading();
    const { lastReadChapterId, ...legacy } = original;
    expect(lastReadChapterId).toBe(1);
    expect(readPreview(JSON.stringify(legacy)).chapters).toHaveLength(1);
    expect(readPreview(JSON.stringify(original)).lastReadChapterId).toBe(1);
    expect(() =>
      readPreview(JSON.stringify({ ...original, lastReadChapterId: 99 })),
    ).toThrow();
  });
  it('создание сразу начинает первую главу и не допускает двойного запуска', () => {
    const pending = first();
    expect(pending.job?.kind).toBe('first');
    expect(
      startPreviewJob(pending, 'first', '', 'success', 1, 'duplicate'),
    ).toBe(pending);
    expect(
      startPreviewJob(emptyPreview(), 'first', '', 'success', 0, 'invalid').job,
    ).toBeNull();
    const result = reading();
    expect(result.chapters).toHaveLength(1);
    expect(result.chapters[0].body).toContain('Мира');
    expect(result.candidate).toBeNull();
    expect(completePreviewJob(result, 'first')).toBe(result);
  });

  it('продолжение добавляет главу, переписывание сохраняет прежнюю до решения', () => {
    const original = reading();
    const next = completePreviewJob(
      startPreviewJob(original, 'continue', '', 'success', 0, 'next'),
      'next',
    );
    expect(next.chapters.map((entry) => entry.id)).toEqual([1, 2]);
    const rewritten = completePreviewJob(
      startPreviewJob(next, 'rewrite', '', 'success', 0, 'rewrite'),
      'rewrite',
    );
    expect(rewritten.chapters).toBe(next.chapters);
    expect(rewritten.candidate?.id).toBe(2);
    expect(
      startPreviewJob(rewritten, 'continue', '', 'success', 0, 'blocked'),
    ).toBe(rewritten);
    expect(decidePreviewCandidate(rewritten, false).chapters).toEqual(
      next.chapters,
    );
    const accepted = decidePreviewCandidate(rewritten, true);
    expect(accepted.chapters[0]).toEqual(next.chapters[0]);
    expect(accepted.chapters[1]).toEqual(rewritten.candidate);
    expect(accepted.candidate).toBeNull();
  });

  it('неизвестный результат проверяется с прежним ID, а не новым запросом', () => {
    const pending = startPreviewJob(
      draft(),
      'first',
      '',
      'unknown',
      0,
      'same-id',
    );
    const uncertain = completePreviewJob(pending, 'same-id');
    expect(uncertain.job?.status).toBe('unknown');
    expect(completePreviewJob(uncertain, 'same-id')).toBe(uncertain);
    expect(
      startPreviewJob(uncertain, 'first', '', 'success', 1, 'new-id'),
    ).toBe(uncertain);
    expect(completePreviewJob(uncertain, 'wrong-id', true)).toBe(uncertain);
    const checked = completePreviewJob(uncertain, 'same-id', true);
    expect(checked.chapters).toHaveLength(1);
    expect(completePreviewJob(checked, 'same-id', true)).toBe(checked);
  });

  it('ошибка не превращается в успех и сохраняет все параметры', () => {
    const pending = startPreviewJob(
      draft(),
      'first',
      'Не терять инструкцию',
      'error',
      0,
      'failed',
    );
    const failed = completePreviewJob(pending, 'failed');
    expect(failed.job?.status).toBe('failed');
    expect(failed.job?.instruction).toBe('Не терять инструкцию');
    expect(failed.chapters).toHaveLength(0);
    expect(failed.draft).toEqual(pending.draft);
    expect(completePreviewJob(failed, 'failed', true)).toBe(failed);
  });

  it('восстанавливает ожидание и кандидата, отвергает повреждённые записи', () => {
    expect(readPreview(null)).toEqual(emptyPreview());
    expect(readPreview(JSON.stringify(first())).job?.id).toBe('first');
    const candidate = completePreviewJob(
      startPreviewJob(reading(), 'rewrite', '', 'success', 0, 'candidate'),
      'candidate',
    );
    expect(readPreview(JSON.stringify(candidate))).toEqual(candidate);
    for (const value of [
      { ...first(), version: 2 },
      { ...first(), job: { ...first().job, kind: 'other' } },
      { ...candidate, chapters: [] },
      {
        ...reading(),
        chapters: [reading().chapters[0], reading().chapters[0]],
      },
    ])
      expect(() => readPreview(JSON.stringify(value))).toThrow();
    expect(() => readPreview('broken')).toThrow();
  });
});
