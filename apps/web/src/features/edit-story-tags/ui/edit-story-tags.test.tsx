import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { AuthoringRequestError } from '@/shared/api';
import { EditStoryTags } from './edit-story-tags';

const request = vi.hoisted(() => vi.fn());
vi.mock('@/shared/api', async (original) => ({
  ...(await original<object>()),
  authoringRequest: request,
}));

const props = {
  accountId: 'owner',
  storyId: 'book',
  csrf: 'token',
  initial: { revision: 1, tags: [] },
};
const updated = {
  revision: 2,
  tags: [{ name: 'Мистика', pending: true }],
};
function click(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}
beforeEach(() => {
  localStorage.clear();
  request.mockReset();
});

it('блокирует сохранение незаполненной строки и отменяет изменения без запроса', () => {
  render(<EditStoryTags {...props} />);
  click('Изменить метки');
  click('Добавить метку');
  expect(
    screen.getByRole('button', { name: 'Сохранить метки' }),
  ).toBeDisabled();
  click('Отмена');
  click('Изменить метки');
  expect(screen.getByRole('button', { name: 'Сохранить метки' })).toBeEnabled();
  expect(request).not.toHaveBeenCalled();
});

it('после конфликта загружает текущие метки только по действию автора', async () => {
  request.mockRejectedValueOnce(new AuthoringRequestError(409, 'CONFLICT'));
  render(<EditStoryTags {...props} />);
  click('Изменить метки');
  click('Сохранить метки');
  await screen.findByText(/Метки изменились/);
  expect(request).toHaveBeenCalledOnce();
  request.mockResolvedValueOnce({ currentTags: updated });
  click('Загрузить текущие метки');
  expect(await screen.findByText(/Мистика · На рассмотрении/)).toBeVisible();
  expect(request.mock.calls[1][0]).toBe('story/?id=book');
});

it('после потери ответа и повторного открытия книги повторяет исходный запрос вручную', async () => {
  request.mockRejectedValueOnce(new Error());
  const first = render(<EditStoryTags {...props} />);
  click('Изменить метки');
  click('Сохранить метки');
  await screen.findByText(/Сохранение не подтверждено/);
  first.unmount();
  render(<EditStoryTags {...props} />);
  expect(request).toHaveBeenCalledOnce();
  request.mockResolvedValueOnce(updated);
  click('Повторить сохранение');
  await screen.findByText('Метки сохранены.');
  expect(request.mock.calls[1]).toEqual(request.mock.calls[0]);
  expect(screen.getByText(/Мистика · На рассмотрении/)).toBeVisible();
});
