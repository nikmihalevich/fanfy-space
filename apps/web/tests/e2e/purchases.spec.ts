import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

async function buyer(page: Page) {
  const id = randomUUID();
  await page.route('**/api/authoring/session/**', (r) =>
    r.fulfill({
      json: {
        account: { id },
        csrfToken: 'A'.repeat(43),
        expiresAt: '2099-01-01T10:00:00Z',
      },
    }),
  );
  return { accountId: id, balance: 7, privateStories: false, nextCursor: null };
}

test('при сбое есть повтор, при отключении остаются история и баланс без покупки', async ({
  page,
}) => {
  const data = await buyer(page);
  let closed = false;
  await page.route('**/api/authoring/store/**', (r) =>
    closed
      ? r.fulfill({ status: 403, json: { error: { code: 'FORBIDDEN' } } })
      : r.abort(),
  );
  await page.route('**/api/authoring/orders/**', (r) =>
    r.fulfill({ json: { ...data, items: [] } }),
  );
  await page.route('**/api/authoring/sales-access/**', (r) =>
    r.fulfill({ json: { visible: false, canOrder: false } }),
  );
  await page.goto('/buy-chapters/');
  await expect(
    page.getByText('Не удалось загрузить предложения.'),
  ).toBeVisible();
  closed = true;
  await page.getByRole('button', { name: 'Попробовать снова' }).click();
  await expect(page.getByText('Продажи пока закрыты.')).toBeVisible();
  await page
    .getByRole('main')
    .getByRole('link', { name: 'Мои покупки' })
    .click();
  await expect(page.getByText('Доступно глав: 7')).toBeVisible();
  await expect(
    page.getByText(/Бесплатные начисления сюда не входят/),
  ).toBeVisible();
  await expect(
    page.getByRole('main').getByRole('link', { name: /Купить главы/ }),
  ).toHaveCount(0);
});

test('при открытых продажах из пустой истории можно купить главы', async ({
  page,
}) => {
  const data = await buyer(page);
  await page.route('**/api/authoring/orders/**', (r) =>
    r.fulfill({ json: { ...data, items: [] } }),
  );
  await page.route('**/api/authoring/sales-access/**', (r) =>
    r.fulfill({ json: { visible: true, canOrder: true } }),
  );
  await page.goto('/purchases/');
  await expect(page.getByText('Доступно глав: 7')).toBeVisible();
  await expect(
    page.getByRole('main').getByRole('link', { name: /Купить главы/ }),
  ).toHaveAttribute('href', '/buy-chapters/');
});

test('покупки в одну минуту различимы, номер копируется целиком, сумма и бонус помещаются', async ({
  page,
  isMobile,
  context,
}) => {
  await context.grantPermissions(['clipboard-write', 'clipboard-read']);
  await page.setViewportSize(
    isMobile ? { width: 320, height: 568 } : { width: 1366, height: 768 },
  );
  await page.emulateMedia({ colorScheme: isMobile ? 'dark' : 'light' });
  const data = await buyer(page);
  const items = Array(4)
    .fill('paid')
    .map((status, i) => ({
      id: randomUUID(),
      title: i === 3 ? 'А'.repeat(80) : 'Сага',
      createdAt: `2026-12-01T10:00:0${4 - i}Z`,
      settledAt: '2026-12-01T10:01:00Z',
      status,
      chapters: 80,
      bonus: 5,
      price: i === 1 ? '9900' : '999999999999999999',
      discount: i === 1 ? '2475' : '100',
      total: i === 1 ? '7425' : '999999999999999899',
      currency: 'RUB',
      precision: 2,
      test: true,

      offers: [
        { kind: 'bonus', titles: { ru: 'В подарок' }, code: 'MORE' },
        {
          kind: 'discount',
          titles: { ru: i ? 'Скидка 25%' : 'Зима' },
          code: i ? 'FAN25' : null,
        },
      ],
    }));
  await page.route('**/api/authoring/orders/**', (r) =>
    r.fulfill({ json: { ...data, items } }),
  );
  await page.goto('/purchases/');
  const main = page.getByRole('main');
  for (const item of items)
    await expect(main.getByText('#' + item.id.slice(0, 8))).toBeVisible();
  const first = main.locator('article').first();
  await first.locator('summary').click();
  await expect(first).toContainText('В подарок · MORE');
  await expect(first).toContainText('Скидка · Зима');
  const second = main.locator('article').nth(1);
  await second.locator('summary').click();
  await expect(second.locator('summary time')).toContainText(/GMT|UTC/);
  await expect(second.locator('dd').last()).toContainText(/GMT|UTC/);
  await expect(second.locator('dt').filter({ hasText: 'FAN25' })).toHaveText(
    'Скидка 25% · FAN25',
  );
  await expect(first).toContainText('−1,00');
  await first.getByRole('button', { name: 'Скопировать номер' }).click();
  await expect(first.getByRole('status')).toHaveText('Номер скопирован');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    items[0].id,
  );
  expect(await main.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await expect(main.getByText('Продолжить заказ')).toHaveCount(0);
  await expect(main.getByText('Проверить статус')).toHaveCount(0);
  if (isMobile) {
    await page.addStyleTag({ content: 'html{font-size:200%}' });
    const menu = page.getByRole('button', { name: 'Основная навигация' });
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await menu.click();
    await expect(
      page.getByRole('navigation', { name: 'Основная навигация' }),
    ).toBeVisible();
    await menu.click();
    await expect(first.getByText(items[0].id)).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320);
    await page.getByRole('button', { name: /язык/ }).click();
    await page.getByText('Português (Brasil)', { exact: true }).click();
    for (const width of [320, 360]) {
      await page.setViewportSize({ width, height: 640 });
      const amounts = second.locator('dd').filter({ hasText: 'RUB' });
      await expect(amounts).toHaveCount(3);
      expect(
        await amounts.evaluateAll((nodes) =>
          nodes.map((node) => {
            const range = document.createRange();
            range.selectNodeContents(node);
            return new Set(
              Array.from(range.getClientRects(), (rect) => rect.top),
            ).size;
          }),
        ),
      ).toEqual([1, 1, 1]);
    }
  }
});
