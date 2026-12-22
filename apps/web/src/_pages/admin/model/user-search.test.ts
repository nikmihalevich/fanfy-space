import { expect, test } from 'vitest';
import { userSearch } from './user-search';

test('поиск по части адреса и пограничному префиксу учитывает права и режим показа', () => {
  const id = crypto.randomUUID();
  for (const owner of [false, true]) {
    expect(userSearch(id, owner, true)).toEqual({ q: id });
    expect(userSearch('deadbeef', owner, true)).toEqual({ q: 'deadbeef' });
    expect(userSearch('ma', owner, false)).toBeUndefined();
    expect(userSearch('maria@example.invalid', owner, true)).toBeUndefined();
    expect(userSearch(' maria@example.invalid ', owner, false)).toEqual({
      email: 'maria@example.invalid',
    });
  }
  for (const fragment of [
    '@example.invalid',
    'example.invalid',
    'maria',
    'ma_%',
  ]) {
    expect(userSearch(fragment, true, false)).toEqual({ fragment });
    expect(userSearch(fragment, false, false)).toBeUndefined();
  }
  expect(userSearch('deadbeef', true, false)).toEqual({ fragment: 'deadbeef' });
  expect(userSearch('deadbeef', false, false)).toEqual({ q: 'deadbeef' });
});
