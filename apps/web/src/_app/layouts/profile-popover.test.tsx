import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { LoginAvailabilityProvider } from '@/shared/lib/session-events';
import { ProfilePopover } from './profile-popover';

const session = {
  account: { id: '00000000-0000-4000-8000-000000000001' },
  csrfToken: 'a'.repeat(43),
  expiresAt: '2026-12-22T00:00:00.000Z',
};
const workspace = {
  accountId: session.account.id,
  balance: { availableChapters: 7, reservedChapters: 1 },
  canCreatePrivateStories: false,
  draft: null,
  operation: null,
};
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
async function open() {
  await userEvent.click(
    screen.getByRole('button', { name: 'Открыть профиль' }),
  );
  return within(await screen.findByRole('dialog', { name: 'Профиль' }));
}
test('гостевая панель не выдумывает сессию и не предлагает неработающие покупки', async () => {
  const fetcher = vi.fn(async () =>
    Response.json({ account: null, csrfToken: null, expiresAt: null }),
  );
  vi.stubGlobal('fetch', fetcher);
  render(<ProfilePopover />);
  expect(fetcher).not.toHaveBeenCalled();
  const panel = await open();
  await panel.findByText('Гость');
  expect(panel.getByText('10 глав бесплатно')).toBeVisible();
  expect(panel.getByRole('button', { name: 'Войти' })).toBeDisabled();
  expect(panel.queryByRole('link', { name: 'Админ-панель' })).toBeNull();
  expect(panel.queryByRole('combobox')).toBeNull();
  expect(panel.queryByText('Пополнить')).toBeNull();
});
test('при доступном локальном входе панель ведёт на подтверждение, без автоматического входа', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({ account: null, csrfToken: null, expiresAt: null }),
    ),
  );
  render(
    <LoginAvailabilityProvider enabled>
      <ProfilePopover />
    </LoginAvailabilityProvider>,
  );
  const panel = await open();
  expect(await panel.findByRole('link', { name: 'Войти' })).toHaveAttribute(
    'href',
    '/dev/login',
  );
});
test('Google заменяет тестовый вход и позволяет повторить неудачный старт', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ account: null, csrfToken: null, expiresAt: null }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  vi.stubGlobal('fetch', fetcher);
  render(
    <LoginAvailabilityProvider enabled google>
      <ProfilePopover />
    </LoginAvailabilityProvider>,
  );
  const panel = await open();
  const button = await panel.findByRole('button', {
    name: 'Войти через Google',
  });
  expect(panel.queryByRole('link', { name: 'Войти' })).toBeNull();
  await userEvent.click(button);
  expect(await panel.findByRole('alert')).toHaveTextContent('Попробуй ещё раз');
  expect(button).toBeEnabled();
  expect(fetcher).toHaveBeenLastCalledWith(
    '/api/auth/google/start/',
    expect.objectContaining({ method: 'POST' }),
  );
});
test('ссылка на админ-панель доступна только с разрешением из сессии', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      Response.json(
        url.includes('/session/')
          ? {
              ...session,
              account: { ...session.account, canAccessAdmin: true },
            }
          : workspace,
      ),
    ),
  );
  render(<ProfilePopover />);
  const panel = await open();
  const link = await panel.findByRole('link', { name: 'Админ-панель' });
  expect(link).toHaveAttribute('href', expect.stringMatching(/^\/admin\/?$/));
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
});
test('настоящий баланс и выход текущей сессии с CSRF, без демонстрационного пользователя', async () => {
  let signedIn = true;
  const fetcher = vi.fn(async (url: string, options?: RequestInit) => {
    if (url.includes('/sales-access/'))
      return Response.json({ visible: true, canOrder: true });
    if (url.includes('/logout/')) {
      signedIn = false;
      expect(new Headers(options?.headers).get('x-csrf-token')).toBe(
        session.csrfToken,
      );
      return new Response(null, { status: 204 });
    }
    return Response.json(
      url.includes('/session/')
        ? signedIn
          ? {
              ...session,
              account: { ...session.account, email: 'user@example.org' },
            }
          : { account: null, csrfToken: null, expiresAt: null }
        : workspace,
    );
  });
  vi.stubGlobal('fetch', fetcher);
  render(<ProfilePopover />);
  const panel = await open();
  expect(await panel.findByText('7', { exact: true })).toBeVisible();
  const more = await panel.findByRole('link', { name: 'Получить ещё' });
  expect(more).toHaveAttribute('href', '/buy-chapters');
  expect(more).not.toHaveAttribute('target');
  expect(panel.getByRole('link', { name: 'Мои покупки' })).not.toHaveAttribute(
    'target',
  );
  expect(panel.queryByRole('link', { name: 'Админ-панель' })).toBeNull();
  expect(panel.getByText('user@example.org')).toBeVisible();
  expect(panel.queryByText('1', { exact: true })).toBeNull();
  expect(panel.queryByText('Тестовый автор')).toBeNull();
  await userEvent.click(panel.getByRole('button', { name: 'Выйти' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const guest = await open();
  await guest.findByText('Гость');
  expect(guest.queryByRole('link', { name: 'Купить главы' })).toBeNull();
  expect(guest.queryByRole('link', { name: 'Получить ещё' })).toBeNull();
  expect(guest.queryByText('7', { exact: true })).toBeNull();
});
test.each(['', '1'])(
  'production не содержит тестовый профиль, даже при stage=%s',
  async (stage) => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('FNF_STAGE_DEMOS', stage);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ account: null, csrfToken: null, expiresAt: null }),
      ),
    );
    render(<ProfilePopover />);
    const panel = await open();
    await panel.findByText('Гость');
    expect(panel.queryByRole('combobox')).toBeNull();
    expect(panel.queryByText('Тестовые данные')).toBeNull();
    expect(panel.queryByText('12', { exact: true })).toBeNull();
  },
);
