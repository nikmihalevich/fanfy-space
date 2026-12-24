import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import type { OrderReceipt } from '@fanfy/api-contracts/admin';
import { LocaleProvider } from '@/shared/lib/i18n';
import { PurchasesPage } from './purchases-page';

const state = vi.hoisted(() => ({
  items: [] as (OrderReceipt & { canResume: boolean })[],
  changePage: vi.fn(),
}));
vi.mock('../model/use-history', () => ({
  useHistory: () => ({
    resource: {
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

test('история учитывает бонус только при оплате и сохраняет порядок курсоров', () => {
  state.items = (['paid', 'cancelled', 'declined', 'pending'] as const).map(
    (status) => ({
      id: crypto.randomUUID(),
      createdAt: '2026-12-01T10:00:00Z',
      settledAt: status === 'pending' ? null : '2026-12-01T10:01:00Z',
      status,
      title: 'Пакет',
      chapters: 10,
      bonus: 3,
      currency: 'USD',
      price: '1000',
      discount: '105',
      total: '895',
      precision: 2,
      canResume: false,
    }),
  );
  render(
    <LocaleProvider initialLocale="ru">
      <PurchasesPage />
    </LocaleProvider>,
  );
  expect(screen.getByText('Начислено глав: 13')).toBeVisible();
  expect(screen.getAllByText('Главы не начислены')).toHaveLength(2);
  expect(screen.getByText('После оплаты: 13')).toBeVisible();
  expect(screen.queryByText(/Подтвердить оплату/)).toBeNull();
  fireEvent.click(screen.getByText('Более ранние'));
  fireEvent.click(screen.getByText('Более новые'));
  expect(state.changePage.mock.calls).toEqual([
    ['buyer', ['first', 'second']],
    ['buyer', []],
  ]);
});
