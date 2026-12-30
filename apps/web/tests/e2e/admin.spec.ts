import { expect, test } from '@playwright/test';
import { adminCommandSchema, defaults } from '@fanfy/api-contracts/admin';
import {
  accountSession,
  accountWorkspace,
  mockAuthoring,
} from '../fixtures/authoring';

test('подписи аккаунтов: список, связанная таблица и персональная приватность', async ({
  page,
  isMobile,
}, testInfo) => {
  await mockAuthoring(page);
  const actor = accountSession.account.id,
    id = '5c65bddc-521b-42ec-a103-546168f4ca12';
  const email = 'maria.writer.with.a.very.long.name@example.invalid';
  const mask = 'ma••••@example.invalid';
  const examples = [
    {
      id: '534bce21-653d-4596-a99c-1196e1886911',
      email: 'support@example.invalid',
      mask: 'su••••@example.invalid',
      role: 'admin',
      status: 'active',
    },
    {
      id: 'b1da9020-5209-4ad0-92e1-344ef1289886',
      email: 'j@example.invalid',
      mask: '••••@example.invalid',
      role: 'user',
      status: 'blocked',
    },
    {
      id: 'c322f502-e032-46e2-b982-3eabcd9dced8',
      email: undefined,
      mask: null,
      role: 'user',
      status: 'active',
    },
  ];
  const user = {
    id,
    status: 'active',
    createdAt: '2026-12-01T10:00:00Z',
    available: 7,
    reserved: 0,
    privacy: true,
    revision: 1,
  };
  let owner = true;
  await page.route('**/api/authoring/console/', (route) => {
    const { section, account } = route.request().postDataJSON();
    return route.fulfill({
      json: {
        actor,
        actorOwner: owner,
        environment: 'local',
        version: 'test',
        pending: 0,
        more: false,
        people: {
          ...Object.fromEntries(
            examples.map(({ id, email, ...rest }) => [
              id,
              { ...rest, ...(owner ? { email } : {}) },
            ]),
          ),
          [id]: {
            role: 'user',
            status: 'active',
            mask,
            ...(owner ? { email } : {}),
          },
        },
        subject: account
          ? {
              ...user,
              bookCount: 2,
              generationCount: 4,
              lastLogin: user.createdAt,
            }
          : undefined,
        rows:
          section === 'users'
            ? [
                user,
                ...examples.map(({ id, role, status }, i) => ({
                  ...user,
                  id,
                  status,
                  admin: role === 'admin',
                  available: i * 3,
                })),
              ]
            : [
                {
                  id: crypto.randomUUID(),
                  accountId: id,
                  createdAt: user.createdAt,
                  title: 'Поезд на север',
                  status: 'public',
                  chapters: 2,
                },
              ],
      },
    });
  });
  const capture = async (name: string) => {
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
    await page.screenshot({
      path: testInfo.outputPath(`${name}.png`),
      animations: 'disabled',
      style: 'nextjs-portal{visibility:hidden}',
    });
  };
  await page.goto('/admin/users/');
  await expect(page.getByText(email)).toBeVisible();
  await capture(isMobile ? 'mobile' : 'owner');
  await page.getByRole('searchbox').fill('maria');
  await page.getByRole('button', { name: 'Скрыть email' }).click();
  await expect(page.getByText(mask)).toBeVisible();
  await expect(page.getByRole('searchbox')).toHaveValue('');
  expect(await page.content()).not.toContain(email);
  await capture('private');
  await page.reload();
  await expect(page.getByText(mask)).toBeVisible();
  await page.getByRole('button', { name: 'Email скрыты' }).click();
  await page.goto('/admin/books/');
  await expect(page.getByText(email).filter({ visible: true })).toBeVisible();
  await capture('books');
  owner = false;
  await page.goto('/admin/users/');
  await expect(page.getByText(mask)).toBeVisible();
  await capture('admin');
});

test('Ctrl+K → аккаунт → генерации → просмотр → активность и возврат', async ({
  page,
  isMobile,
  context,
}) => {
  await mockAuthoring(page);
  await context.grantPermissions(['clipboard-write', 'clipboard-read']);
  await page.emulateMedia({ colorScheme: 'dark' });
  const actor = accountSession.account.id,
    id = crypto.randomUUID(),
    operation = crypto.randomUUID();
  const email = 'maria.writer@example.invalid';
  const user = {
    id,
    status: 'active',
    revision: 2,
    createdAt: '2026-10-10T12:00:00Z',
    available: 4,
    reserved: 0,
    privacy: true,
  };
  const searches: string[] = [];
  await page.route('**/api/authoring/console/', (route) => {
    const { section, account, fragment } = route.request().postDataJSON();
    if (fragment) searches.push(fragment);
    return route.fulfill({
      json: {
        actor,
        actorOwner: true,
        pending: 0,
        environment: 'local',
        version: 'test',
        more: false,
        people: {
          [id]: {
            role: 'user',
            status: 'active',
            mask: 'ma••••@example.invalid',
            email,
          },
        },
        subject: account
          ? {
              ...user,
              bookCount: 2,
              generationCount: 3,
              lastLogin: user.createdAt,
            }
          : undefined,
        rows:
          section === 'users'
            ? [user]
            : section === 'generations'
              ? [
                  {
                    id: operation,
                    accountId: id,
                    createdAt: user.createdAt,
                    kind: 'continuation',
                    status: 'succeeded',
                  },
                ]
              : [],
      },
    });
  });
  await page.goto('/admin/books/');
  await expect(page.getByRole('table')).toBeVisible();
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('maria');
  await expect(dialog.getByText(email)).toBeVisible();
  await dialog.getByRole('textbox').press('Enter');
  await expect(page).toHaveURL(`/admin/users/${id}/`);
  expect(searches).toEqual(['maria']);
  await page.getByRole('button', { name: 'Начислить главы' }).click();
  await expect(dialog).toContainText(email);
  await expect(dialog).toContainText(id);
  await dialog.getByRole('button', { name: 'Скрыть email' }).click();
  await expect(dialog).not.toContainText(email);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Email скрыты' }).click();
  await page
    .locator('main')
    .getByRole('link', { name: 'Генерации', exact: true })
    .click();
  const table = page.getByRole('table');
  const link = table.getByText(email).filter({ visible: true });
  await link.click();
  await expect(dialog).toContainText('Последний вход');
  await expect(dialog).toContainText(email);
  for (const [name, value] of [
    ['Копировать email', email],
    ['Копировать ID', id],
    ['Копировать ссылку', new URL(`/admin/users/${id}/`, page.url()).href],
  ]) {
    await dialog.getByRole('button', { name }).click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe(value);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(
    table.locator(`a[href="/admin/users/${id}/"]`).filter({ visible: true }),
  ).toBeFocused();
  if (isMobile) await link.click();
  else await page.keyboard.press('Enter');
  await dialog.getByRole('link', { name: 'Активность' }).click();
  await expect(page).toHaveURL(/tab=activity/);
  await page.goBack();
  await expect(page).toHaveURL(/tab=generations/);
  await expect(link).toBeVisible();
  expect(
    await page.evaluate(() =>
      JSON.stringify([
        history.state,
        localStorage,
        sessionStorage,
        location.href,
      ]),
    ),
  ).not.toContain('maria');
});

test('admin: только полный поиск, позднее раскрытие не переживает приватность и смену цели', async ({
  page,
}) => {
  await mockAuthoring(page);
  const actor = accountSession.account.id,
    id = crypto.randomUUID();
  const email = 'maria.writer@example.invalid';
  const requests: string[] = [];
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let attempt = 0;
  await page.route('**/api/authoring/console-reveal/', async (route) => {
    expect(route.request().postDataJSON()).toEqual({ id });
    if (++attempt === 1) await gate;
    await route.fulfill({ json: { actor, id, email } });
  });
  await page.route('**/api/authoring/console/', (route) => {
    const { account } = route.request().postDataJSON();
    requests.push(route.request().postData() ?? '');
    const user = {
      id,
      status: 'active',
      revision: 1,
      createdAt: '2026-10-10T12:00:00Z',
    };
    return route.fulfill({
      json: {
        actor,
        actorOwner: false,
        actorCanReveal: true,
        pending: 0,
        environment: 'local',
        version: 'test',
        more: false,
        people: {
          [id]: {
            role: 'user',
            status: 'active',
            mask: 'ma••••@example.invalid',
          },
        },
        subject: account ? user : undefined,
        rows: account ? [] : [user],
      },
    });
  });
  await page.goto('/admin/users/');
  const input = page.getByRole('searchbox');
  await input.fill('maria');
  await input.press('Enter');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(requests.join('')).not.toContain('maria');
  await input.fill(email);
  await input.press('Enter');
  await expect.poll(() => requests.at(-1)).toContain(email);
  await page.getByTitle(id, { exact: true }).click();
  const show = page.getByRole('button', { name: /Показать email/ });
  await show.click();
  await expect.poll(() => attempt).toBe(1);
  await page
    .locator('header')
    .getByRole('button', { name: 'Скрыть email' })
    .click();
  release();
  await page.getByRole('button', { name: 'Email скрыты' }).click();
  await expect(show).toBeVisible();
  await expect(page.getByText(email)).toHaveCount(0);
  await page.clock.install();
  await show.click();
  await expect(page.getByText(email)).toBeVisible();
  await page.clock.fastForward(31000);
  await expect(page.getByText(email)).toHaveCount(0);
  await show.click();
  await expect(page.getByText(email)).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('searchbox')).toBeVisible();
  expect(await page.content()).not.toContain(email);
});

test('профиль и консоль открывают друг друга в новых вкладках', async ({
  page,
  isMobile,
}) => {
  await page.context().route('**/api/authoring/session/', (route) =>
    route.fulfill({
      json: {
        ...accountSession,
        account: { ...accountSession.account, canAccessAdmin: true },
      },
    }),
  );
  await page
    .context()
    .route('**/api/authoring/workspace/', (route) =>
      route.fulfill({ json: accountWorkspace }),
    );
  await page.context().route('**/api/authoring/console/', (route) =>
    route.fulfill({
      json: {
        actor: accountSession.account.id,
        environment: 'local',
        version: 'test',
        pending: 0,
        more: false,
        rows: [],
      },
    }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: 'Открыть профиль' }).click();
  const admin = page.getByRole('link', { name: 'Админ-панель' });
  await expect(admin).toHaveAttribute('target', '_blank');
  const popup = page.waitForEvent('popup');
  await admin.click();
  const tab = await popup;
  await expect(page).toHaveURL('/');
  await expect(tab).toHaveURL('/admin/');
  if (isMobile) await tab.getByRole('button', { name: 'Навигация' }).click();
  const site = tab.getByRole('link', { name: 'На сайт', exact: true });
  await expect(site).toHaveAttribute('target', '_blank');
  await expect(site).toHaveAttribute('rel', 'noopener noreferrer');
  const opened = tab.waitForEvent('popup');
  await site.click();
  const home = await opened;
  await expect(home).toHaveURL('/');
  await expect(tab).toHaveURL('/admin/');
  await home.close();
  await tab.close();
});

for (const status of [401, 403]) {
  test(`без доступа к консоли (${status}) переход на главную`, async ({
    page,
  }) => {
    await mockAuthoring(page);
    await page.route('**/api/authoring/console/', (route) =>
      route.fulfill({ status, json: { error: { code: 'ACCESS_DENIED' } } }),
    );
    await page.goto('/admin/providers/');
    await expect(page).toHaveURL('/');
    await expect(
      page.getByText('Войдите в аккаунт администратора.'),
    ).toHaveCount(0);
  });
}

test('журнал AI: права на расходы и перенос настроек без запуска', async ({
  page,
}) => {
  await mockAuthoring(page);
  const id = crypto.randomUUID(),
    model = crypto.randomUUID();
  const row = {
    id,
    createdAt: new Date().toISOString(),
    kind: 'continuation',
    status: 'succeeded',
    source: 'author',
    model: 'demo',
    promptVersion: '3',
  };
  const base = {
    actor: accountSession.account.id,
    environment: 'local',
    version: 'test',
    pending: 0,
    more: false,
    rows: [row],
    selected: row,
  };
  let owner = false,
    changes = 0;
  await page.route('**/api/authoring/console-change/', (route) => {
    changes++;
    return route.abort();
  });
  await page.route('**/api/authoring/console/', (route) => {
    const { section } = route.request().postDataJSON();
    return route.fulfill({
      json: {
        ...base,
        actorOwner: owner,
        ...(section === 'testing'
          ? {
              studio: {
                revision: 1,
                paused: false,
                encrypted: true,
                tested: false,
                models: [],
                providers: [],
                calls: [],
                books: [],
              },
            }
          : owner
            ? {
                settingsSnapshot: {
                  scenario: 'continuation',
                  config: defaults('continuation', model),
                  prompt: { system: 'Правила версии 3', user: '{{title}}' },
                  revision: 2,
                  monthly: '10',
                  single: '1',
                  input: null,
                  output: null,
                  related: [],
                  totals: [],
                },
              }
            : {}),
      },
    });
  });
  const dialog = page.getByRole('dialog');
  for (const role of [false, true]) {
    owner = role;
    await page.goto(`/admin/generations/?detail=${id}`);
    await dialog.getByRole('button', { name: 'Подробнее' }).click();
    await expect(dialog.getByRole('button', { name: 'Расходы' })).toHaveCount(
      role ? 1 : 0,
    );
    await expect(dialog.getByRole('button', { name: 'Параметры' })).toHaveCount(
      role ? 1 : 0,
    );
  }
  await dialog.getByRole('button', { name: 'Параметры' }).click();
  await dialog
    .getByRole('button', { name: 'Открыть конфигурацию в песочнице' })
    .click();
  await page.getByText('Промпты эксперимента').click();
  await expect(
    page.getByRole('textbox', { name: 'Системный промпт', exact: true }),
  ).toHaveValue('Правила версии 3');
  await page
    .getByText(/^Данные ·/)
    .first()
    .click();
  await expect(
    page.getByRole('textbox', { name: 'Название книги', exact: true }),
  ).toHaveValue('');
  expect(changes).toBe(0);
});

test('активность: фильтры, ссылки и мониторинг с предупреждением', async ({
  page,
  isMobile,
}) => {
  await mockAuthoring(page);
  await page.emulateMedia({ colorScheme: isMobile ? 'dark' : 'light' });
  const id = accountSession.account.id,
    createdAt = '2026-12-19T13:00:00.000Z';
  const base = {
    actor: id,
    environment: 'local',
    version: 'test',
    pending: 0,
    more: false,
    worker: { last: createdAt, state: 'stale', warning: true },
  };
  await page.route('**/api/authoring/console/', (route) => {
    const { section, kind, days } = route.request().postDataJSON();
    if (section === 'generations')
      return route.fulfill({
        json: {
          ...base,
          rows: [
            {
              id,
              createdAt,
              kind: 'rewrite',
              status: 'failed',
              source: 'author',
            },
          ],
        },
      });
    if (section === 'monitor' && days === 30)
      return route.fulfill({ status: 503, json: {} });
    if (section === 'monitor')
      return route.fulfill({
        json: {
          ...base,
          rows: [],
          monitor: {
            dbMs: 2,
            queue: true,
            queued: 3,
            running: 1,
            expired: 1,
            late: 1,
            recent: { total: 2, failed: 1 },
            causes: [{ reason: 'AI_EMPTY', count: 1 }],
            failures: [
              {
                id,
                completedAt: createdAt,
                kind: 'rewrite',
                reason: 'AI_EMPTY',
              },
            ],
            previous: { total: 5, failed: 1, seconds: 20, p95: 8 },
            p95: 12,
            buckets: [
              {
                start: createdAt,
                end: '2026-12-19T14:00:00.000Z',
                total: days === 1 ? 2 : 4,
                failed: 1,
                seconds: 18,
                minutes: 57,
              },
            ],
          },
        },
      });
    const rows = [
      {
        id,
        createdAt,
        event: 'generationFinished',
        operationId: id,
        status: 'failed',
        kind: 'rewrite',
      },
      { id, event: 'registration', createdAt: '2026-12-18T12:00:00.000Z' },
    ];
    return route.fulfill({
      json: {
        ...base,
        subject: {
          id,
          createdAt,
          available: 4,
          reserved: 0,
          status: 'active',
          revision: 1,
        },
        rows: rows.filter((r) => !kind || r.event === kind),
      },
    });
  });
  const fits = async () =>
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  await page.goto(`/admin/users/${id}/?tab=activity`);
  await expect(page.getByText('2026-12-18 · UTC')).toBeVisible();
  await expect(page.getByRole('link', { name: /Операция ·/ })).toHaveAttribute(
    'href',
    `/admin/generations/?q=${id}&detail=${id}`,
  );
  await fits();
  await page.getByRole('combobox', { name: 'Тип', exact: true }).click();
  await page.getByRole('option', { name: 'Регистрация' }).click();
  await expect(page.locator('ol').getByText('Результат генерации')).toHaveCount(
    0,
  );
  await expect(page.locator('ol').getByText('Регистрация')).toBeVisible();
  await page.reload();
  await expect(page.getByText('2026-12-18 · UTC')).toBeVisible();
  await page.getByRole('link', { name: /Мониторинг ·/ }).click();
  await expect(page.getByText('Сигнал потерян', { exact: true })).toBeVisible();
  await expect(page.getByText('Потеряна связь с генератором')).toBeVisible();
  await expect(
    page.getByText('Ожидают запуска: 3 · Задержаны: 1'),
  ).toBeVisible();
  await expect(page.getByText(/Замер|Чем отличаются сроки|P95/)).toHaveCount(0);
  await expect(
    page.locator('summary').filter({ hasText: 'Сервер' }),
  ).toHaveCount(0);
  await expect(page.getByText('с ошибкой 1')).toBeVisible();
  await expect(page.getByText('Причины за выбранный период')).toBeVisible();
  await expect(page.getByText('75 %')).toBeVisible();
  await expect(page.getByText('Было: 80 %')).toBeVisible();
  await expect(page.getByText(/95 % генераций/)).toBeHidden();
  await expect(
    page
      .getByRole('link', { name: /Пустой ответ модели/ })
      .filter({ hasText: id.slice(0, 8) }),
  ).toHaveAttribute('href', `/admin/generations/?q=${id}&detail=${id}`);
  await page.getByRole('button', { name: '24 часа' }).click();
  await expect(page.getByText('50 %')).toBeVisible();
  const chart = page.getByRole('slider', { name: 'Интервал мониторинга' });
  for (const name of ['Успешность', 'Время генерации', 'Генерации']) {
    const mode = page.getByRole('button', { name, exact: true });
    await mode.click();
    await expect(mode).toHaveAttribute('aria-pressed', 'true');
  }
  const tip = page.getByText('19.12 13:00 – 19.12 14:00 UTC');
  if (isMobile) await chart.tap();
  else {
    const height = await chart.evaluate((el) => el.parentElement?.offsetHeight);
    await chart.hover();
    await expect(tip).toBeVisible();
    await expect(
      page
        .getByRole('group', { name: 'Значения за интервал' })
        .getByText('9 с', { exact: true }),
    ).toBeVisible();
    expect(await chart.evaluate((el) => el.parentElement?.offsetHeight)).toBe(
      height,
    );
    await page.mouse.move(0, 0);
    await expect(tip).toBeHidden();
    await chart.press('Home');
  }
  await expect(tip).toBeVisible();
  await expect(
    page.getByRole('link', { name: /Операции за интервал/ }),
  ).toHaveAttribute(
    'href',
    `/admin/generations/?completedFrom=${encodeURIComponent(createdAt)}&completedUntil=${encodeURIComponent('2026-12-19T14:00:00.000Z')}`,
  );
  await chart.press('Escape');
  await page.getByText('Подробные данные').click();
  await expect(
    page.getByText(/95 % генераций завершились за 12 с/),
  ).toBeVisible();
  await expect(page.getByRole('cell', { name: '57' })).toBeVisible();
  await expect(page.getByText('Версия: test · Окружение: local')).toBeVisible();
  const pause = page.getByRole('button', { name: 'Приостановить' });
  if (!isMobile) {
    await pause.hover();
    await expect(
      page.getByText('Приостановить', { exact: true }),
    ).toBeVisible();
  }
  await pause.click();
  await expect(page.getByText('На паузе', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Возобновить/ })).toBeVisible();
  await fits();
  await expect(
    page.getByRole('link', { name: /Просроченные генерации/ }).first(),
  ).toHaveAttribute('href', '/admin/generations/?status=late');
  await page.getByRole('button', { name: '30 дней' }).click();
  await expect(
    page.getByRole('heading', { name: 'Состояние неизвестно' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: '24 часа', pressed: true }),
  ).toBeVisible();
  await expect(page.getByText('50 %')).toBeVisible();
  await page.getByRole('button', { name: '7 дней' }).click();
  await expect(page.getByText('75 %')).toBeVisible();
  await page
    .getByRole('link', { name: 'Пустой ответ модели 1', exact: true })
    .click();
  await expect(page).toHaveURL(/failureReason=AI_EMPTY/);
  await expect(page.getByText('Причина: Пустой ответ модели')).toBeVisible();
  await page.getByRole('button', { name: 'Убрать причину' }).click();
  await expect(page).not.toHaveURL(/failureReason/);
  await expect(
    page.getByRole('button', { name: 'Убрать интервал' }),
  ).toBeVisible();
});

test('поиск аккаунта: адрес только в POST, фильтры, копирование и настройки таблицы', async ({
  page,
  context,
  isMobile,
}, testInfo) => {
  await mockAuthoring(page);
  await context.grantPermissions(['clipboard-write', 'clipboard-read']);
  await page.emulateMedia({ colorScheme: isMobile ? 'dark' : 'light' });
  const id = accountSession.account.id;
  const email = 'admin-test@example.invalid';
  const requests: Record<string, unknown>[] = [];
  await page.route('**/api/authoring/console/', (route) => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        actor: id,
        actorOwner: true,
        environment: 'local',
        version: 'test',
        pending: 0,
        more: false,
        rows: [
          {
            id,
            owner: true,
            status: 'active',
            available: 7,
            reserved: 0,
            privacy: true,
            createdAt: new Date().toISOString(),
          },
        ],
      },
    });
  });
  await page.goto('/admin/users/');
  const input = page.getByRole('searchbox');
  const choose = async (name: string, option: string) => {
    await page.getByRole('combobox', { name, exact: true }).click();
    await page.getByRole('option', { name: option, exact: true }).click();
  };
  await input.fill(id.slice(0, 8));
  await input.press('Enter');
  // Владелец ищет одновременно по префиксу UUID и фрагменту почты.
  await expect.poll(() => requests.at(-1)?.fragment).toBe(id.slice(0, 8));
  expect(page.url()).not.toContain(id.slice(0, 8));
  await input.fill(id);
  await input.press('Enter');
  await expect.poll(() => requests.at(-1)?.q).toBe(id);
  await input.fill(email);
  await input.press('Enter');
  await expect.poll(() => requests.at(-1)?.email).toBe(email);
  expect(requests.at(-1)).not.toHaveProperty('q');
  await page.getByRole('button', { name: 'Фильтры' }).click();
  await choose('Роль', 'Владелец');
  await choose('Приватные книги', 'Разрешено');
  await choose('Баланс глав', 'Диапазон');
  await page.getByLabel('Минимум глав').fill('0');
  await page.getByLabel('Максимум глав').fill('10');
  await page.getByRole('button', { name: 'Применить' }).click();
  await expect
    .poll(() => requests.at(-1))
    .toMatchObject({
      email,
      role: 'owner',
      privacy: 'yes',
      minBalance: 0,
      maxBalance: 10,
    });
  await page.getByRole('button', { name: `Копировать ID ${id}` }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(id);
  await choose('Строк на странице', '25');
  await expect.poll(() => requests.at(-1)?.size).toBe(25);
  expect(decodeURIComponent(page.url())).not.toContain(email);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    email,
  );
  await expect(page.getByRole('table')).toBeVisible();
  expect(
    await page.getByRole('table').evaluate((table) => {
      const container = table.parentElement;
      return container && container.scrollWidth <= container.clientWidth;
    }),
  ).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: testInfo.outputPath('users.png'),
    fullPage: true,
    animations: 'disabled',
    style: 'nextjs-portal{visibility:hidden}',
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole('button', { name: 'Убрать фильтр: Владелец' }).click();
  await expect.poll(() => requests.at(-1)?.role).toBeUndefined();
  await page.getByRole('button', { name: 'Сбросить', exact: true }).click();
  await expect(input).toHaveValue('');
  if (!isMobile) {
    await page.getByText('Колонки', { exact: true }).click();
    await page.getByRole('button', { name: 'Резерв', exact: true }).click();
  }
  await page.goto('/admin/users/');
  await expect(input).toBeVisible();
  await expect(
    page.getByRole('combobox', { name: 'Строк на странице' }),
  ).toContainText('25');
  expect(requests.at(-1)).not.toHaveProperty('email');
  await expect(page.getByRole('columnheader', { name: 'Резерв' })).toHaveCount(
    0,
  );
});

test('журнал отличает пропущенную причину от действия без поля причины', async ({
  page,
}) => {
  await mockAuthoring(page);
  const rows = [
    { kind: 'block', reason: null },
    { kind: 'adjust', reason: 'Исправление' },
    { kind: 'revealEmail', reason: null },
  ].map((entry) => ({
    ...entry,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  }));
  await page.route('**/api/authoring/console/', (route) =>
    route.fulfill({
      json: {
        actor: accountSession.account.id,
        actorOwner: true,
        environment: 'local',
        version: 'test',
        pending: 0,
        more: false,
        rows,
      },
    }),
  );
  const dialog = page.getByRole('dialog');
  for (const row of rows) {
    await page.goto(`/admin/audit/?detail=${row.id}`);
    await expect(dialog).toBeVisible();
    const label = dialog.getByText('Причина', { exact: true });
    if (row.kind === 'revealEmail') {
      await expect(label).toHaveCount(0);
      await expect(dialog).not.toContainText('Не указана');
    } else {
      await expect(label).toBeVisible();
      await expect(dialog).toContainText(row.reason ?? 'Не указана');
    }
  }
});

test('карточка аккаунта: списание, явный выбор книг и защита администратора', async ({
  page,
  isMobile,
}) => {
  await mockAuthoring(page);
  if (isMobile)
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  const id = crypto.randomUUID();
  let actorOwner = true;
  const subject = {
    id,
    createdAt: new Date().toISOString(),
    available: 7,
    reserved: 0,
    status: 'active',
    revision: 1,
    privacy: false,
    bookCount: 5,
    publicBooks: 2,
  };
  await page.route('**/api/authoring/console/', (route) => {
    const { account } = route.request().postDataJSON();
    return route.fulfill({
      json: {
        actor: accountSession.account.id,
        actorOwner,
        environment: 'local',
        version: 'test',
        pending: 0,
        more: false,
        rows: account
          ? []
          : [
              subject,
              { ...subject, id: accountSession.account.id, owner: true },
            ],
        subject: account
          ? {
              ...subject,
              id: account,
              owner: account === accountSession.account.id,
            }
          : undefined,
      },
    });
  });
  const button = (name: string) =>
    page.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  await page.goto('/admin/users/');
  const ownerLink = page.getByRole('link', { name: /Управление.*Владелец/ });
  await expect(ownerLink).toBeVisible();
  const fragments = () =>
    ownerLink.evaluate((link) => link.getClientRects().length);
  expect(await fragments()).toBe(1);
  if (!isMobile) {
    await ownerLink.hover();
    expect(await fragments()).toBe(1);
  }
  await page.getByTitle(id, { exact: true }).click();
  await expect(button('Начислить главы')).toBeVisible();
  await expect(button('Назначить администратором')).toBeVisible();
  await button('Списать главы').click();
  const reason = dialog.getByLabel('Причина (необязательно)');
  await expect(reason).toHaveAttribute('maxlength', '120');
  for (const amount of ['-2', '0', '8', '1.5']) {
    await dialog.getByRole('spinbutton').fill(amount);
    await expect(button('Подтвердить')).toBeDisabled();
  }
  await button('−5').click();
  await expect(dialog).toContainText('7 → 2');
  await expect(button('Подтвердить')).toBeEnabled();
  for (const text of ['   ', 'Я', 'Корректировка']) {
    await reason.fill(text);
    await expect(button('Подтвердить')).toBeEnabled();
  }
  await page.keyboard.press('Escape');
  await button('Обратимое удаление').click();
  await expect(reason).toHaveValue('');
  await expect(
    dialog.getByRole('button', { name: 'Обратимое удаление' }),
  ).toBeDisabled();
  await dialog.getByRole('radio', { name: /скрыть/ }).check();
  await expect(
    dialog.getByRole('button', { name: 'Обратимое удаление' }),
  ).toBeEnabled();
  await button('Отмена').click();
  await button('Окончательное удаление').click();
  await expect(reason).toHaveValue('');
  await dialog.getByLabel(/Введите УДАЛИТЬ/).fill('УДАЛИТЬ');
  await expect(button('Удалить навсегда')).toBeDisabled();
  await dialog.getByRole('radio', { name: /удалить все книги/ }).check();
  await expect(button('Удалить навсегда')).toBeEnabled();
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await button('Отмена').click();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.goto(`/admin/users/${accountSession.account.id}/`);
  await expect(page.getByText('Ваш аккаунт', { exact: true })).toBeVisible();
  await expect(button('Начислить главы')).toBeVisible();
  await expect(button('Заблокировать аккаунт')).toHaveCount(0);
  await expect(button('Окончательное удаление')).toHaveCount(0);
  await button('Завершить все сессии').click();
  await expect(dialog).toContainText('включая текущий');
  await button('Отмена').click();
  Object.assign(subject, {
    status: 'blocked',
    blockedAt: new Date().toISOString(),
    reason: null,
  });
  await page.goto(`/admin/users/${id}/`);
  await expect(page.getByText(/Причина не указана/)).toBeVisible();
  actorOwner = false;
  const ownerId = crypto.randomUUID();
  await page.route('**/api/authoring/console/', (route) =>
    route.fulfill({
      json: {
        actor: accountSession.account.id,
        actorOwner,
        environment: 'local',
        version: 'test',
        pending: 0,
        more: false,
        rows: [],
        subject: { ...subject, id: ownerId, owner: true },
      },
    }),
  );
  await page.goto(`/admin/users/${ownerId}/`);
  await expect(page.getByText(/только владелец/)).toBeVisible();
  await expect(button('Начислить главы')).toHaveCount(0);
  await expect(button('Окончательное удаление')).toHaveCount(0);
});

test('просмотр книги сохраняет прокрутку таблицы и переносит длинное название', async ({
  page,
}) => {
  await mockAuthoring(page);
  const rows = Array.from({ length: 10 }, () => ({
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    title: 'Книга'.repeat(22),
    status: 'public',
    chapters: 12,
  }));
  await page.route('**/api/authoring/console/', (route) => {
    const { book } = route.request().postDataJSON();
    return route.fulfill({
      json: {
        actor: accountSession.account.id,
        environment: 'local',
        version: 'test',
        pending: 0,
        more: false,
        rows: book ? [] : rows,
        subject: rows.find((row) => row.id === book),
      },
    });
  });
  await page.goto('/admin/books/?sort=oldest');
  const button = page.getByRole('button', { name: 'Быстрый просмотр' }).last();
  await button.scrollIntoViewIfNeeded();
  const table = page.locator('table');
  const position = () =>
    table.evaluate((node) => node.parentElement?.scrollTop);
  const top = await position();
  const geometry = () =>
    button.evaluate((el) => {
      const box = el.closest('table')!.parentElement!;
      return [
        box.scrollTop,
        box.scrollHeight,
        box.clientHeight,
        el.getBoundingClientRect().top,
        document.activeElement?.tagName,
        document.activeElement === el,
      ];
    });
  const before = await geometry();
  await button.click();
  const panel = page.getByRole('dialog');
  await expect(
    panel.getByRole('heading', { name: rows[9].title }),
  ).toBeVisible();
  await expect(
    panel.getByRole('link', { name: 'Открыть карточку' }),
  ).toHaveAttribute('href', `/admin/books/${rows[9].id}/`);
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(/books\/\?sort=oldest$/);
  console.log('R5', before, await geometry());
  expect(await position()).toBe(top);
  await expect(button).toBeFocused();
});

test('быстрый просмотр: связанные записи, возврат к строке и отзыв доступа', async ({
  page,
  isMobile,
}) => {
  await mockAuthoring(page);
  const accountId = crypto.randomUUID(),
    bookId = crypto.randomUUID(),
    createdAt = new Date().toISOString();
  const row = {
    id: crypto.randomUUID(),
    createdAt,
    accountId,
    bookId,
    kind: 'continuation',
    status: 'succeeded',
    seconds: 14,
    late: false,
  };
  const base = {
    actor: accountSession.account.id,
    environment: 'local',
    version: 'test',
    pending: 0,
    more: false,
    rows: [row],
  };
  let response: 'failure' | 'success' | 'denied' = 'failure';
  await page.route('**/api/authoring/console/', (route) => {
    const { book, account } = route.request().postDataJSON();
    if (account === accountId) {
      if (response === 'failure')
        return route.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } });
      if (response === 'denied')
        return route.fulfill({ status: 403, json: { code: 'ACCESS_DENIED' } });
      return route.fulfill({
        json: {
          ...base,
          subject: {
            id: account,
            createdAt,
            available: 27,
            reserved: 2,
            privacy: true,
            status: 'active',
            revision: 4,
          },
        },
      });
    }
    if (book === bookId)
      return route.fulfill({
        json: {
          ...base,
          rows: [],
          subject: {
            id: book,
            createdAt,
            status: 'private',
            accountId,
            chapters: 9,
          },
        },
      });
    return route.fulfill({ json: base });
  });
  if (isMobile)
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
  await page.goto('/admin/generations/?status=succeeded');
  const trigger = page.getByRole('button', { name: 'Быстрый просмотр' });
  await trigger.click();
  const panel = page.getByRole('dialog', { name: 'Быстрый просмотр' });
  const user = panel.getByRole('link', { name: /Аккаунт/ });
  await user.click();
  await expect(panel.getByRole('alert')).toBeVisible();
  response = 'success';
  await panel.getByRole('button', { name: 'Обновить' }).click();
  await expect(panel.getByText('27', { exact: true })).toBeVisible();
  await expect(panel.getByText('Последние генерации')).toBeVisible();
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await panel.getByRole('button', { name: 'Назад' }).click();
  await panel.getByRole('link', { name: /Книга/ }).click();
  await expect(panel.getByText('Приватная')).toBeVisible();
  await expect(panel.getByText('Генераций пока нет')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(/generations\/\?status=succeeded$/);
  await expect(trigger).toBeFocused();
  if (!isMobile) {
    await page
      .getByRole('table')
      .getByRole('link', { name: accountId })
      .click();
    await expect(panel.getByText('Последние генерации')).toBeVisible();
    await expect(page).toHaveURL(/generations\/\?status=succeeded$/);
    await page.mouse.click(100, 100);
    await expect(panel).toHaveCount(0);
  }
  response = 'denied';
  await trigger.click();
  await user.click();
  await expect(page).toHaveURL('/');
  await expect(page.locator('table,[role=dialog]')).toHaveCount(0);
});

test('боковое меню админки прокручивается независимо от страницы', async ({
  page,
  isMobile,
}) => {
  await mockAuthoring(page);
  await page.route('**/api/authoring/console/', (route) =>
    route.fulfill({
      json: {
        actor: accountSession.account.id,
        actorOwner: true,
        environment: 'local',
        version: 'test',
        pending: 12345,
        rows: [],
        more: false,
      },
    }),
  );
  await page.setViewportSize(
    isMobile ? { width: 320, height: 480 } : { width: 1280, height: 480 },
  );
  await page.goto('/admin/users/');
  if (isMobile) await page.getByRole('button', { name: 'Навигация' }).click();
  const panel = page.getByRole(isMobile ? 'dialog' : 'complementary');
  const site = panel.getByRole('link', { name: 'На сайт' });
  await expect(site).toBeVisible();
  const top = await page.evaluate(() => scrollY);
  for (const size of isMobile
    ? [
        { width: 320, height: 480 },
        { width: 740, height: 360 },
        { width: 390, height: 900 },
      ]
    : [{ width: 1280, height: 480 }]) {
    await page.setViewportSize(size);
    await site.scrollIntoViewIfNeeded();
    await expect(site).toBeInViewport({ ratio: 1 });
    await expect
      .poll(() =>
        panel.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          return [
            rect.left,
            rect.top,
            rect.bottom,
            el.scrollWidth - el.clientWidth,
          ];
        }),
      )
      .toEqual([0, 0, size.height, 0]);
    await expect(page.evaluate(() => scrollY)).resolves.toBe(top);
    if (isMobile)
      await expect(
        panel.getByRole('button', { name: 'Закрыть' }),
      ).toBeInViewport({ ratio: 1 });
  }
});

test('переход сохраняет оболочку, отменяет устаревший запрос и закрывает доступ при 403', async ({
  page,
  isMobile,
}) => {
  await mockAuthoring(page);
  let sessions = 0;
  await page.route('**/api/authoring/session/', (route) => {
    sessions++;
    return route.fulfill({ json: accountSession });
  });
  let release!: () => void;
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/authoring/console/', async (route) => {
    const { section, sort } = route.request().postDataJSON();
    if (section === 'books' || sort === 'oldest') await delayed;
    if (section === 'monitor')
      return route.fulfill({ status: 403, json: { code: 'ACCESS_DENIED' } });
    return route.fulfill({
      json: {
        actor: accountSession.account.id,
        environment: 'local',
        version: 'test',
        pending: 0,
        rows: [],
        more: false,
      },
    });
  });
  await page.goto('/admin/users/');
  await expect(page.getByRole('table')).toBeVisible();
  const count = sessions;
  const header = await page.locator('header').first().elementHandle();
  async function go(name: string) {
    if (isMobile) await page.getByRole('button', { name: 'Навигация' }).click();
    await page.getByRole('link', { name, exact: true }).click();
  }
  try {
    await page.getByRole('button', { name: 'Фильтры' }).click();
    await page.getByRole('combobox', { name: 'Сортировка' }).click();
    await page.getByRole('option', { name: 'Сначала старые' }).click();
    await expect(page.getByRole('progressbar')).toBeVisible();
    await expect(page.getByRole('table')).toBeVisible();
    await go('Книги');
    await expect(page.getByRole('heading', { name: 'Книги' })).toBeVisible();
    await expect(page.getByRole('progressbar')).toBeVisible();
    expect(await header?.evaluate((node) => node.isConnected)).toBe(true);
    await expect(page.getByRole('table')).toHaveCount(0);
    await go('Пользователи');
    await expect(page.getByRole('table')).toBeVisible();
  } finally {
    release();
  }
  await expect(page.getByRole('progressbar')).toHaveCount(0);
  expect(sessions).toBe(count);
  await go('Мониторинг');
  await expect(page).toHaveURL('/');
  await expect(page.locator('aside,table')).toHaveCount(0);
});

test('смена заявки сбрасывает ввод, одобрение обновляет очередь', async ({
  page,
}) => {
  await mockAuthoring(page);
  const first = {
    id: crypto.randomUUID(),
    revision: 1,
    status: 'pending',
    text: 'Ветер',
    proposalKind: 'tag',
  };
  const second = {
    ...first,
    id: crypto.randomUUID(),
    revision: 4,
    text: 'Море',
    proposalKind: 'fandom',
  };
  let proposals = [first, second];
  await page.route('**/api/authoring/dictionary-page/', (route) => {
    const { proposalKind, section } = route.request().postDataJSON();
    return route.fulfill({
      json: {
        accountId: accountSession.account.id,
        proposals:
          section === 'pending'
            ? proposals.filter(
                (p) => !proposalKind || p.proposalKind === proposalKind,
              )
            : [],
        counts: { tag: 1, fandom: proposals.length - 1 },
        entries: [],
        more: false,
      },
    });
  });
  await page.route('**/api/authoring/dictionary-change/', (route) => {
    const command = adminCommandSchema.parse(route.request().postDataJSON());
    expect(command).toMatchObject({
      action: 'approve',
      id: second.id,
      revision: 4,
      name: 'Море',
      translations: { en: 'Sea' },
      aliases: [],
    });
    expect(route.request().headers()['x-csrf-token']).toBe(
      accountSession.csrfToken,
    );
    proposals = [first];
    return route.fulfill({
      json: { requestKey: command.requestKey, revision: 5 },
    });
  });
  await page.route('**/api/authoring/console/', (route) =>
    route.fulfill({
      json: {
        actor: accountSession.account.id,
        environment: 'local',
        version: 'test',
        pending: proposals.length,
        rows: [],
        more: false,
      },
    }),
  );
  await page.goto('/admin/dictionary/');
  const name = page.getByLabel('Основное название');
  const translation = page.getByLabel('Английский', { exact: true });
  await expect(name).toHaveValue('Ветер');
  await translation.fill('Wind');
  const filters = page.getByRole('group', { name: 'Тип заявки' });
  await filters
    .getByRole('button', { name: 'Фандомы · 1', exact: true })
    .click();
  await expect(name).toHaveValue('Море');
  await expect(page.getByText('Возможные совпадения')).toBeVisible();
  await expect(page.getByRole('button', { name: /Ветер/ })).toHaveCount(0);
  await expect(translation).toHaveValue('');
  await translation.fill('Sea');
  await page.getByRole('button', { name: 'Одобрить' }).click();
  await expect(page.getByText('Изменения сохранены.')).toBeVisible();
  await filters.getByRole('button', { name: 'Все · 1' }).click();
  await expect(name).toHaveValue('Ветер');
  await expect(page.getByRole('button', { name: 'Заявки · 1' })).toBeVisible();
});
