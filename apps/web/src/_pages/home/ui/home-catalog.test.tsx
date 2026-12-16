import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';

import { listCatalog } from '@/shared/api';
import type { CatalogPage, StorySummary } from '@/shared/api';
import { publicCatalogResponse } from '../../../../tests/fixtures/public-reading';
import { HomeCatalog } from './home-catalog';

vi.mock('@/shared/api', () => ({ listCatalog: vi.fn() }));

const page = (items: StorySummary[]): CatalogPage => ({
  ...publicCatalogResponse(items),
  items,
});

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

test('главная использует серверные подборки без повторной загрузки', () => {
  render(<HomeCatalog initialCatalog={page([summary])} />);
  expect(screen.getByRole('article')).toHaveTextContent(summary.title);
  expect(listCatalog).not.toHaveBeenCalled();
});

test('показывает загрузку, затем подборки и не более шести публичных карточек', async () => {
  const ready = Promise.withResolvers<CatalogPage>();
  vi.mocked(listCatalog).mockReturnValue(ready.promise);
  render(<HomeCatalog />);
  expect(screen.getByRole('status')).toHaveTextContent(
    'Загружаем подборки и истории…',
  );
  ready.resolve(
    page(
      Array.from({ length: 9 }, (_, index) => ({ ...summary, id: index + 1 })),
    ),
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
  vi.mocked(listCatalog)
    .mockRejectedValueOnce(new Error('INTERNAL_SECRET'))
    .mockResolvedValueOnce(page([summary]));
  const user = userEvent.setup();
  render(<HomeCatalog />);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Не удалось загрузить данные',
  );
  expect(screen.queryByText(/INTERNAL_SECRET/)).toBeNull();
  const requests = vi.mocked(listCatalog).mock.calls.length;
  await user.click(screen.getByRole('button', { name: 'Попробовать снова' }));
  expect(await screen.findByRole('article')).toBeVisible();
  expect(vi.mocked(listCatalog).mock.calls.length).toBe(requests + 1);
});

test('пустой каталог не показывает фиктивные фандомы и сохраняет переход в библиотеку', async () => {
  vi.mocked(listCatalog).mockResolvedValue(page([]));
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
