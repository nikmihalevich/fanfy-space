import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import type { OrderReceipt } from '@fanfy/api-contracts/admin';
import { LocaleProvider } from '@/shared/lib/i18n';
import { LoginAvailabilityProvider } from '@/shared/lib/session-events';
import { PurchasesPage } from './purchases-page';

const state = vi.hoisted(() => ({
  anonymous: false,
  items: [] as OrderReceipt[],
  changePage: vi.fn(),
}));
vi.mock('../model/use-history', () => ({
  useHistory: () => ({
    resource: state.anonymous
      ? { status: 'anonymous' }
      : {
          status: 'ready',
          session: { csrfToken: 'test' },
          data: {
            accountId: 'buyer',
            balance: 13,
            privateStories: true,
            items: state.items,
            cursors: ['first'],
            nextCursor: 'second',
          },
        },
    changePage: state.changePage,
  }),
}));

test('гостю доступен вход в новой вкладке без ухода из истории', () => {
  state.anonymous = true;
  try {
    render(
      <LocaleProvider initialLocale="ru">
        <LoginAvailabilityProvider enabled>
          <PurchasesPage />
        </LoginAvailabilityProvider>
      </LocaleProvider>,
    );
    const login = screen.getByRole('link', { name: /Войти/ });
    expect(login).toHaveAttribute('href', '/dev/login');
    expect(login).toHaveAttribute('target', '_blank');
    expect(screen.queryByText(/Доступно глав/)).toBeNull();
  } finally {
    state.anonymous = false;
  }
});

test('история учитывает бонус только при оплате и сохраняет порядок курсоров', () => {
  state.items = (['paid'] as const).map((status) => ({
    id: crypto.randomUUID(),
    createdAt: '2026-12-01T10:00:00Z',
    settledAt: '2026-12-01T10:01:00Z',
    status,
    title: 'Пакет',
    chapters: 10,
    bonus: 3,
    currency: 'USD',
    price: '1000',
    discount: '105',
    total: '895',
    precision: 2,
  }));
  render(
    <LocaleProvider initialLocale="ru">
      <PurchasesPage />
    </LocaleProvider>,
  );
  expect(screen.getByText('Начислено глав: 13')).toBeVisible();
  expect(screen.queryByText('Продолжить заказ')).toBeNull();
  expect(screen.queryByText(/Подтвердить оплату/)).toBeNull();
  fireEvent.click(screen.getByText('Более ранние'));
  fireEvent.click(screen.getByText('Более новые'));
  expect(state.changePage.mock.calls).toEqual([
    ['buyer', ['first', 'second']],
    ['buyer', []],
  ]);
});
