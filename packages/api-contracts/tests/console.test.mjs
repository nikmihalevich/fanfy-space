import assert from 'node:assert/strict';
import test from 'node:test';
import {
  consoleChange,
  consoleQuery,
  consoleResult,
  revealRequest,
  settingsSchema,
  templateSchema,
} from '../dist/admin.js';

test('интервал завершения применим только к журналу генераций и требует обе границы в UTC', () => {
  const query = {
    section: 'generations',
    completedFrom: '2026-12-30T01:00:00.001Z',
    completedUntil: '2026-12-30T02:00:00.001Z',
  };
  assert.ok(consoleQuery.safeParse(query).success);
  assert.ok(
    consoleQuery.safeParse({ ...query, failureReason: 'AI_EMPTY' }).success,
  );
  assert.ok(
    !consoleQuery.safeParse({
      section: 'generations',
      failureReason: 'AI_EMPTY',
    }).success,
  );
  for (const change of [
    { failureReason: 'invalid' },
    { section: 'monitor' },
    { completedFrom: undefined },
    { completedUntil: undefined },
    { completedUntil: query.completedFrom },
    { completedFrom: '2026-12-30T03:00:00.001Z' },
    { completedUntil: '2026-12-30T02:00:00.001+03:00' },
  ])
    assert.equal(
      consoleQuery.safeParse({ ...query, ...change }).success,
      false,
    );
});

test('поиск и раскрытие разделены; обычный ответ admin допускает только маску', () => {
  const id = crypto.randomUUID();
  const body = { section: 'users', fragment: ' ma_% ' };
  assert.equal(consoleQuery.parse(body).fragment, 'ma_%');
  for (const change of [
    { fragment: 'ma' },
    { fragment: 'x'.repeat(255) },
    { section: 'books' },
    { email: 'qa@example.invalid' },
    { q: '12345678' },
  ])
    assert.equal(consoleQuery.safeParse({ ...body, ...change }).success, false);
  assert.ok(revealRequest.safeParse({ id }).success);
  assert.equal(revealRequest.safeParse({ id, owner: true }).success, false);
  const user = {
    mask: 'ma••••@example.invalid',
    role: 'user',
    status: 'active',
  };
  const result = {
    actor: id,
    actorOwner: false,
    pending: 0,
    version: 'test',
    environment: 'local',
    rows: [],
    more: false,
    people: { [id]: user },
  };
  assert.ok(consoleResult.safeParse(result).success);
  for (const extra of [
    { email: 'maria@example.invalid' },
    { providerSubject: 'private' },
    { mask: 'maria@example.invalid' },
  ])
    assert.equal(
      consoleResult.safeParse({
        ...result,
        people: { [id]: { ...user, ...extra } },
      }).success,
      false,
    );
});

test('активность требует конкретного аккаунта, суточный интервал доступен только в мониторинге', () => {
  const account = crypto.randomUUID();
  assert.ok(
    consoleQuery.safeParse({ section: 'activity', account, kind: 'signIn' })
      .success,
  );
  assert.ok(consoleQuery.safeParse({ section: 'monitor', days: 1 }).success);
  for (const body of [
    { section: 'activity' },
    { section: 'activity', account, book: account },
    { section: 'activity', account, kind: 'invalid' },
    { section: 'home', days: 1 },
    { section: 'monitor', days: 14 },
  ]) {
    assert.equal(consoleQuery.safeParse(body).success, false);
  }
});

test('фильтры пользователей ограничены разделом и проверяют диапазон и адрес', () => {
  const valid = {
    section: 'users',
    email: 'qa@example.invalid',
    role: 'owner',
    privacy: 'yes',
    minBalance: 0,
    maxBalance: 0,
  };
  assert.ok(consoleQuery.safeParse(valid).success);
  for (const change of [
    { section: 'books' },
    { q: '12345678' },
    { email: 'qa@' },
    { role: 'other' },
    { minBalance: 1 },
    { minBalance: -1 },
    { maxBalance: 1.5 },
  ]) {
    assert.equal(
      consoleQuery.safeParse({ ...valid, ...change }).success,
      false,
    );
  }
});

test('причина изменения необязательна и нормализуется до проверки повтора', () => {
  const command = {
    action: 'block',
    id: crypto.randomUUID(),
    requestKey: crypto.randomUUID(),
    revision: 1,
  };
  const omitted = JSON.stringify(consoleChange.parse(command));
  for (const reason of ['', '   ', '\t\n'])
    assert.equal(
      JSON.stringify(consoleChange.parse({ ...command, reason })),
      omitted,
    );
  for (const reason of ['Я', 'да', 'я'.repeat(120)])
    assert.equal(
      consoleChange.parse({ ...command, reason: ` ${reason} ` }).reason,
      reason,
    );
  for (const reason of [false, '\0', 'я'.repeat(121)])
    assert.equal(
      consoleChange.safeParse({ ...command, reason }).success,
      false,
    );
});

test('удаление требует явного выбора судьбы книг, окончательное — точного подтверждения', () => {
  const base = {
    id: crypto.randomUUID(),
    requestKey: crypto.randomUUID(),
    revision: 2,
  };
  for (const action of ['archive', 'purge']) {
    const body = {
      ...base,
      action,
      ...(action === 'purge' ? { confirmation: 'УДАЛИТЬ' } : {}),
    };
    for (const keepBooks of [true, false])
      assert.ok(consoleChange.safeParse({ ...body, keepBooks }).success);
    for (const keepBooks of [undefined, null, 'false', 0])
      assert.equal(
        consoleChange.safeParse({ ...body, keepBooks }).success,
        false,
      );
  }
  for (const confirmation of [undefined, 'удалить', 'ДА'])
    assert.equal(
      consoleChange.safeParse({
        ...base,
        action: 'purge',
        keepBooks: false,
        confirmation,
      }).success,
      false,
    );
});

test('консоль: пределы выдачи, безопасные шаблоны и совместимость маршрута', () => {
  for (const query of [
    { size: 1000 },
    { page: -1 },
    { sort: 'createdAt DESC' },
    { from: '2026-02-31' },
  ])
    assert.equal(
      consoleQuery.safeParse({ section: 'books', ...query }).success,
      false,
    );
  for (const invalid of [
    '{{context}}',
    '{{task}} {{secret}}',
    '{{task}}' + '.'.repeat(4000),
  ]) {
    assert.equal(templateSchema.safeParse(invalid).success, false);
  }
  const provider = {
    id: 'test',
    enabled: true,
    environment: 'FNF_AI_TEST',
    monthlyCents: 0,
  };
  const model = {
    id: 'sample',
    enabled: true,
    provider: 'test',
    context: 200,
    inputCents: 0,
    outputCents: 0,
  };
  const route = {
    operation: 'first_chapter',
    order: ['sample'],
    temperature: 1,
    maxTokens: 100,
    chapters: 1,
  };
  const input = { providers: [provider], models: [model], routes: [route] };
  assert.deepEqual(settingsSchema.parse(input), input);
  for (const changes of [
    { providers: [{ ...provider, enabled: false }] },
    { providers: [{ ...provider, url: 'https://example.invalid' }] },
    { models: [{ ...model, enabled: false }] },
    { routes: [{ ...route, maxTokens: 200 }] },
    { routes: [{ ...route, order: ['sample', 'sample'] }] },
  ])
    assert.equal(
      settingsSchema.safeParse({ ...input, ...changes }).success,
      false,
    );
});
