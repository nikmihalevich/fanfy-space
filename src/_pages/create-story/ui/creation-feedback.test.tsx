import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';

import { CreationError, CreationLoading } from './creation-feedback';

test('загрузка сообщает о проверке сессии, не показывая форму', () => {
  render(<CreationLoading>Проверяем сессию…</CreationLoading>);
  expect(screen.getByRole('status')).toHaveTextContent('Проверяем сессию…');
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
});

test('ошибка предлагает только явную повторную проверку', async () => {
  const retry = vi.fn();
  const user = userEvent.setup();
  render(<CreationError retry={retry} />);
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Не удалось загрузить данные. Проверьте соединение и попробуйте ещё раз.',
  );
  expect(retry).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Попробовать снова' }));
  expect(retry).toHaveBeenCalledOnce();
});
