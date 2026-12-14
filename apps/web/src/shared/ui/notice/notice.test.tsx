import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';

import { Notice } from './notice';

test('ошибка и подтверждение сообщаются текстом с заданной ролью', () => {
  const { rerender } = render(
    <Notice role="alert" tone="danger">
      Не закрывайте страницу.
    </Notice>,
  );
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Не закрывайте страницу.',
  );
  rerender(
    <Notice role="status" tone="success">
      Изменения сохранены.
    </Notice>,
  );
  expect(screen.getByRole('status')).toHaveTextContent('Изменения сохранены.');
  expect(screen.queryByRole('img')).toBeNull();
});
