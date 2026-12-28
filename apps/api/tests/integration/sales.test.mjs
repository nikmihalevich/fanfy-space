import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { SessionService } from '@fanfy/backend/accounts';
import {
  InfrastructureService,
  readLocalConfiguration,
} from '@fanfy/backend/infrastructure';
import { createApi } from '../../dist/bootstrap.js';
import { reserveOffers } from '../../../../packages/backend/dist/sales/activation.js';

test('продажи: режимы, отдельная группа, аудит, права на заказы и приватность', async (t) => {
  assert.equal(process.env.FNF_SERVER_QA, '1');
  assert.equal(
    new URL(readLocalConfiguration().databaseUrl).pathname,
    '/fanfy_next_qa',
  );
  const webOrigin = 'http://127.0.0.1:3000';
  process.env.FNF_AUTH_WEB_ORIGIN = webOrigin;
  // Тот же одноразовый стенд без разрешения на имитацию.
  delete process.env.FNF_SERVER_QA;
  try {
    const disabled = await createApi();
    try {
      await disabled.listen(0, '127.0.0.1');
      const base = await disabled.getUrl();
      assert.equal(
        (await fetch(`${base}/api/sales/test-payment`, { method: 'POST' }))
          .status,
        404,
      );
      const spec = await (await fetch(`${base}/openapi.json`)).json();
      assert.equal(spec.paths['/api/sales/test-payment'], undefined);
    } finally {
      await disabled.close();
    }
  } finally {
    process.env.FNF_SERVER_QA = '1';
  }
  const app = await createApi();
  t.after(() => app.close());
  await app.listen(0, '127.0.0.1');
  const origin = await app.getUrl();
  const db = app.get(InfrastructureService).database;
  const sessions = app.get(SessionService);
  async function login(role, aiTester = false) {
    const { id } = await db.account.create({
      data: { access: { create: { role, aiTester } } },
    });
    return signIn(id);
  }
  async function signIn(id) {
    const { secret } = await db.$transaction((tx) => sessions.issue(tx, id));
    const { csrfToken } = await sessions.current(secret);
    return {
      id,
      headers: {
        Cookie: `fnf_session=${secret}`,
        'X-CSRF-Token': csrfToken,
        Origin: webOrigin,
      },
    };
  }
  const owner = await login('owner'),
    admin = await login('admin'),
    user = await login('user', true);
  async function request(actor, path, status = 200, body) {
    const response = await fetch(`${origin}/api/${path}`, {
      headers: { ...actor?.headers, 'Content-Type': 'application/json' },
      ...(body && { method: 'POST', body: JSON.stringify(body) }),
    });
    assert.equal(response.status, status, `${path}: ${response.status}`);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return response.json();
  }
  const access = (actor) => request(actor, 'sales/access');
  const home = (actor) =>
    request(actor, 'admin/query', 200, { section: 'home' });
  const card = async () =>
    (
      await request(owner, 'admin/query', 200, {
        section: 'users',
        account: user.id,
      })
    ).subject;
  const change = (actor, body, status = 200) =>
    request(actor, 'admin/change', status, {
      requestKey: randomUUID(),
      reason: 'Проверка продаж',
      ...body,
    });
  const initial = (await home(owner)).sales;
  assert.equal(initial.mode, 'off');
  assert.ok(initial.revision >= 1);
  assert.equal((await home(admin)).sales, undefined);
  const closed = { visible: false, canOrder: false },
    open = { visible: true, canOrder: true };
  assert.deepEqual(await access(owner), closed);
  const mode = {
    action: 'salesMode',
    mode: 'testing',
    revision: initial.revision,
    requestKey: randomUUID(),
  };
  await change(admin, mode, 403);
  await change(owner, mode);
  await change(owner, mode);
  await change(owner, { ...mode, mode: 'all' }, 409);
  await change(owner, { ...mode, mode: 'all', requestKey: randomUUID() }, 409);
  assert.equal(
    await db.adminAction.count({ where: { requestKey: mode.requestKey } }),
    1,
  );
  assert.deepEqual(await access(owner), open);
  await request(null, 'sales/store', 403);
  await request(admin, 'sales/store', 403);
  assert.equal((await request(owner, 'sales/store')).account.id, owner.id);
  for (const actor of [null, admin, user])
    assert.deepEqual(await access(actor), closed);
  const grant = {
    action: 'grantSales',
    id: user.id,
    revision: (await card()).revision,
  };
  await change(admin, grant, 403);
  await change(owner, grant);
  assert.deepEqual(await access(user), open);
  assert.equal((await card()).aiTester, true);
  await change(owner, {
    ...grant,
    action: 'revokeSales',
    revision: (await card()).revision,
  });
  assert.deepEqual(await access(user), closed);
  assert.equal((await card()).aiTester, true);
  await change(owner, {
    action: 'salesMode',
    mode: 'all',
    revision: initial.revision + 1,
  });
  assert.deepEqual(await access(null), { visible: true, canOrder: false });
  assert.deepEqual(await access(user), open);
  await change(owner, {
    action: 'salesMode',
    mode: 'off',
    revision: initial.revision + 2,
  });

  const catalog = () =>
    request(owner, 'admin/query', 200, { section: 'sales' });
  await request(admin, 'admin/query', 403, { section: 'sales' });
  const start = await catalog();
  const currencies = [
    ...start.catalog.currencies,
    {
      code: 'JPY',
      precision: 0,
      enabled: true,
      preferred: false,
      regions: ['JP'],
    },
  ];
  const configure = {
    action: 'saveCurrencies',
    currencies,
    revision: start.sales.revision,
  };
  await change(admin, configure, 403);
  await change(owner, { ...configure, currencies: currencies.slice(1) }, 422);
  await change(owner, configure);
  await change(owner, configure, 409);
  const item = {
    chapters: 60,
    titles: { ru: 'Тест', en: 'Test' },
    image: null,
    recommended: true,
    status: 'visible',
    prices: { RUB: '900719925474099301', JPY: '300' },
  };
  const create = {
    action: 'savePackage',
    item,
    packageId: null,
    position: 0,
    revision: configure.revision + 1,
    requestKey: randomUUID(),
  };
  await change(admin, create, 403);
  for (const invalid of [
    { image: 'YWJj' },
    { prices: {} },
    { prices: { CAD: '100' } },
    { prices: { RUB: '0' } },
    { status: 'hidden' },
  ])
    await change(owner, { ...create, item: { ...item, ...invalid } }, 422);
  await change(owner, create);
  await change(owner, create);
  const updated = await catalog();
  assert.equal(
    updated.catalog.packages.length,
    start.catalog.packages.length + 1,
  );
  const { id: packageId, ...actual } = updated.catalog.packages[0];
  assert.deepEqual(actual, item);
  const rules = {
    state: 'live',
    code: 'GIFT-7',
    kind: 'free',
    value: 7,
    titles: { ru: 'Подарочный код' },
    banner: {},
    tone: 'accent',
    countdown: false,
    starts: null,
    ends: null,
    packages: [],
    currencies: [],
    combine: true,
    days: 90,
    audience: 'first',
    maximum: 1,
    perAccount: 1,
  };
  const save = async (rules, actor = owner, status = 200) =>
    change(
      actor,
      {
        action: 'saveOffer',
        offerId: null,
        rules,
        revision: (await catalog()).sales.revision,
      },
      status,
    );
  await save(rules, admin, 403);
  await save({ ...rules, packages: [packageId] }, owner, 422);
  await save(rules);
  await save(rules, owner, 422);
  const quote = (actor, code, status = 200) =>
    request(actor, 'sales/quote', status, { currency: 'JPY', code });
  await quote(user, 'GIFT-7', 403);
  for (const lang of ['ru', 'en', 'es', 'pt']) {
    await save(
      {
        ...rules,
        kind: 'discount',
        code: null,
        value: 35,
        banner: { [lang]: '−15 %' },
      },
      owner,
      422,
    );
  }
  await save({
    ...rules,
    kind: 'discount',
    code: null,
    value: 20,
    packages: [packageId],
  });
  await save({ ...rules, kind: 'bonus', code: 'MORE', value: 3 });
  await save({ ...rules, kind: 'bonus', code: 'EXTRA', value: 5 });
  await change(owner, {
    action: 'salesMode',
    mode: 'all',
    revision: (await catalog()).sales.revision,
  });
  const a = await login('user'),
    b = await login('user');
  const guest = await request(null, 'sales/store?preference=JP');
  assert.equal(guest.account, null);
  assert.equal(guest.currency, 'JPY');
  assert.deepEqual(
    guest.packages.map((p) => [p.id, p.total, p.offers.length]),
    [[packageId, '300', 0]],
  );
  assert.doesNotMatch(JSON.stringify(guest), /GIFT-7|MORE|perAccount|maximum/);
  assert.equal(
    (await request(null, 'sales/store?preference=ZZZ')).currency,
    'RUB',
  );
  const personal = await request(a, 'sales/store?preference=JPY');
  assert.equal(personal.packages[0].total, '240');
  assert.equal(personal.account.id, a.id);
  const { revision, free } = await quote(a, 'gift-7');
  assert.equal(free, 7);
  const redeem = (actor, body) =>
    fetch(`${origin}/api/sales/redeem`, {
      headers: { ...actor.headers, 'Content-Type': 'application/json' },
      method: 'POST',
      body: JSON.stringify(body),
    });
  const input = { requestKey: randomUUID(), revision, code: 'gift-7' };
  const limited = await login('user');
  for (let i = 0; i < 20; i++) await quote(limited, 'UNKNOWN');
  await quote(limited, 'GIFT-7', 429);
  assert.equal((await redeem(limited, input)).status, 429);
  assert.equal((await request(limited, 'sales/store')).account.balance, 0);
  await quote(limited, undefined);
  assert.equal((await quote(b, 'GIFT-7')).free, 7);
  assert.equal(
    (await redeem({ headers: { ...a.headers, 'X-CSRF-Token': '' } }, input))
      .status,
    403,
  );
  assert.equal(
    (await redeem(a, { ...input, revision: revision - 1 })).status,
    409,
  );
  const results = await Promise.all(
    [a, b].map((actor) => redeem(actor, input)),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const winner = results[0].ok ? a : b;
  const receipt = await results.find((r) => r.ok).json();
  assert.equal(receipt.chapters, 7);
  for (const result of await Promise.all([
    redeem(winner, input),
    redeem(winner, input),
  ]))
    assert.deepEqual(await result.json(), receipt);
  assert.equal((await redeem(winner, { ...input, code: 'MORE' })).status, 409);
  assert.equal((await quote(winner, 'GIFT-7')).free, null);
  assert.equal(
    await db.chapterLedger.count({
      where: { grantKey: `promo:${receipt.activationId}` },
    }),
    1,
  );
  const ws = await request(winner, 'me/creation-workspace');
  assert.equal(ws.balance.availableChapters, 7);
  assert.equal(ws.canCreatePrivateStories, false);
  const first = (await quote(a, 'MORE')).packages[0];
  let buyer = await login('user');
  const pay = (actor, body, status = 200) =>
    request(actor, 'sales/test-payment', status, body);
  const checkout = {
    action: 'create',
    requestKey: randomUUID(),
    revision,
    packageId,
    chapters: 60,
    bonus: 3,
    price: '300',
    discount: '60',
    currency: 'JPY',
    precision: 0,
    offers: first.offers.map((o) => o.id),
    code: 'MORE',
    language: 'en',
  };
  await pay(null, checkout, 401);
  await pay(
    { headers: { ...buyer.headers, 'X-CSRF-Token': '' } },
    checkout,
    403,
  );
  for (const patch of [
    { price: '299' },
    { revision: revision - 1 },
    { offers: [] },
    { bonus: 4 },
  ]) {
    await pay(buyer, { ...checkout, ...patch }, 409);
    assert.equal(
      await db.salesOrder.count({ where: { accountId: buyer.id } }),
      0,
    );
  }
  const concurrent = await Promise.all(
    [checkout, { ...checkout, requestKey: randomUUID() }].map(async (body) => {
      const response = await fetch(`${origin}/api/sales/test-payment`, {
        headers: { ...buyer.headers, 'Content-Type': 'application/json' },
        method: 'POST',
        body: JSON.stringify(body),
      });
      return { body, status: response.status };
    }),
  );
  assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 409]);
  const winning = concurrent.find((r) => r.status === 200).body;
  const { order: openOrder } = await pay(buyer, winning);
  assert.equal(openOrder.title, 'Test');
  assert.equal(openOrder.total, '240');
  assert.equal(openOrder.status, 'pending');
  await pay(buyer, { ...winning, language: 'ru' }, 409);
  assert.deepEqual(
    (await pay(buyer, { action: 'status', requestKey: winning.requestKey }))
      .order,
    openOrder,
  );
  assert.equal(
    (await pay(a, { action: 'status', requestKey: winning.requestKey })).order,
    null,
  );
  assert.deepEqual((await request(buyer, 'me/orders')).items, []);
  await request(buyer, `me/orders?cursor=${openOrder.id}`, 422);
  const replacement = {
    ...checkout,
    requestKey: randomUUID(),
    outcome: 'declined',
  };
  const rejected = await pay(buyer, replacement);
  assert.equal(rejected.order.status, 'declined');
  assert.deepEqual(await pay(buyer, replacement), rejected);
  await pay(buyer, { ...replacement, outcome: 'paid' }, 409);
  assert.equal(
    (await pay(buyer, { action: 'status', id: openOrder.id })).order.status,
    'cancelled',
  );
  const cancel = { action: 'settle', id: openOrder.id, status: 'cancelled' };
  await pay(a, cancel, 404);
  assert.equal((await pay(buyer, cancel)).order.status, 'cancelled');
  await pay(buyer, { ...cancel, status: 'paid' }, 409);
  const declined = await pay(buyer, { ...checkout, requestKey: randomUUID() });
  assert.equal(
    (
      await pay(buyer, {
        action: 'settle',
        id: declined.order.id,
        status: 'declined',
      })
    ).order.status,
    'declined',
  );
  assert.equal(
    (await request(buyer, 'me/creation-workspace')).balance.availableChapters,
    0,
  );
  assert.equal(first.total, '240');
  assert.equal(first.bonus, 3);
  const reserve = (actor) =>
    db.$transaction(async (tx) => {
      const order = await tx.salesOrder.create({
        data: {
          accountId: actor.id,
          requestKey: randomUUID(),
          packageId,
          chapters: 60,
          bonus: 3,
          currency: 'JPY',
          precision: 0,
          price: 300n,
          discount: 60n,
        },
      });
      await reserveOffers(
        tx,
        actor.id,
        order.id,
        revision,
        first.offers.map((o) => o.id),
        'MORE',
      );
      return order;
    });
  const attempts = await Promise.allSettled([reserve(a), reserve(b)]);
  assert.equal(attempts.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal(
    attempts.find((x) => x.status === 'rejected').reason.status,
    409,
  );
  const pending = attempts.find((x) => x.status === 'fulfilled').value;
  const stats = async () =>
    (await catalog()).catalog.offers.find((x) => x.rules.code === 'MORE');
  assert.equal((await stats()).reserved, 1);
  assert.equal((await stats()).used, 0);
  assert.equal((await quote(a, 'MORE')).packages[0].bonus, 0);
  await db.salesOrder.update({
    where: { id: pending.id },
    data: { status: 'cancelled', settledAt: new Date(Date.now() + 1000) },
  });
  assert.equal((await stats()).reserved, 0);
  const parallel = await Promise.allSettled([reserve(a), reserve(a)]);
  assert.equal(parallel.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal(
    parallel.find((x) => x.status === 'rejected').reason.status,
    409,
  );
  const second = parallel.find((x) => x.status === 'fulfilled').value;
  await db.salesOrder.update({
    where: { id: second.id },
    data: { status: 'paid', settledAt: new Date(Date.now() + 1000) },
  });
  assert.equal((await stats()).used, 1);
  assert.equal((await quote(a, 'MORE')).packages[0].total, '300');
  const extra = (await quote(buyer, 'EXTRA')).packages[0];
  assert.deepEqual(
    extra.offers.filter((o) => o.viaCode).map((o) => o.kind),
    ['bonus'],
  );
  const plain = {
    ...checkout,
    requestKey: randomUUID(),
    offers: extra.offers.map((o) => o.id),
    discount: '0',
    bonus: 5,
    code: 'EXTRA',
  };
  const created = await pay(buyer, plain);
  assert.deepEqual((await request(buyer, 'me/orders')).items, []);
  const settle = { action: 'settle', id: created.order.id, status: 'paid' };
  // Триггер БД отзывает сессию. После восстановления нужен новый вход.
  for (const deletedAt of [null, new Date()]) {
    const where = { id: buyer.id };
    await db.account.update({
      where,
      data: { blockedAt: new Date(), deletedAt },
    });
    try {
      await request(buyer, 'me/orders', 401);
      await request(buyer, `me/orders/${settle.id}`, 401);
      await pay(buyer, settle, 401);
      assert.equal(
        (await db.salesOrder.findUniqueOrThrow({ where: { id: settle.id } }))
          .status,
        'pending',
      );
      assert.equal(
        (await db.account.findUniqueOrThrow({ where })).availableChapters,
        0,
      );
    } finally {
      await db.account.update({
        where,
        data: { blockedAt: null, deletedAt: null },
      });
    }
    await pay(buyer, settle, 401);
    buyer = await signIn(buyer.id);
    assert.equal(
      (await pay(buyer, { action: 'status', id: settle.id })).order.status,
      'pending',
    );
  }
  // Ошибка после смены статуса должна откатить заказ и сохранить резерв.
  await db.$executeRaw`ALTER TABLE "ChapterLedger" ADD CONSTRAINT qa_purchase_failure CHECK ("grantKey" NOT LIKE 'purchase:%') NOT VALID`;
  try {
    await pay(buyer, settle, 503);
    assert.equal(
      (await pay(buyer, { action: 'status', id: settle.id })).order.status,
      'pending',
    );
    assert.equal(
      (await request(buyer, 'me/creation-workspace')).balance.availableChapters,
      0,
    );
    assert.equal(
      (await catalog()).catalog.offers.find((x) => x.rules.code === 'EXTRA')
        .reserved,
      1,
    );
  } finally {
    await db.$executeRaw`ALTER TABLE "ChapterLedger" DROP CONSTRAINT qa_purchase_failure`;
  }
  await change(owner, { action: 'salesMode', mode: 'off', revision });
  await pay(buyer, { ...plain, requestKey: randomUUID() }, 403);
  const paid = await Promise.all([pay(buyer, settle), pay(buyer, settle)]);
  assert.deepEqual(paid[0], paid[1]);
  assert.equal(paid[0].order.status, 'paid');
  assert.deepEqual(await pay(buyer, plain), paid[0]);
  const afterPayment = await request(buyer, 'me/creation-workspace');
  assert.equal(afterPayment.canCreatePrivateStories, true);
  assert.equal(afterPayment.balance.availableChapters, 65);
  assert.equal(
    (await catalog()).catalog.offers.find((x) => x.rules.code === 'EXTRA').used,
    1,
  );
  assert.equal(
    await db.chapterLedger.count({ where: { accountId: buyer.id } }),
    1,
  );
  const data = {
    accountId: user.id,
    requestKey: randomUUID(),
    packageId,
    chapters: 5,
    bonus: 2,
    currency: 'EUR',
    precision: 2,
    price: 500n,
    discount: 100n,
  };
  const { id } = await db.salesOrder.create({ data });
  await pay(user, { action: 'settle', id, status: 'paid' }, 404);
  for (const [offset, status] of ['hidden', 'visible', 'archived'].entries()) {
    await change(owner, {
      ...create,
      requestKey: randomUUID(),
      revision: revision + 1 + offset,
      packageId,
      position: 1,
      item: { ...item, status, recommended: false, prices: { EUR: '800' } },
    });
    const saved = (await catalog()).catalog.packages[1];
    assert.equal(saved.id, packageId);
    assert.equal(saved.status, status);
    assert.deepEqual(saved.prices, { EUR: '800' });
  }
  await assert.rejects(db.salesOrder.create({ data }));
  const pricesView = await catalog();
  const rows = pricesView.catalog.packages
    .map(({ id, prices }) => ({ packageId: id, prices }))
    .reverse();
  rows[0].prices = { EUR: '950' };
  const batch = {
    action: 'savePrices',
    rows,
    revision: pricesView.sales.revision,
    requestKey: randomUUID(),
  };
  await change(admin, batch, 403);
  await change(owner, { ...batch, rows: [...rows.slice(0, -1), rows[0]] }, 422);
  assert.deepEqual(
    (await catalog()).catalog.packages,
    pricesView.catalog.packages,
  );
  await change(owner, batch);
  await change(owner, batch);
  const reordered = await catalog();
  assert.deepEqual(
    reordered.catalog.packages.map(({ id, prices }) => ({
      packageId: id,
      prices,
    })),
    rows,
  );
  assert.equal(reordered.sales.revision, batch.revision + 1);
  const remove = {
    action: 'deleteCurrency',
    revision: reordered.sales.revision,
    code: 'JPY',
  };
  await change(admin, remove, 403);
  await change(owner, remove, 422);
  await change(owner, { ...remove, code: 'EUR' }, 422);
  await change(owner, { ...remove, code: 'RUB' }, 422);
  await change(owner, { ...remove, code: 'XXX' }, 422);
  await change(owner, {
    action: 'saveCurrencies',
    revision: remove.revision,
    currencies: [
      ...reordered.catalog.currencies,
      {
        code: 'CHF',
        precision: 2,
        enabled: false,
        preferred: false,
        regions: [],
      },
    ],
  });
  await change(owner, { ...remove, code: 'CHF' }, 409);
  await change(owner, {
    ...remove,
    code: 'CHF',
    revision: remove.revision + 1,
  });
  assert.equal(
    (await catalog()).catalog.currencies.some((c) => c.code === 'CHF'),
    false,
  );
  await assert.rejects(
    db.salesOrder.update({ where: { id }, data: { price: 1n } }),
  );
  const path = `me/orders/${id}`;
  await request(null, 'me/orders', 401);
  await request(user, 'me/orders?cursor=unknown', 422);
  await request(user, `me/orders?cursor=${settle.id}`, 422);
  const history = await request(buyer, 'me/orders');
  assert.equal(history.balance, 65);
  assert.equal(history.privateStories, true);
  assert.equal(history.items.length, 1);
  assert.deepEqual(
    history.items.find((x) => x.id === settle.id),
    {
      ...paid[0].order,
      test: true,
      offers: [
        { kind: 'bonus', titles: { ru: 'Подарочный код' }, code: 'EXTRA' },
      ],
    },
  );
  assert.equal(
    history.items.some((x) => x.id === id),
    false,
  );
  const other = await login('user');
  assert.deepEqual((await request(other, 'me/orders')).items, []);
  await db.salesOrder.createMany({
    data: Array.from({ length: 21 }, () => ({
      ...data,
      accountId: other.id,
      status: 'paid',
      settledAt: new Date(Date.now() + 1000),
      currency: 'USD',
      requestKey: randomUUID(),
    })),
  });
  const firstPage = await request(other, 'me/orders');
  assert.equal(firstPage.items.length, 20);
  const secondPage = await request(
    other,
    `me/orders?cursor=${firstPage.nextCursor}`,
  );
  assert.equal(secondPage.nextCursor, null);
  assert.equal(secondPage.items.length, 1);
  assert.equal(
    new Set([...firstPage.items, ...secondPage.items].map((x) => x.id)).size,
    21,
  );
  await request(null, path, 401);
  for (const actor of [owner, admin]) {
    await request(actor, path, 404);
    assert.equal(
      (await request(actor, `admin/orders/${id}`)).accountId,
      user.id,
    );
  }
  await request(user, `admin/orders/${id}`, 403);
  const own = await request(user, path);
  assert.equal(own.total, '400');
  assert.equal(own.accountId, undefined);
  assert.equal(own.requestKey, undefined);
  const workspace = () => request(user, 'me/creation-workspace');
  assert.equal((await workspace()).canCreatePrivateStories, false);
  await change(owner, {
    action: 'allow',
    id: user.id,
    revision: (await card()).revision,
  });
  assert.equal((await workspace()).canCreatePrivateStories, true);
  // Только фикстура статуса: подтверждения оплаты через API на этом этапе нет.
  await db.salesOrder.update({
    where: { id },
    data: { status: 'paid', settledAt: new Date(Date.now() + 1000) },
  });
  await assert.rejects(
    db.salesOrder.update({ where: { id }, data: { status: 'cancelled' } }),
  );
  await change(owner, {
    action: 'deny',
    id: user.id,
    revision: (await card()).revision,
  });
  const subject = await card();
  assert.equal(subject.paidPrivacy, true);
  const report = (actor, filters = {}, status = 200) =>
    request(actor, 'admin/query', status, { section: 'revenue', ...filters });
  await report(admin, {}, 403);
  await report(user, { section: 'orders' }, 403);
  const support = await report(admin, {
    section: 'orders',
    q: buyer.id,
    orderStatus: 'paid',
    unit: 'JPY',
  });
  assert.equal(support.revenue, undefined);
  assert.equal(support.orders.length, 1);
  assert.equal(support.orders[0].credit.availableDelta, 65);
  assert.equal(support.orders[0].offers[0].code, 'EXTRA');
  assert.equal(support.orders[0].test, true);
  assert.equal(support.orders[0].testRequest, undefined);
  assert.equal(support.orders[0].requestKey, undefined);
  const byId = await report(owner, { section: 'orders', q: second.id });
  assert.equal(byId.orders[0].offers.length, 2);
  assert.equal(byId.orders[0].credit, null);
  const { revenue } = await report(owner);
  const totals = revenue.totals.filter((r) => !r.day && !r.packageId);
  const yen = totals.find((r) => r.currency === 'JPY' && !r.test);
  assert.deepEqual(
    [yen.orders, yen.amount, yen.chapters, yen.bonus, yen.newBuyers],
    [1, '240', 60, 3, 1],
  );
  assert.equal(
    totals.find((r) => r.currency === 'JPY' && r.test).amount,
    '300',
  );
  assert.equal(
    totals.find((r) => r.currency === 'EUR' && !r.test).amount,
    '400',
  );
  assert.equal(
    revenue.offers.filter(
      (o) => o.currency === 'JPY' && !o.test && o.amount === '240',
    ).length,
    2,
  );
  assert.equal(revenue.offers.find((o) => o.code === 'GIFT-7').free, 7);
  const future = new Date(Date.now() + 3 * 86400000);
  const period = {
    from: future.toISOString().slice(0, 10),
    until: new Date(+future + 86400000).toISOString().slice(0, 10),
  };
  await db.salesOrder.createMany({
    data: [9007199254740993n, 100n].map((price) => ({
      ...data,
      price,
      discount: 0n,
      requestKey: randomUUID(),
      settledAt: future,
      status: 'paid',
    })),
  });
  const next = (await report(owner, period)).revenue;
  assert.equal(next.totals.length, 3);
  for (const row of next.totals)
    assert.deepEqual(
      [row.orders, row.amount, row.newBuyers, row.returning],
      [2, '9007199254741093', 0, 1],
    );
  assert.equal(next.offers.length, 0);
  assert.equal(subject.manualPrivacy, false);
  assert.equal(subject.privacy, true);
  const result = await workspace();
  assert.equal(result.canCreatePrivateStories, true);
  assert.deepEqual(result.balance, {
    availableChapters: 0,
    reservedChapters: 0,
  });
  await change(owner, {
    action: 'block',
    id: user.id,
    revision: subject.revision,
  });
  await request(user, path, 401);
});
