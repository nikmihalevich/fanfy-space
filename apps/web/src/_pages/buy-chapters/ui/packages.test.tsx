import { render, screen } from '@testing-library/react';
import { test, expect, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import type { StoreResult } from '@fanfy/api-contracts/admin';
import { LocaleProvider } from '@/shared/lib/i18n';
import { Packages } from './packages';

test('пять пакетов, длинный перевод, одна акция на несколько карточек и причины отказа от кода', async () => {
  const select = vi.fn();
  const title = 'A'.repeat(80);
  const store: StoreResult = {
    currency: 'USD',
    currencies: ['USD'],
    precision: 2,
    account: null,
    free: null,
    revision: 1,
    packages: Array.from({ length: 5 }, (_, i) => ({
      id: String(i),
      chapters: i + 1,
      bonus: 0,
      price: '500',
      discount: '100',
      total: '400',
      codeStatus: 'betterDiscount',
      recommended: i === 1,
      titles: i === 0 ? { ru: 'Название', en: title } : {},
      image: null,
      offers: [
        {
          id: 'one',
          titles: { ru: 'Акция', en: 'Season' },
          banner: { en: 'Winter sale' },
          tone: 'accent',
          countdown: true,
          ends: '2099-01-01T10:00:00Z',
          kind: 'discount',
          audience: 'first',
          value: 20,
        },
      ],
    })),
  };
  const view = render(
    <LocaleProvider initialLocale="en">
      <Packages store={store} busy={false} select={select} code="WINTER" />
    </LocaleProvider>,
  );
  expect(screen.getAllByRole('article')).toHaveLength(5);
  expect(screen.getByText(title)).toBeVisible();
  expect(screen.getByText('Fanfy’s pick')).toBeVisible();
  expect(screen.getByText('Winter sale')).toBeVisible();
  expect(screen.getByText(/First purchase only/)).toBeVisible();
  expect(screen.getByText(/Ends .*2099/)).toHaveTextContent(/GMT|UTC/);
  expect(screen.queryByText('Your selection')).toBeNull();
  expect(screen.getAllByText('$4.00')).toHaveLength(5);
  expect(screen.getAllByText('$5.00')[0].tagName).toBe('DEL');
  expect(screen.queryByText(/Your code is saved/)).toBeNull();
  expect(
    screen.getByRole('button', { name: /Sign in to continue · 1 chapter/ }),
  ).not.toHaveAttribute('aria-current');
  await userEvent
    .setup()
    .click(
      screen.getByRole('button', { name: /Sign in to continue · 2 chapters/ }),
    );
  expect(select).toHaveBeenCalledWith('1');
  for (const p of store.packages)
    p.offers[0].banner.en = '15% off your first purchase';
  const refresh = () =>
    view.rerender(
      <LocaleProvider initialLocale="en">
        <Packages store={store} busy={false} select={select} code="WINTER" />
      </LocaleProvider>,
    );
  refresh();
  expect(screen.queryByText(/15% off/)).toBeNull();
  expect(screen.getByText('−20%')).toBeVisible();
  for (const p of store.packages)
    p.offers[0].banner.en = '20% off your first purchase';
  refresh();
  expect(screen.getByText('20% off your first purchase')).toBeVisible();
  expect(screen.queryByText(/First purchase only/)).toBeNull();
});
