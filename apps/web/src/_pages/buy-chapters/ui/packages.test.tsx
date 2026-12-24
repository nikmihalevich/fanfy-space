import { render, screen } from '@testing-library/react';
import { test, expect } from 'vitest';
import type { StoreResult } from '@fanfy/api-contracts/admin';
import { LocaleProvider } from '@/shared/lib/i18n';
import { Packages } from './packages';

test('пять пакетов, длинный перевод, одна акция на несколько карточек и причины отказа от кода', () => {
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
          value: 20,
        },
      ],
    })),
  };
  render(
    <LocaleProvider initialLocale="en">
      <Packages
        store={store}
        busy={false}
        selected="0"
        select={() => {}}
        showCode
      />
    </LocaleProvider>,
  );
  expect(screen.getAllByRole('article')).toHaveLength(5);
  expect(screen.getByText(title)).toBeVisible();
  expect(screen.getByText('Recommended')).toBeVisible();
  expect(screen.getByText('Winter sale')).toBeVisible();
  expect(screen.getByText(/Ends in/)).toBeVisible();
  expect(screen.getAllByText('$4.00')).toHaveLength(5);
  expect(screen.getAllByText('$5.00')[0].tagName).toBe('DEL');
  expect(screen.getAllByText(/Your code is saved/)).toHaveLength(5);
  expect(
    screen.getByRole('button', { name: 'Selected · 1 chapter' }),
  ).toHaveAttribute('aria-pressed', 'true');
});
