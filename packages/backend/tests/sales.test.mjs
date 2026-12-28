import assert from 'node:assert/strict';
import test from 'node:test';
import { adminOpenApiPaths, consoleChange } from '@fanfy/api-contracts/admin';
import { salesPermissions } from '../dist/sales/access.js';
import { simulationEnabled } from '@fanfy/backend/sales';
test('обработчик тестовой оплаты разрешён только в локальной QA', () => {
  const env = {
    FNF_SERVER_MODE: 'local',
    FNF_SERVER_QA: '1',
    NODE_ENV: 'test',
    FNF_DATABASE_URL: 'postgresql://127.0.0.1:5432/fanfy_next_qa',
  };
  assert.equal(simulationEnabled(env), true);
  for (const patch of [
    { NODE_ENV: 'production' },
    { FNF_SERVER_MODE: 'stage' },
    { FNF_SERVER_QA: '' },
    { FNF_DATABASE_URL: 'postgresql://127.0.0.1:5432/fanfy_next_dev' },
    { FNF_DATABASE_URL: 'postgresql://db:5432/fanfy_next_qa' },
  ])
    assert.equal(simulationEnabled({ ...env, ...patch }), false);
});
import { calculate, eligible } from '../dist/sales/pricing.js';

test('границы расписания и аудитории определяются по успешной оплате', () => {
  const now = Date.parse('2026-12-24T00:00:00Z');
  const o = {
    state: 'live',
    starts: new Date(now).toISOString(),
    ends: new Date(now + 1000).toISOString(),
    audience: 'all',
  };
  for (const [offset, expected] of [
    [-1, false],
    [0, true],
    [999, true],
    [1000, false],
  ])
    assert.equal(eligible(o, now + offset, null), expected);
  for (const state of ['draft', 'paused', 'ended'])
    assert.equal(eligible({ ...o, state }, now, null), false);
  for (const [audience, last, expected] of [
    ['first', null, true],
    ['first', now, false],
    ['repeat', now, true],
    ['repeat', null, false],
    ['inactive', null, false],
    ['inactive', now - 86400000, true],
    ['inactive', now - 86399999, false],
  ])
    assert.equal(eligible({ ...o, audience, days: 1 }, now, last), expected);
});
test('скидки, округление, конкуренция бонусов и видимость специальных пакетов', () => {
  const offer = (kind, value, code = null, combine = true) => ({
    id: crypto.randomUUID(),
    rules: { kind, value, code, combine, packages: [], currencies: [] },
  });
  const sale = offer('discount', 20),
    extra = offer('bonus', 4, 'EXTRA'),
    percent = offer('percent', 25);
  const item = { id: 'a', chapters: 15, status: 'visible' };
  for (const [offers, total, bonus, status] of [
    [[sale, offer('discount', 10, 'TEN')], '400', 0, 'betterDiscount'],
    [[offer('discount', 20, 'EQUAL'), sale], '400', 0, 'betterDiscount'],
    [[sale, offer('discount', 30, 'BIG')], '350', 0, 'applied'],
    [[sale, extra, percent], '400', 4, 'applied'],
    [[sale, offer('bonus', 4, 'NO', false)], '400', 0, 'incompatible'],
    [[percent, offer('bonus', 2, 'TWO')], '500', 3, 'betterBonus'],
  ]) {
    const r = calculate(item, 'RUB', 500n, offers);
    assert.deepEqual([r.total, r.bonus, r.codeStatus], [total, bonus, status]);
    assert.equal(
      r.winners.some((w) => !!w.rules.code),
      status === 'applied',
    );
  }
  for (const [amount, total] of [
    [1n, '1'],
    [3n, '1'],
    [999999999999999999n, '499999999999999999'],
  ])
    assert.equal(
      calculate(item, 'RUB', amount, [offer('discount', 50)]).total,
      total,
    );
  for (const status of ['hidden', 'archived', 'special'])
    assert.equal(calculate({ ...item, status }, 'RUB', 500n, [sale]), null);
  const special = offer('special', 1);
  special.rules.currencies = ['USD'];
  special.rules.packages = ['a'];
  assert.equal(
    calculate({ ...item, status: 'special' }, 'RUB', 500n, [special]),
    null,
  );
  assert.equal(
    calculate({ ...item, status: 'special' }, 'USD', 500n, [special])
      .winners[0],
    special,
  );
});

test('доступ к продажам закрыт по умолчанию и не зависит от допуска к ИИ', () => {
  const closed = { visible: false, canOrder: false };
  const open = { visible: true, canOrder: true };
  for (const role of ['owner', 'admin', 'user']) {
    for (const salesTester of [false, true]) {
      const account = { role, salesTester, aiTester: !salesTester };
      assert.deepEqual(salesPermissions('off', account), closed);
      assert.deepEqual(salesPermissions('unknown', account), closed);
      assert.deepEqual(
        salesPermissions('testing', account),
        role === 'owner' || salesTester ? open : closed,
      );
      assert.deepEqual(salesPermissions('all', account), open);
    }
  }
  assert.deepEqual(salesPermissions('all', null), {
    visible: true,
    canOrder: false,
  });
  assert.deepEqual(salesPermissions('testing', null), closed);
});

test('контракт продаж отделяет настройку режима от выдачи доступа и чтения заказов', () => {
  const mode = {
    action: 'salesMode',
    mode: 'testing',
    requestKey: crypto.randomUUID(),
    reason: 'Тестирование',
    revision: 1,
  };
  assert.ok(consoleChange.safeParse(mode).success);
  for (const extra of [
    { mode: 'owners' },
    { id: crypto.randomUUID() },
    { simulate: true },
    { reason: 'я'.repeat(121) },
  ])
    assert.equal(consoleChange.safeParse({ ...mode, ...extra }).success, false);
  const paths = adminOpenApiPaths();
  assert.equal(paths['/api/sales/test-payment'], undefined);
  assert.ok(adminOpenApiPaths(true)['/api/sales/test-payment'].post);
  for (const path of ['/api/me/orders/{id}', '/api/admin/orders/{id}']) {
    assert.deepEqual(Object.keys(paths[path]), ['get']);
    assert.deepEqual(paths[path].get.security, [{ sessionCookie: [] }]);
  }
});
