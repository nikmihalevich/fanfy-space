import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';

import { LibraryEmpty, LibraryError, LibraryLoading } from './library-feedback';

test('загрузка объявляется одним статусом, скелетоны не имитируют доступные действия', () => {
  render(<LibraryLoading />);
  expect(screen.getByRole('status')).toHaveTextContent('Загружаем каталог…');
  expect(screen.getByRole('status').closest('section')).toHaveAttribute(
    'aria-busy',
    'true',
  );
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByRole('searchbox')).toBeNull();
  expect(screen.queryByRole('article')).toBeNull();
});

test('пустой каталог отделён от личных неопубликованных историй', () => {
  render(<LibraryEmpty filtered={false} />);
  expect(
    screen.getByRole('heading', {
      level: 3,
      name: 'Пока нет публичных историй',
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/неопубликованные истории остаются/),
  ).toBeInTheDocument();
  expect(screen.queryByRole('button')).toBeNull();
});

test('пустая выдача предлагает изменить условия, не выдаёт её за пустой каталог', () => {
  render(<LibraryEmpty filtered />);
  expect(
    screen.getByRole('heading', { level: 3, name: 'Ничего не найдено' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/Измените запрос или сбросьте фильтры/),
  ).toBeInTheDocument();
  expect(screen.queryByText('Пока нет публичных историй')).toBeNull();
});

test('ошибка предлагает только явный повтор и сообщает о сохранении условий в ссылке', async () => {
  const retry = vi.fn();
  const user = userEvent.setup();
  render(<LibraryError retry={retry} />);
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Не удалось загрузить данные',
  );
  expect(
    screen.getByRole('heading', {
      level: 2,
      name: 'Не удалось загрузить библиотеку',
    }),
  ).toBeInTheDocument();
  expect(screen.getByText(/фильтры в ссылке сохранятся/)).toBeInTheDocument();
  expect(retry).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Попробовать снова' }));
  expect(retry).toHaveBeenCalledTimes(1);
});
