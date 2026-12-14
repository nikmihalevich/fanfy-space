import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';

import type { StorySummary } from '@/shared/api';

import { StoryCard } from './story-card';

const summary: StorySummary = {
  id: 7,
  revision: 0,
  title: 'История у моря',
  language: 'ru',
  fandom: '',
  world: 'Описание',
  characters: [],
  tags: [],
  favorite: false,
  excerpt: '',
  chapterCount: 0,
};

test('показывает метаданные и безопасные ссылки без недоступных действий', () => {
  const title = '<script>alert(1)</script>';
  render(
    <StoryCard
      story={{
        id: 7,
        revision: 0,
        title,
        language: 'ru',
        fandom: '',
        world: 'Описание',
        characters: [],
        tags: ['тайна & море'],
        favorite: false,
        excerpt: '',
        chapterCount: 0,
      }}
    />,
  );
  expect(screen.getByRole('link', { name: title })).toHaveAttribute(
    'href',
    expect.stringMatching(/^\/stories\/7\/?$/),
  );
  const tagLink = screen.getByRole('link', { name: 'тайна & море' });
  expect(
    new URL(
      tagLink.getAttribute('href') ?? '',
      'http://localhost',
    ).searchParams.get('tag'),
  ).toBe('тайна & море');
  expect(screen.getByText('Глав: 0')).toBeVisible();
  expect(screen.getByText('Описание')).toBeVisible();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  expect(document.querySelector('script')).toBeNull();
});

test('история без глав предлагает открыть сведения, а не обещает готовое чтение', () => {
  render(<StoryCard story={{ ...summary, title: '', world: '' }} />);
  expect(screen.getByRole('link', { name: 'Без названия' })).toHaveAttribute(
    'href',
    '/stories/7',
  );
  expect(
    screen.getByRole('link', { name: 'Открыть историю: Без названия' }),
  ).toHaveAttribute('href', '/stories/7');
  expect(screen.getByText(/Пока нет текста глав/)).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /^Читать:/ })).toBeNull();
});

test('превью главы важнее описания мира, чтение не предлагает владельческие действия', () => {
  render(
    <StoryCard
      story={{
        ...summary,
        chapterCount: 2,
        excerpt: 'Начало первой главы',
        favorite: true,
      }}
    />,
  );
  expect(screen.getByText('Начало первой главы')).toBeInTheDocument();
  expect(screen.queryByText(summary.world)).toBeNull();
  expect(screen.getByText('Глав: 2')).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: `Читать: ${summary.title}` }),
  ).toHaveAttribute('href', '/stories/7');
  expect(
    screen.queryByRole('link', {
      name: /Редактировать|Избранное|Опубликовать/,
    }),
  ).toBeNull();
});

test('остальные теги раскрываются; спецсимволы не становятся параметрами URL', async () => {
  const user = userEvent.setup();
  const tags = ['море', 'письма', 'тайна', 'путь & language=en', '<script>'];
  render(<StoryCard story={{ ...summary, tags }} />);
  expect(screen.getByRole('link', { name: tags[3] })).not.toBeVisible();
  await user.click(screen.getByText('Ещё метки: 2'));
  for (const tag of tags) {
    const url = new URL(
      screen.getByRole('link', { name: tag }).getAttribute('href') ?? '',
      'http://localhost',
    );
    expect([...url.searchParams]).toEqual([['tag', tag]]);
  }
  expect(document.querySelector('script')).toBeNull();
});

test('ссылки фандома и меток уточняют все прежние условия без повторения тегов', () => {
  const filters = {
    search: 'море',
    fandom: '',
    language: 'ru',
    tags: ['письма'],
  };
  render(
    <StoryCard
      story={{ ...summary, fandom: 'Остров', tags: ['письма', 'тайна'] }}
      filters={filters}
    />,
  );
  const params = (name: string) =>
    new URL(
      screen.getByRole('link', { name }).getAttribute('href') ?? '',
      'http://localhost',
    ).searchParams;
  expect([...params('Остров')]).toEqual([
    ['search', 'море'],
    ['fandom', 'Остров'],
    ['language', 'ru'],
    ['tag', 'письма'],
  ]);
  expect([...params('тайна')]).toEqual([
    ['search', 'море'],
    ['language', 'ru'],
    ['tag', 'письма'],
    ['tag', 'тайна'],
  ]);
  expect(params('письма').getAll('tag')).toEqual(['письма']);
});
