import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { ReaderEmpty } from './reader-empty';
test('нет глав — не ошибка доступа и не предложение запустить генерацию', () => {
  render(<ReaderEmpty />);
  expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(
    'Пока нет глав',
  );
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
});
