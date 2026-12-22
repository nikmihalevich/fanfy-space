import test from 'node:test';
import assert from 'node:assert/strict';
import { studioCommand } from '../dist/studio.js';
const id = crypto.randomUUID();
const valid = (command) =>
  studioCommand.safeParse({
    action: 'studio',
    requestKey: id,
    revision: 0,
    command,
  }).success;
test('AI: предел наценки, выбор стратегии и режима', () => {
  const check = (patch) =>
    valid({
      type: 'limits',
      provider: 'polza',
      limits: {
        parallel: 1,
        background: 1,
        monthly: '10',
        single: '2',
        sandbox: '2',
        ...patch,
      },
    });
  assert.ok(check({}));
  assert.ok(check({ monthly: '1000000.000000000000' }));
  assert.ok(!check({ monthly: '1000000.000000000001' }));
  assert.ok(!check({ monthly: '0.000' }));
  assert.ok(
    check({ reserveMode: 'standard', strategy: 'economy', markup: 20 }),
  );
  assert.ok(check({ reserveMode: 'strict', strategy: 'speed', markup: 0 }));
  for (const bad of [
    { markup: -1 },
    { markup: 101 },
    { markup: 0.1 },
    { strategy: 'custom' },
    { reserveMode: 'none' },
  ])
    assert.ok(!check(bad));
});
test('AI: сверка допускает ноль, но не округление или отрицательную сумму', () => {
  const check = (actual) => valid({ type: 'settle', id, actual });
  assert.ok(check('0'));
  assert.ok(check('999999.999999999999'));
  assert.ok(check('1000000.000000000000'));
  assert.ok(!check('1000000.000000000001'));
  assert.ok(check('0.000000000001'));
  for (const bad of ['-1', '1e3', '1.0000000000001', 1, '1000001'])
    assert.ok(!check(bad));
});
