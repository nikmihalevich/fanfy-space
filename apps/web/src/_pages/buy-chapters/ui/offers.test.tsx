import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import type { StoreResult } from '@fanfy/api-contracts/admin';
import { LocaleProvider } from '@/shared/lib/i18n';
import { Selection } from './selection';
import { CodeResult, firstDiscount } from './code-result';

const item: StoreResult['packages'][number] = {
  id: 'one',
  titles: { ru: 'Роман' },
  recommended: false,
  image: null,
  price: '59900',
  discount: '0',
  total: '59900',
  chapters: 40,
  bonus: 3,
  codeStatus: 'applied',
  offers: [
    {
      id: 'bonus',
      kind: 'bonus',
      value: 3,
      viaCode: true,
      titles: { ru: 'Бонус' },
      tone: 'neutral',
      banner: {},
      countdown: false,
      ends: null,
    },
  ],
};
const store: StoreResult = {
  revision: 1,
  account: { id: 'buyer', balance: 0, privateStories: false },
  currency: 'RUB',
  currencies: ['RUB'],
  precision: 2,
  free: null,
  packages: [item],
};
const before = {
  account: null,
  selected: item.id,
  input: '',
  code: '',
  currency: 'RUB',
  total: '50000',
  bonus: 5,
};

test('пояснение первой скидки учитывает источник, замену и разные условия пакетов', () => {
  const first = {
    ...item.offers[0],
    id: 'welcome',
    kind: 'discount' as const,
    audience: 'first' as const,
    value: 15,
    viaCode: undefined,
  };
  const original = { ...store, packages: [{ ...item, offers: [first] }] };
  const promo = {
    ...first,
    audience: 'all' as const,
    id: 'code',
    viaCode: true as const,
    value: 25,
  };
  const discounted = { ...item, offers: [promo] };
  expect(firstDiscount([discounted], original)).toEqual({
    key: 'replacedFirst',
    n: 15,
  });
  expect(
    firstDiscount([{ ...item, offers: [...item.offers, first] }], original),
  ).toEqual({ key: 'keptFirst', n: 15 });
  expect(firstDiscount([discounted], store)).toBeUndefined();
  expect(
    firstDiscount([discounted, { ...discounted, id: 'two' }], original),
  ).toBeUndefined();
  expect(
    firstDiscount([{ ...item, offers: [first] }], original),
  ).toBeUndefined();
});

test('в оформлении видны только изменения цены и бонуса без плашки выбора', () => {
  render(
    <LocaleProvider initialLocale="ru">
      <Selection before={before} store={store} />
    </LocaleProvider>,
  );
  expect(screen.getByText(/Цена выросла.*500,00.*599,00/)).toBeVisible();
  expect(screen.getByText(/Бонусные главы: 5 → 3/)).toBeVisible();
  expect(screen.queryByRole('link')).toBeNull();
});
test('при исчезновении пакета нет перехода к другой покупке', () => {
  render(
    <LocaleProvider initialLocale="ru">
      <Selection before={before} store={{ ...store, packages: [] }} />
    </LocaleProvider>,
  );
  expect(screen.getByText(/пакет больше недоступен/)).toBeVisible();
  expect(screen.queryByRole('link')).toBeNull();
});
test('суммы разных валют не сравниваются', () => {
  render(
    <LocaleProvider initialLocale="ru">
      <Selection before={{ ...before, currency: 'USD' }} store={store} />
    </LocaleProvider>,
  );
  expect(screen.getByText(/Валюта/)).toBeVisible();
  expect(screen.queryByText(/Цена выросла/)).toBeNull();
});
test('при частичном применении видны подходящие пакеты и причины без повтора расчёта', () => {
  const packages = [
    item,
    ...['Пролог', 'Сага'].map((name) => ({
      ...item,
      id: name,
      titles: { ru: name },
      offers: [],
      codeStatus: 'incompatible' as const,
    })),
  ];
  render(
    <LocaleProvider initialLocale="ru">
      <CodeResult store={{ ...store, packages }} />
    </LocaleProvider>,
  );
  expect(screen.getByText('Промокод учтён: Роман')).toBeVisible();
  expect(screen.queryByText(/\+3 главы/)).toBeNull();
  expect(screen.getByText(/не сочетается.*Пролог, Сага/)).toBeVisible();
});
