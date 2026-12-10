import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';

import { ProfilePopover } from './profile-popover';

afterEach(() => vi.unstubAllEnvs());

test('гостевая панель честно сообщает о неподключённом входе', async () => {
  const user = userEvent.setup();
  const request = vi.spyOn(globalThis, 'fetch');
  render(<ProfilePopover />);
  await user.click(screen.getByRole('button', { name: 'Открыть профиль' }));
  const panel = await screen.findByRole('dialog', { name: 'Профиль' });
  expect(within(panel).getByText('Вы ещё не вошли')).toBeVisible();
  await user.click(within(panel).getByRole('button', { name: 'Войти' }));
  expect(within(panel).getByRole('status')).toHaveTextContent(
    'Пока недоступно',
  );
  expect(request).not.toHaveBeenCalled();
});

test('переключатель меняет только dev-представление, не сессию и баланс', async () => {
  vi.stubEnv('NODE_ENV', 'development');
  const user = userEvent.setup();
  const request = vi.spyOn(globalThis, 'fetch');
  const localWrite = vi.spyOn(Storage.prototype, 'setItem');
  const storageClear = vi.spyOn(Storage.prototype, 'clear');
  const storageRemove = vi.spyOn(Storage.prototype, 'removeItem');
  const cookie = document.cookie;
  render(<ProfilePopover />);
  await user.click(screen.getByRole('button', { name: 'Открыть профиль' }));
  const panel = await screen.findByRole('dialog', { name: 'Профиль' });
  expect(within(panel).getByText('Тестовые данные')).toBeVisible();
  await user.click(
    within(panel).getByRole('combobox', { name: 'Состояние профиля' }),
  );
  await user.click(await screen.findByRole('option', { name: 'Пользователь' }));
  expect(within(panel).getByText('Тестовый автор')).toBeVisible();
  for (const action of ['Пополнить', 'История кредитов', 'Выйти']) {
    await user.click(within(panel).getByRole('button', { name: action }));
    expect(within(panel).getByRole('status')).toHaveTextContent(
      'Пока недоступно',
    );
    expect(within(panel).getByText('12', { exact: true })).toBeVisible();
    expect(within(panel).getByText('Тестовый автор')).toBeVisible();
  }
  expect(request).not.toHaveBeenCalled();
  expect(localWrite).not.toHaveBeenCalled();
  expect(storageClear).not.toHaveBeenCalled();
  expect(storageRemove).not.toHaveBeenCalled();
  expect(document.cookie).toBe(cookie);
});

test.each(['', '1'])(
  'production не содержит тестовый профиль, даже при stage=%s',
  async (stage) => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('FNF_STAGE_DEMOS', stage);
    const user = userEvent.setup();
    render(<ProfilePopover />);
    await user.click(screen.getByRole('button', { name: 'Открыть профиль' }));
    const panel = await screen.findByRole('dialog', { name: 'Профиль' });
    expect(within(panel).queryByRole('combobox')).not.toBeInTheDocument();
    expect(within(panel).queryByText('Тестовые данные')).toBeNull();
    expect(within(panel).queryByText('Тестовый автор')).toBeNull();
    expect(within(panel).queryByText('12', { exact: true })).toBeNull();
    expect(within(panel).getByRole('button', { name: 'Войти' })).toBeVisible();
  },
);
