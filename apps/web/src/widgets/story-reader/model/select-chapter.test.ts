import { expect, test } from 'vitest';

import { selectChapter } from './select-chapter';

const chapters = [
  { id: 8, revision: 0, title: 'Первая', body: 'Текст' },
  { id: 21, revision: 0, title: 'Вторая', body: 'Текст' },
];

test('выбирает по id, а не порядковому номеру', () => {
  expect(selectChapter(chapters, '21')).toEqual({
    index: 1,
    chapter: chapters[1],
    missing: false,
  });
});

test.each([null, '', '2', 'abc', '999', '08'])(
  'без подходящей главы открывает первую: %s',
  (requested) => {
    const result = selectChapter(chapters, requested);
    expect(result.index).toBe(0);
    expect(result.chapter).toBe(chapters[0]);
    expect(result.missing).toBe(Boolean(requested));
  },
);

test('обрабатывает историю без глав', () => {
  expect(selectChapter([], '21')).toEqual({
    index: 0,
    chapter: undefined,
    missing: false,
  });
});
