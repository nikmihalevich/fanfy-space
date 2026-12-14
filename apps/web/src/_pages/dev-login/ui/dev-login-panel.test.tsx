import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { DevLoginPanel } from './dev-login-panel';

const anonymous = { account: null, csrfToken: null, expiresAt: null };
afterEach(() => {
  history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

test('не обменивает ссылку до подтверждения и убирает секрет из адреса', async () => {
  history.replaceState(null, '', `/dev/login/#${'a'.repeat(43)}`);
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json(anonymous));
  vi.stubGlobal('fetch', fetcher);
  render(<DevLoginPanel />);
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Войти в тестовый аккаунт' }),
    ).toBeEnabled(),
  );
  expect(location.hash).toBe('');
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toBe('/api/dev/auth/session/');
});

test('потерянный ответ не вызывает автоматический повтор обмена', async () => {
  history.replaceState(null, '', `/dev/login/#${'a'.repeat(43)}`);
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(anonymous))
    .mockRejectedValueOnce(new TypeError('Network failure'));
  vi.stubGlobal('fetch', fetcher);
  render(<DevLoginPanel />);
  const user = userEvent.setup();
  const button = screen.getByRole('button', {
    name: 'Войти в тестовый аккаунт',
  });
  await waitFor(() => expect(button).toBeEnabled());
  await user.click(button);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Вход не подтверждён',
  );
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(
    screen.queryByRole('button', { name: 'Войти в тестовый аккаунт' }),
  ).not.toBeInTheDocument();
});

test('существующая обычная сессия восстанавливается без ссылки и выходит с CSRF', async () => {
  const session = {
    account: { id: '550e8400-e29b-41d4-a716-446655440000' },
    csrfToken: 'c'.repeat(43),
    expiresAt: '2026-12-21T12:00:00.000Z',
  };
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(session))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetcher);
  render(<DevLoginPanel />);
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole('button', { name: 'Выйти из этой сессии' }),
  );
  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent(
      'Текущая сессия завершена',
    ),
  );
  expect(fetcher).toHaveBeenLastCalledWith(
    '/api/dev/auth/logout/',
    expect.objectContaining({
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': session.csrfToken,
      },
    }),
  );
});

test('ожидание обмена видно, кнопка заблокирована и не запускает второй запрос', async () => {
  history.replaceState(null, '', `/dev/login/#${'a'.repeat(43)}`);
  let complete: ((response: Response) => void) | undefined;
  const pending = new Promise<Response>((resolve) => {
    complete = resolve;
  });
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(anonymous))
    .mockReturnValueOnce(pending);
  vi.stubGlobal('fetch', fetcher);
  render(<DevLoginPanel />);
  const user = userEvent.setup();
  const button = screen.getByRole('button', {
    name: 'Войти в тестовый аккаунт',
  });
  await waitFor(() => expect(button).toBeEnabled());
  await user.click(button);
  expect(button).toBeDisabled();
  expect(button).toHaveAttribute('aria-busy', 'true');
  expect(screen.getByRole('status')).toHaveTextContent('Выполняем вход');
  await user.click(button);
  expect(fetcher).toHaveBeenCalledTimes(2);
  complete?.(
    Response.json({ error: { code: 'DEV_LINK_INVALID' } }, { status: 400 }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Вход не подтверждён',
  );
});

test('новая ссылка в той же вкладке подхватывается без автоматического входа', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json(anonymous));
  vi.stubGlobal('fetch', fetcher);
  render(<DevLoginPanel />);
  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent(
      'Вход выполняется только',
    ),
  );
  history.replaceState(null, '', `/dev/login/#${'b'.repeat(43)}`);
  fireEvent(window, new HashChangeEvent('hashchange'));
  expect(
    screen.getByRole('button', { name: 'Войти в тестовый аккаунт' }),
  ).toBeEnabled();
  expect(location.hash).toBe('');
  expect(fetcher).toHaveBeenCalledTimes(1);
});
