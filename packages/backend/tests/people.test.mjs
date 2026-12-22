import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { maskAddress, visiblePeople } from '../dist/admin/people.js';

test('маска не показывает всю локальную часть, в том числе из одного символа', () => {
  for (const [name, prefix] of [
    ['я', ''],
    ['ma', 'm'],
    ['maria', 'ma'],
    ['marina.writer', 'ma'],
  ])
    assert.equal(
      maskAddress(`${name}@example.invalid`),
      `${prefix}••••@example.invalid`,
    );
});

test('подписи видимой страницы: один запрос, уникальные аккаунты, без целей других типов', async () => {
  const actor = randomUUID(),
    target = randomUUID(),
    book = randomUUID();
  const calls = [];
  const tx = {
    async $queryRaw(_sql, ...parameters) {
      calls.push(parameters.at(-1).values);
      return [];
    },
  };
  const rows = Array.from({ length: 50 }, (_, index) => ({
    id: randomUUID(),
    accountId: index === 0 ? null : actor,
    accountTarget: index === 0,
    targetId: index === 0 ? target : book,
  }));
  await visiblePeople(tx, false, 'audit', { rows, selected: rows[1] });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].filter(Boolean).sort(), [actor, target].sort());
});
