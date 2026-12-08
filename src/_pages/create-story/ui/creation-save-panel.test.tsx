import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';

import { CreationSavePanel } from './creation-save-panel';

test('очистка требует отдельного подтверждения, отмена не меняет черновик', async () => {
  const clear = vi.fn();
  const user = userEvent.setup();
  render(
    <CreationSavePanel
      accountId={7}
      pending={false}
      saved={null}
      busy={false}
      clear={clear}
      finish={vi.fn()}
    />,
  );
  await user.click(screen.getByRole('button', { name: 'Очистить черновик' }));
  await user.click(screen.getByRole('button', { name: 'Отмена' }));
  expect(clear).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Очистить черновик' }));
  await user.click(screen.getByRole('button', { name: 'Да, очистить' }));
  expect(clear).toHaveBeenCalledTimes(1);
  expect(
    screen.queryByRole('region', { name: 'Подтверждение очистки' }),
  ).toBeNull();
});

test('неизвестный результат не предлагает очистку или новую историю', () => {
  render(
    <CreationSavePanel
      accountId={7}
      pending
      saved={null}
      busy={false}
      clear={vi.fn()}
      finish={vi.fn()}
    />,
  );
  expect(
    screen.getByRole('button', { name: 'Повторить исходный запрос' }),
  ).toHaveAttribute('type', 'submit');
  expect(
    screen.queryByRole('button', { name: 'Очистить черновик' }),
  ).toBeNull();
  expect(screen.queryByRole('button', { name: 'Создать историю' })).toBeNull();
});

test('подтверждённое создание показывает ссылку на результат вместо повторной отправки', () => {
  render(
    <CreationSavePanel
      accountId={7}
      pending
      saved={18}
      busy={false}
      clear={vi.fn()}
      finish={vi.fn()}
    />,
  );
  expect(
    screen.getByRole('link', { name: 'Открыть сохранённую историю' }),
  ).toHaveAttribute('href', '/stories/18');
  expect(screen.queryByRole('button')).toBeNull();
});
