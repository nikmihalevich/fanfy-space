import { expect, test } from 'vitest';
import { href, route } from './navigation';

test('карточка сохраняет владельца при переходе из генерации в историю', () => {
  const id = crypto.randomUUID(),
    operation = crypto.randomUUID();
  const url = new URL(
    href('users', id, { tab: 'ledger', q: operation, page: '2' }),
    'https://example.invalid',
  );
  expect(route(url.pathname, url.search).query).toMatchObject({
    section: 'ledger',
    account: id,
    q: operation,
    page: 2,
  });
  expect(route('/admin/users/invalid/', '').query).toBeNull();
});
