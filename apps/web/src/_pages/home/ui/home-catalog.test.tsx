import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';

import { listStories } from '@/shared/api';
import type { StorySummary } from '@/shared/api';
import { HomeCatalog } from './home-catalog';

vi.mock('@/shared/api', () => ({ listStories: vi.fn() }));

const summary: StorySummary = {
  id: 7,
  revision: 0,
  title: 'История у моря',
  language: 'ru',
  fandom: 'Остров',
  world: 'Описание мира',
  characters: [],
  tags: ['тайна'],
  favorite: false,
  chapterCount: 2,
  excerpt: 'Начало главы',
};

test('показывает загрузку, затем подборки и не более шести публичных карточек', async () => {
  const ready = Promise.withResolvers<StorySummary[]>();
  vi.mocked(listStories).mockReturnValue(ready.promise);
  render(<HomeCatalog />);
  expect(screen.getByRole('status')).toHaveTextContent(
    'Загружаем подборки и истории…',
  );
  ready.resolve(
    Array.from({ length: 9 }, (_, index) => ({ ...summary, id: index + 1 })),
  );
  expect(await screen.findAllByRole('article')).toHaveLength(6);
  const fandoms = screen.getByRole('region', { name: 'Найди свою вселенную' });
  expect(within(fandoms).getByRole('link', { name: 'Остров' })).toHaveAttribute(
    'href',
    '/library?fandom=%D0%9E%D1%81%D1%82%D1%80%D0%BE%D0%B2',
  );
  const tags = screen.getByRole('region', { name: 'Истории по меткам' });
  expect(within(tags).getByRole('link', { name: 'тайна' })).toBeVisible();
});

test('ошибка требует явного повтора и не раскрывает детали ответа', async () => {
  vi.mocked(listStories)
    .mockRejectedValueOnce(new Error('INTERNAL_SECRET'))
    .mockResolvedValueOnce([summary]);
  const user = userEvent.setup();
  render(<HomeCatalog />);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Не удалось загрузить данные',
  );
  expect(screen.queryByText(/INTERNAL_SECRET/)).toBeNull();
  const requests = vi.mocked(listStories).mock.calls.length;
  await user.click(screen.getByRole('button', { name: 'Попробовать снова' }));
  expect(await screen.findByRole('article')).toBeVisible();
  expect(vi.mocked(listStories).mock.calls.length).toBe(requests + 1);
});

test('пустой каталог не показывает фиктивные фандомы и сохраняет переход в библиотеку', async () => {
  vi.mocked(listStories).mockResolvedValue([]);
  render(<HomeCatalog />);
  expect(
    await screen.findByRole('heading', { name: 'Пока нет публичных историй' }),
  ).toBeVisible();
  expect(screen.queryByRole('article')).toBeNull();
  expect(
    screen.queryByRole('heading', { name: 'Найди свою вселенную' }),
  ).toBeNull();
  expect(
    screen.queryByRole('heading', { name: 'Истории по меткам' }),
  ).toBeNull();
  expect(screen.getByRole('link', { name: 'Все истории' })).toHaveAttribute(
    'href',
    '/library',
  );
});
