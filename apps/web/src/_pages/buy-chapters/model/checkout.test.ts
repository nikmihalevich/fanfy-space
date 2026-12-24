import { expect, test } from 'vitest';
import type { StoreResult } from '@fanfy/api-contracts/admin';
import { readRequest, saveRequest, snapshot } from './checkout';

test('запрос заказа сохраняет применённый код и исходную сумму только для текущего аккаунта', () => {
  const id = crypto.randomUUID();
  const account = crypto.randomUUID();
  const key = crypto.randomUUID();
  const store: StoreResult = {
    account: null,
    currencies: ['USD'],
    currency: 'USD',
    precision: 2,
    revision: 3,
    free: null,
    packages: [
      {
        id,
        titles: {},
        image: null,
        recommended: false,
        price: '900719925474099301',
        discount: '0',
        total: '900719925474099301',
        chapters: 5,
        bonus: 2,
        offers: [],
        codeStatus: 'applied',
      },
    ],
  };
  expect(snapshot(store, id, 'more', 'ru', key)).toBeUndefined();
  store.account = { id: account, balance: 0, privateStories: false };
  const input = snapshot(store, id, 'more', 'pt-BR', key);
  expect(input).toMatchObject({
    code: 'MORE',
    language: 'pt',
    requestKey: key,
    price: '900719925474099301',
  });
  expect(saveRequest(account, input)).toBe(true);
  expect(readRequest(account)).toEqual(input);
  expect(readRequest(crypto.randomUUID())).toBeUndefined();
  store.packages[0].codeStatus = 'betterBonus';
  expect(snapshot(store, id, 'more', 'ru', key)?.code).toBeUndefined();
  saveRequest(account);
  expect(readRequest(account)).toBeUndefined();
});
