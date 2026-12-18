import { expect, test } from 'vitest';
import {
  resolveChapterPosition,
  resolveReaderChapters,
} from './owned-reader-chapters';

const chapter = { id: 'first', text: 'Начало' };
const chapters = [
  { ...chapter, number: 1, operationId: 'op1' },
  { id: 'second', text: 'Исходный', number: 2, operationId: 'op2' },
];
const story = { chapter, chapters };

test('книга без массива глав открывает единственную главу с доступным продолжением', () => {
  const result = resolveReaderChapters(
    { chapter, chapters: [] },
    undefined,
    null,
  );
  expect(result).toEqual([{ ...chapter, number: 1, operationId: null }]);
  expect(resolveChapterPosition(result, null, null).onLatest).toBe(true);
  expect(resolveChapterPosition(chapters, null, null).onLatest).toBe(false);
});

test('ссылка на завершённую операцию выбирает нужную главу даже после следующего запуска', () => {
  const operation = {
    id: 'op2',
    result: { storyId: 'book', chapterId: 'second' },
  };
  expect(resolveChapterPosition(chapters, 'op1', operation)).toMatchObject({
    requestedChapterId: 'first',
    onLatest: false,
    waiting: false,
  });
  expect(
    resolveChapterPosition(chapters, 'new', { ...operation, id: 'new' }),
  ).toMatchObject({
    requestedChapterId: 'second',
    onLatest: true,
    waiting: true,
  });
  expect(resolveChapterPosition(chapters, 'second', null).onLatest).toBe(true);
});

test('подмена текста действует только для принятого текущего варианта и его главы', () => {
  const accepted = {
    id: 'version',
    chapterId: 'second',
    originalText: 'Исходный',
    text: 'Новый',
    choice: 'accept' as const,
  };
  expect(
    resolveReaderChapters(story, 'version', accepted).map((c) => c.text),
  ).toEqual(['Начало', 'Новый']);
  expect(resolveReaderChapters(story, 'other', accepted)).toEqual(chapters);
  expect(
    resolveReaderChapters(story, 'version', {
      ...accepted,
      choice: 'keep_current',
    }),
  ).toEqual(chapters);
  expect(chapters[1].text).toBe('Исходный');
});
