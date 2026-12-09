import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';

import { HomeHero } from './home-hero';

test('обычная главная ведёт в рабочее создание и объясняет ограничения', () => {
  render(<HomeHero createHref="/stories/new/" preview={false} />);
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
    'Твоя магия фанфиков',
  );
  expect(screen.getByRole('link', { name: 'Создать историю' })).toHaveAttribute(
    'href',
    '/stories/new',
  );
  expect(
    screen.getByText(/Настоящий вход и генерация пока недоступны/),
  ).toBeVisible();
});

test('stage явно обозначает демо, вкладочное хранение и отсутствие настоящего ИИ', () => {
  render(<HomeHero createHref="/stories/new/?preview=1" preview />);
  expect(
    screen.getByRole('link', { name: 'Попробовать создание в демо' }),
  ).toHaveAttribute('href', '/stories/new?preview=1');
  expect(
    screen.getByText(/История хранится только в этой вкладке/),
  ).toBeVisible();
  expect(screen.getByText(/Вход и ИИ выключены/)).toBeVisible();
});

test('иллюстрация заменяется через слот, не меняя текст и действия', () => {
  render(
    <HomeHero
      createHref="/stories/new/"
      preview={false}
      illustration={<svg role="img" aria-label="Миры историй" />}
    />,
  );
  expect(screen.getByRole('img', { name: 'Миры историй' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Читать истории' })).toHaveAttribute(
    'href',
    '/library',
  );
});
