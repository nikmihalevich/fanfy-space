import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';

import { ReaderEmpty, ReaderError, ReaderLoading } from './reader-feedback';

test('загрузка не имитирует доступную главу или действия', () => {
  render(<ReaderLoading />);
  expect(screen.getByRole('status')).toHaveTextContent('Загружаем историю…');
  expect(screen.getByRole('status').closest('section')).toHaveAttribute(
    'aria-busy',
    'true',
  );
  expect(screen.queryByRole('article')).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
});

test('нет глав — не ошибка доступа и не предложение запустить генерацию', () => {
  render(<ReaderEmpty />);
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(
    'Пока нет глав',
  );
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
});

test('недоступная история не раскрывает причину доступа и не предлагает повтор', () => {
  const retry = vi.fn();
  render(<ReaderError unavailable retry={retry} />);
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
    'История недоступна',
  );
  expect(screen.getByText(/не существует или недоступна/)).toBeInTheDocument();
  expect(screen.queryByRole('button')).toBeNull();
  expect(retry).not.toHaveBeenCalled();
});

test('временная ошибка требует явного повтора и сохраняет ссылку на главу', async () => {
  const retry = vi.fn();
  render(<ReaderError unavailable={false} retry={retry} />);
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Не удалось загрузить данные',
  );
  expect(
    screen.getByText(/Ссылка на выбранную главу сохранится/),
  ).toBeInTheDocument();
  expect(retry).not.toHaveBeenCalled();
  await userEvent.click(
    screen.getByRole('button', { name: 'Попробовать снова' }),
  );
  expect(retry).toHaveBeenCalledTimes(1);
});
