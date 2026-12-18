import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';

import { PreviewAuthorActions } from './preview-author-actions';

it('продолжение — основное действие; переписывание требует отдельного запуска', async () => {
  const user = userEvent.setup();
  const start = vi.fn();
  render(
    <PreviewAuthorActions
      instruction="Больше диалогов"
      changeInstruction={vi.fn()}
      start={start}
      limitReached={false}
    />,
  );
  await user.click(
    screen.getByRole('button', { name: 'Написать следующую главу' }),
  );
  expect(start).toHaveBeenLastCalledWith('continue', 'Больше диалогов');
  start.mockClear();
  await user.click(
    screen.getByRole('button', { name: 'Переписать текущую главу' }),
  );
  expect(start).not.toHaveBeenCalled();
  expect(
    screen.getByLabelText('Что изменить в главе?', { exact: false }),
  ).toHaveFocus();
  await user.click(
    screen.getByRole('button', { name: 'Подготовить другой вариант' }),
  );
  expect(start).toHaveBeenLastCalledWith('rewrite', 'Больше диалогов');
  await user.click(screen.getByRole('button', { name: 'Отмена' }));
  expect(
    screen.getByRole('button', { name: 'Написать следующую главу' }),
  ).toBeVisible();
});
