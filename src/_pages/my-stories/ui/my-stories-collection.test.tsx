import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';

import { ApiError, listMyStories } from '@/shared/api';
import type * as ApiModule from '@/shared/api';
import type { OwnedStorySummary } from '@/shared/api';

import { MyStoriesCollection } from './my-stories-collection';

vi.mock('@/shared/api', async (original) => ({
  ...(await original<typeof ApiModule>()),
  listMyStories: vi.fn(),
}));
const draft: OwnedStorySummary = {
  id: 8,
  revision: 0,
  title: 'Личный черновик',
  language: 'ru',
  fandom: '',
  world: '',
  tags: [],
  characters: [],
  favorite: false,
  chapterCount: 0,
  excerpt: '',
  publicationStatus: 'draft',
};

test('различает загрузку, пустой личный список и локальный черновик формы', async () => {
  vi.mocked(listMyStories).mockResolvedValue([]);
  render(<MyStoriesCollection />);
  expect(screen.getByText('Загружаем ваши истории…')).toBeInTheDocument();
  expect(
    await screen.findByText('У вас пока нет сохранённых историй'),
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Создать историю' })).toHaveAttribute(
    'href',
    '/stories/new',
  );
});

test('показывает статус и ссылку на историю, не предлагая публикацию', async () => {
  vi.mocked(listMyStories).mockResolvedValue([
    draft,
    { ...draft, id: 9, title: 'Публичная', publicationStatus: 'published' },
  ]);
  render(<MyStoriesCollection />);
  expect(
    await screen.findByText('Не опубликована · только вам'),
  ).toBeInTheDocument();
  expect(screen.getByText('Опубликована', { exact: true })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: draft.title })).toHaveAttribute(
    'href',
    '/stories/8',
  );
  expect(
    screen.getByRole('link', { name: `Редактировать: ${draft.title}` }),
  ).toHaveAttribute('href', '/stories/8/edit');
  expect(
    screen.queryByRole('button', { name: 'Опубликовать' }),
  ).not.toBeInTheDocument();
});

test('после смены сессии очищает прежний список и даёт повторить проверку', async () => {
  vi.mocked(listMyStories)
    .mockResolvedValueOnce([draft])
    .mockRejectedValueOnce(new ApiError(401))
    .mockResolvedValueOnce([]);
  render(<MyStoriesCollection />);
  await screen.findByText(draft.title);
  act(() => window.dispatchEvent(new Event('focus')));
  expect(screen.queryByText(draft.title)).not.toBeInTheDocument();
  await screen.findByRole('heading', { name: 'Нужна действующая сессия' });
  await userEvent.click(
    screen.getByRole('button', { name: 'Проверить сессию' }),
  );
  await screen.findByText('У вас пока нет сохранённых историй');
});

test('временный отказ требует явного повтора и не сохраняет чужой текст', async () => {
  vi.mocked(listMyStories)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce([draft]);
  render(<MyStoriesCollection />);
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Попробовать снова' }),
    ).toBeInTheDocument(),
  );
  await userEvent.click(
    screen.getByRole('button', { name: 'Попробовать снова' }),
  );
  await screen.findByText(draft.title);
});

test('при обновлении сразу скрывает список, пока права перепроверяются', async () => {
  const pending = Promise.withResolvers<OwnedStorySummary[]>();
  vi.mocked(listMyStories)
    .mockResolvedValueOnce([draft])
    .mockReturnValueOnce(pending.promise);
  render(<MyStoriesCollection />);
  await screen.findByText(draft.title);
  await userEvent.click(
    screen.getByRole('button', { name: 'Обновить список' }),
  );
  expect(screen.queryByText(draft.title)).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent(
    'Загружаем ваши истории…',
  );
  await act(async () => pending.resolve([]));
  await screen.findByText('У вас пока нет сохранённых историй');
});

test('после bfcache не возвращает текст предыдущего аккаунта', async () => {
  vi.mocked(listMyStories)
    .mockResolvedValueOnce([draft])
    .mockRejectedValueOnce(new ApiError(401));
  render(<MyStoriesCollection />);
  await screen.findByText(draft.title);
  act(() =>
    window.dispatchEvent(
      new PageTransitionEvent('pageshow', { persisted: true }),
    ),
  );
  expect(screen.queryByText(draft.title)).toBeNull();
  await screen.findByRole('heading', { name: 'Нужна действующая сессия' });
});
