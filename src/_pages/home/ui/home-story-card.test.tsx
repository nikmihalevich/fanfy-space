import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';

import type { StorySummary } from '@/shared/api';
import { HomeStoryCard } from './home-story-card';

const summary: StorySummary = {
  id: 7,
  revision: 0,
  title: '',
  language: 'ru',
  fandom: '',
  world: 'Описание мира',
  characters: [],
  tags: [],
  favorite: true,
  chapterCount: 0,
  excerpt: '',
};

test('история без глав не обещает готовое чтение и не предлагает владельческие действия', () => {
  render(<HomeStoryCard story={summary} />);
  expect(
    screen.getByRole('link', { name: 'Открыть историю: Без названия' }),
  ).toHaveAttribute('href', '/stories/7');
  expect(screen.getByText('Глав: 0')).toBeVisible();
  expect(screen.getByText('Описание мира')).toBeVisible();
  expect(screen.queryByRole('link', { name: /^Читать:/ })).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
});

test('превью приоритетнее мира, пользовательский текст не становится HTML', () => {
  const title = '<script>alert(1)</script>';
  render(
    <HomeStoryCard
      story={{ ...summary, title, chapterCount: 2, excerpt: 'Начало главы' }}
    />,
  );
  expect(
    screen.getByRole('link', { name: `Читать: ${title}` }),
  ).toHaveAttribute('href', '/stories/7');
  expect(screen.getByText('Начало главы')).toBeVisible();
  expect(screen.queryByText('Описание мира')).toBeNull();
  expect(document.querySelector('script')).toBeNull();
});
