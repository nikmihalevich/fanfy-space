import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { StoryReader } from './story-reader';

const navigation = {
  requestedChapterId: null,
  getChapterHref: (id: string | number) =>
    `/stories/7/?chapter=${id}#chapter-heading`,
};
const story = {
  id: 7,
  title: 'Книга',
  language: 'ru',
  fandom: '',
  world: '',
  characters: [],
  tags: [],
  chapters: [
    { id: 11, title: 'Начало', body: 'Первая строка' },
    { id: 25, title: 'Финал', body: 'Последняя строка' },
  ],
};

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});
afterEach(() => vi.unstubAllGlobals());

test('оглавление получает фокус, а после смены главы фокус переходит на заголовок', () => {
  const view = render(<StoryReader story={story} navigation={navigation} />);
  expect(screen.getByText('Первая строка')).toBeVisible();
  fireEvent.click(screen.getAllByRole('button', { name: 'Содержание' })[0]);
  expect(screen.getByText('Содержание · 2').closest('summary')).toHaveFocus();
  view.rerender(
    <StoryReader
      story={story}
      navigation={{ ...navigation, requestedChapterId: '25' }}
    />,
  );
  expect(screen.getByRole('heading', { name: 'Финал' })).toHaveFocus();
  expect(
    screen.getByText('Содержание · 2').closest('details'),
  ).not.toHaveAttribute('open');
});

test('замена главы и дополнительные блоки сохраняют навигацию', () => {
  render(
    <StoryReader
      story={story}
      navigation={{ ...navigation, requestedChapterId: '25' }}
      headerExtra={<p>Метки</p>}
      afterChapter={<p>Продолжение</p>}
      renderChapter={(id, links) => (
        <section>
          Версия {id}
          {links}
        </section>
      )}
    />,
  );
  expect(screen.getByText('Версия 25')).toBeVisible();
  expect(screen.queryByText('Последняя строка')).toBeNull();
  expect(screen.getByText('Метки')).toBeVisible();
  expect(screen.getByText('Продолжение')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Назад' })).toHaveAttribute(
    'href',
    '/stories/7?chapter=11#chapter-heading',
  );
});

test('пустая книга сохраняет заголовок и не показывает навигацию', () => {
  render(
    <StoryReader navigation={navigation} story={{ ...story, chapters: [] }} />,
  );
  expect(screen.getByText('Книга')).toBeVisible();
  expect(screen.getByText('Пока нет глав')).toBeVisible();
  expect(screen.queryByRole('navigation')).toBeNull();
});

test('при неизвестном идентификаторе предупреждает и показывает первую главу', () => {
  render(
    <StoryReader
      story={story}
      navigation={{ ...navigation, requestedChapterId: 'missing' }}
    />,
  );
  expect(
    screen.getByText('Такой главы нет. Открыта первая глава.'),
  ).toBeVisible();
  expect(screen.getByText('Первая строка')).toBeVisible();
});
