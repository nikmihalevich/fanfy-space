import { expect, test } from '@playwright/test';
import { defaults, emptyData, starters } from '@fanfy/api-contracts/admin';
import { accountSession, mockAuthoring } from '../fixtures/authoring';

test('лимит главы: авторасчёт, ручное значение и допуск без запуска', async ({
  page,
}) => {
  await mockAuthoring(page);
  const model = crypto.randomUUID();
  const call = {
    id: crypto.randomUUID(),
    modelId: model,
    provider: 'openrouter',
    status: 'failed',
    createdAt: new Date().toISOString(),
    error: 'Ответ обрезан.',
    finish: 'length',
    ms: 500,
    input: 100,
    output: 1024,
    actual: '0.001',
    ceiling: '0.01',
    result: 'Видимый фрагмент',
    test: {
      scenario: 'first_chapter',
      config: defaults('first_chapter', model),
      data: emptyData,
      prompt: starters.first_chapter,
    },
  };
  await page.route('**/api/authoring/console/', (route) =>
    route.fulfill({
      json: {
        actor: accountSession.account.id,
        actorOwner: true,
        environment: 'local',
        version: 'test',
        pending: 0,
        more: false,
        rows: [],
        studio: {
          revision: 1,
          paused: false,
          encrypted: true,
          tested: false,
          models: [],
          providers: [],
          calls: [call],
        },
      },
    }),
  );
  let changes = 0;
  await page.route('**/api/authoring/console-change/', (route) => {
    changes++;
    return route.abort();
  });
  await page.goto('/admin/scenarios/?scenario=first_chapter');
  const dialog = page.getByRole('dialog', { name: 'Первая глава' });
  await dialog.getByLabel('Слов до').fill('2000');
  await expect(
    dialog.getByText('8 192 токенов', { exact: true }),
  ).toBeVisible();
  await dialog.getByLabel('Режим лимита ответа').click();
  await page.getByRole('option', { name: 'Вручную' }).click();
  await dialog.getByLabel('Лимит ответа', { exact: true }).fill('1024');
  await dialog.getByRole('button', { name: 'Применить 8 192 ток.' }).click();
  await expect(dialog.getByLabel('Лимит ответа', { exact: true })).toHaveValue(
    '8192',
  );
  await dialog.getByText('Расчёт и статистика').click();
  await expect(
    dialog.getByText(/Сопоставимых запросов пока нет/),
  ).toBeVisible();
  await page.goto('/admin/testing/');
  if (page.viewportSize()!.width < 1024)
    await page.getByRole('button', { name: 'Результат', exact: true }).click();
  await expect(page.getByText('Видимый фрагмент')).toBeVisible();
  await expect(page.getByText(/Фрагмент сохранён/)).toBeVisible();
  expect(changes).toBe(0);
});

test('Polza: пропуски не блокируют подключение, чистый каталог снимает предупреждение', async ({
  page,
}) => {
  await mockAuthoring(page);
  let revision = 1;
  await page.route('**/api/authoring/console/', (route) =>
    route.fulfill({
      json: {
        actor: accountSession.account.id,
        actorOwner: true,
        environment: 'local',
        version: 'test',
        pending: 0,
        more: false,
        rows: [],
        studio: {
          revision,
          paused: false,
          encrypted: true,
          tested: false,
          models: [],
          calls: [],
          books: [],
          providers: [
            {
              id: 'polza',
              suffix: 'demo',
              paused: false,
              removing: false,
              issue: null,
              balance: '10',
              synced: new Date().toISOString(),
              monthly: '10',
              single: '1',
              sandbox: '2',
              parallel: 2,
              background: 1,
              spent: '0',
              held: '0',
              unknown: '0',
              used: '0',
              testUsed: '0',
              percent: 0,
            },
          ],
        },
      },
    }),
  );
  await page.route('**/api/authoring/console-change/', (route) => {
    const { requestKey, command } = route.request().postDataJSON();
    expect(command).toEqual({ type: 'sync', provider: 'polza' });
    revision++;
    return route.fulfill({
      json: { requestKey, skippedModels: revision === 2 ? 4 : undefined },
    });
  });
  await page.goto('/admin/providers/');
  const sync = page.getByRole('button', {
    name: 'Обновить каталог',
    exact: true,
  });
  await sync.click();
  const warning = page.getByText(/Пропущено моделей: 4/);
  await expect(warning).toBeVisible();
  await expect(page.getByText('Подключён', { exact: true })).toBeVisible();
  await sync.click();
  await expect(warning).toHaveCount(0);
  await expect(page.getByText(/Каталог обновлён/)).toBeVisible();
});

test('песочница: на весь экран прокручивается только текст результата', async ({
  page,
}) => {
  await mockAuthoring(page);
  const modelId = crypto.randomUUID();
  const call = {
    id: crypto.randomUUID(),
    modelId,
    provider: 'openrouter',
    status: 'succeeded',
    createdAt: new Date().toISOString(),
    error: null,
    ms: 12,
    input: 100,
    output: 250,
    actual: '0.001',
    ceiling: '0.01',
    result: 'На берегу горел маяк.',
    test: {
      scenario: 'first_chapter',
      config: defaults('first_chapter', modelId),
      data: emptyData,
      prompt: starters.first_chapter,
    },
  };
  await page.route('**/api/authoring/console/', (route) =>
    route.fulfill({
      json: {
        actor: accountSession.account.id,
        actorOwner: true,
        environment: 'local',
        version: 'test',
        pending: 0,
        more: false,
        rows: [],
        studio: {
          revision: 1,
          paused: false,
          encrypted: true,
          tested: false,
          models: [],
          providers: [],
          calls: [call],
        },
      },
    }),
  );
  for (const long of [false, true]) {
    if (long) call.result = 'Маяк'.repeat(2500);
    await page.goto('/admin/testing/');
    if (page.viewportSize()!.width < 1024)
      await page
        .getByRole('button', { name: 'Результат', exact: true })
        .click();
    const trigger = page.getByRole('button', { name: 'Читать на весь экран' });
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: 'Результат' });
    await expect(dialog.getByRole('article')).toHaveText(call.result);
    await expect
      .poll(() =>
        dialog.evaluate((el) => {
          const viewport = el.parentElement!;
          return [viewport, el].map((node) => [
            node.scrollWidth - node.clientWidth,
            node.scrollHeight - node.clientHeight,
          ]);
        }),
      )
      .toEqual([
        [0, 0],
        [0, 0],
      ]);
    if (long) {
      const reader = dialog.getByRole('region', { name: 'Текст результата' });
      await reader.focus();
      await page.keyboard.press('End');
      await expect
        .poll(() => reader.evaluate((el) => el.scrollTop))
        .toBeGreaterThan(0);
      await expect(
        dialog.getByRole('button', { name: 'Закрыть' }),
      ).toBeInViewport();
    }
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
  }
});
