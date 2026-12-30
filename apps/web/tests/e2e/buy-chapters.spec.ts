import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import type { StoreResult } from '@fanfy/api-contracts/admin';

test('после отказа кода виден источник скидки, короткие суммы помещаются рядом с подписями', async ({
  page,
}) => {
  const id = randomUUID();
  const quote = {
    id: randomUUID(),
    chapters: 5,
    bonus: 0,
    price: '9900',
    discount: '1485',
    total: '8415',
    codeStatus: 'unavailable' as const,
    offers: [
      {
        id: randomUUID(),
        titles: { ru: 'Старт' },
        banner: {},
        kind: 'discount' as const,
        audience: 'first' as const,
        value: 15,
        countdown: false,
        ends: null,
        tone: 'neutral' as const,
      },
    ],
  };
  const result = {
    revision: 1,
    currency: 'RUB',
    precision: 2,
    free: null,
    packages: [quote],
  };
  const store: StoreResult = {
    ...result,
    account: { id, balance: 0, privateStories: false },
    simulation: true,
    currencies: ['RUB'],
    packages: [
      { ...quote, titles: { ru: 'Пролог' }, image: null, recommended: false },
    ],
  };
  await page.setViewportSize({ width: 320, height: 640 });
  await page.route('**/api/authoring/session/**', (r) =>
    r.fulfill({
      json: {
        account: { id },
        csrfToken: 'A'.repeat(43),
        expiresAt: '2099-01-01T10:00:00Z',
      },
    }),
  );
  await page.route('**/api/authoring/store/**', (r) =>
    r.fulfill({ json: store }),
  );
  await page.route('**/api/authoring/quote/**', (r) =>
    r.fulfill({ json: result }),
  );
  await page.goto('/buy-chapters/');
  const catalog = page.locator('#packs');
  await catalog.locator('summary').click();
  await catalog.getByPlaceholder('Промокод').fill('NOPE');
  await catalog.getByPlaceholder('Промокод').press('Enter');
  await expect(catalog.getByText(/недоступен/i)).toBeVisible();
  await catalog.locator('article button').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Скидка за первую покупку')).toBeVisible();
  await expect(dialog).not.toContainText('NOPE');
  await expect(
    dialog.getByRole('button', { name: /Оплатить 84,15/ }),
  ).toBeEnabled();
  const row = dialog.locator('dt').first();
  const stacked = () =>
    row.evaluate(
      (el) =>
        el.nextElementSibling!.getBoundingClientRect().top >=
        el.getBoundingClientRect().bottom,
    );
  expect(await stacked()).toBe(false);
  await page.addStyleTag({ content: 'html{font-size:200%}' });
  expect(await stacked()).toBe(true);
});

test('при медленной загрузке витрины виден только заголовок без служебного текста', async ({
  page,
}) => {
  await page.route('**/api/authoring/store/**', () => {});
  const request = page.waitForRequest('**/api/authoring/store/**');
  await page.goto('/buy-chapters/');
  await request;
  const main = page.getByRole('main');
  await expect(main.locator('section[aria-busy="true"]')).toBeVisible();
  await expect(
    main.getByRole('heading', { name: 'Купить главы' }),
  ).toBeVisible();
  await expect(main).not.toContainText('Проверяем предложения');
  await expect(main.getByRole('status')).toHaveCSS('width', '1px');
});

test('закрытая витрина, ошибка сервера и повторная загрузка с повреждённой обложкой', async ({
  page,
}) => {
  const url = '**/api/authoring/store/**';
  let status = 403;
  await page.route(url, (route) =>
    route.fulfill({
      status,
      json:
        status === 200
          ? ({
              account: null,
              simulation: false,
              currency: 'EUR',
              currencies: ['EUR'],
              precision: 2,
              revision: 1,
              free: null,
              packages: [null, 'AQID'].map((image, i) => ({
                id: randomUUID(),
                titles: { ru: 'ДлинноеНазвание'.repeat(5) },
                image,
                recommended: false,
                chapters: i + 1,
                bonus: 0,
                offers: [],
                codeStatus: 'unavailable' as const,
                price: '9900',
                total: '9900',
                discount: '0',
              })),
            } satisfies StoreResult)
          : {},
    }),
  );
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/buy-chapters/');
  const alert = page.locator('main [role="alert"]');
  await expect(alert).toBeVisible();
  await expect(alert.getByRole('button')).toHaveCount(0);
  status = 503;
  await page.reload();
  const retry = alert.getByRole('button');
  await expect(retry).toBeVisible();
  status = 200;
  await retry.click();
  await expect(alert).toHaveCount(0);
  await page.addStyleTag({ content: 'html { font-size: 200% }' });
  const cards = page.locator('#packs article');
  await expect(cards).toHaveCount(2);
  await expect(cards.locator('img')).toHaveCount(0);
  await expect(cards.locator('svg')).toHaveCount(2);
  await expect(cards.getByRole('button')).toHaveCount(2);
  expect((await cards.first().boundingBox())?.width).toBeGreaterThan(240);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  const links = page.locator('header nav a:visible');
  await expect(links).toHaveCount(0);
  await page.getByRole('button', { name: 'Основная навигация' }).click();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 568 });
    await expect(links).toHaveText(['Главная', 'Библиотека', 'Создать']);
    await expect(page.locator('header nav a[href="/my-stories/"]')).toHaveCount(
      0,
    );
    expect(
      await links.evaluateAll((items) =>
        items.every((link) => link.scrollWidth <= link.clientWidth + 1),
      ),
    ).toBe(true);
  }
});

test('применённый код сворачивается, закрытие оформления не выделяет пакет', async ({
  page,
  isMobile,
}) => {
  const id = randomUUID();
  const pack = {
    id: randomUUID(),
    titles: { ru: 'Пролог' },
    image: null,
    recommended: false,
    chapters: 5,
    bonus: 0,
    offers: [],
    codeStatus: 'unavailable' as const,
    price: '9900',
    total: '9900',
    discount: '0',
  };
  const store: StoreResult = {
    account: { id, balance: 0, privateStories: false },
    simulation: true,
    currency: 'RUB',
    currencies: ['RUB'],
    precision: 2,
    revision: 1,
    free: null,
    packages: [pack],
  };
  await page.route('**/api/authoring/session/**', (r) =>
    r.fulfill({
      json: {
        account: { id },
        csrfToken: 'A'.repeat(43),
        expiresAt: '2099-01-01T10:00:00Z',
      },
    }),
  );
  await page.route('**/api/authoring/store/**', (r) =>
    r.fulfill({ json: store }),
  );
  await page.route('**/api/authoring/test-payment/**', (r) =>
    r.fulfill({ json: { order: null } }),
  );
  await page.route('**/api/authoring/quote/**', (r) =>
    r.fulfill({
      json: {
        revision: 1,
        currency: 'RUB',
        precision: 2,
        free: null,
        packages: [
          {
            id: pack.id,
            chapters: 5,
            bonus: 0,
            price: '9900',
            discount: '2475',
            total: '7425',
            codeStatus: 'applied',
            offers: [
              {
                id: randomUUID(),
                titles: { ru: 'Скидка' },
                banner: {},
                kind: 'discount',
                value: 25,
                viaCode: true,
                countdown: false,
                ends: null,
                tone: 'neutral',
              },
            ],
          },
        ],
      },
    }),
  );
  await page.goto('/buy-chapters/');
  await page.locator('article button').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('Есть промокод?').click();
  const field = dialog.getByRole('textbox', { name: 'Промокод' });
  const catalog = page
    .locator('main details')
    .filter({ has: page.locator('input[placeholder="Промокод"]') });
  await expect(catalog).toHaveJSProperty('open', false);
  const submit = dialog.getByRole('button', { name: 'Применить' });
  await expect(submit).toBeDisabled();
  const invalid = dialog.getByText(/От 3 до 40 символов/);
  const quotes: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/authoring/quote/')) quotes.push(r.url());
  });
  for (const value of ['D', 'ФАН25', 'FAN 25', 'FAN25!', 'A'.repeat(41)]) {
    await field.fill(value);
    await expect(invalid).toHaveCount(0);
    await expect(submit).toBeEnabled();
    if (value === 'D') await field.press('Enter');
    else if (isMobile) await submit.tap();
    else await submit.click();
    await expect(invalid).toBeVisible();
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(value);
  }
  expect(quotes).toEqual([]);
  await field.fill('DRAFT');
  await expect(invalid).toHaveCount(0);
  await page.route('**/api/authoring/quote/**', (r) => r.abort(), { times: 1 });
  await dialog.getByRole('button', { name: 'Применить' }).click();
  await expect(dialog).toContainText('Не удалось проверить промокод');
  await expect(field).toHaveValue('DRAFT');
  await expect(page.locator('#packs article')).toHaveCount(1);
  await expect(dialog).not.toContainText(
    'Изменения в поле промокода не учтены',
  );
  await expect(dialog.getByRole('button', { name: /Оплатить/ })).toBeDisabled();
  await expect(catalog.locator('input')).toHaveValue('');
  await expect(catalog).toHaveJSProperty('open', false);
  const rejectNext = () =>
    page.route(
      '**/api/authoring/quote/**',
      (route) =>
        route.fulfill({
          json: {
            revision: 1,
            currency: 'RUB',
            precision: 2,
            free: null,
            packages: [
              {
                id: pack.id,
                chapters: 5,
                bonus: 0,
                price: '9900',
                discount: '0',
                total: '9900',
                codeStatus: 'unavailable',
                offers: [],
              },
            ],
          },
        }),
      { times: 1 },
    );
  await rejectNext();
  await dialog.getByRole('button', { name: 'Применить' }).click();
  await expect(dialog.getByText(/недоступен/i)).toBeVisible();
  await dialog.getByText('Есть промокод?').click();
  await expect(field).toBeHidden();
  await expect(dialog.getByRole('button', { name: /Оплатить/ })).toBeDisabled();
  await expect(dialog.getByText(/Исправь или убери/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Убрать код' }).click();
  await expect(dialog.getByRole('button', { name: /Оплатить/ })).toBeEnabled();
  await expect(catalog).toHaveJSProperty('open', false);
  await expect(catalog.locator('input')).toHaveValue('');
  await page.keyboard.press('Escape');
  await catalog.locator('summary').click();
  await catalog.locator('input').fill('O');
  await expect(catalog).not.toContainText('От 3 до 40 символов');
  await catalog.locator('input').fill('OTHER');
  await page.locator('article button').click();
  await expect(field).toBeHidden();
  await expect(
    dialog.getByRole('button', { name: /Оплатить 99,00/ }),
  ).toBeEnabled();
  await dialog.getByText('Есть промокод?').click();
  await expect(field).toHaveValue('');
  await field.fill('fan25');
  await expect(catalog.locator('input')).toHaveValue('OTHER');
  await dialog.getByRole('button', { name: 'Применить' }).click();
  const promo = dialog.locator('summary').filter({ hasText: 'FAN25' });
  await expect(promo).toContainText('FAN25 · −25%');
  await expect(field).toBeHidden();
  await expect(
    dialog.getByRole('button', { name: /Оплатить 74,25/ }),
  ).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(catalog.locator('summary')).toContainText('FAN25 · −25%');
  await expect(page.getByText(/Твой выбор|Цена снизилась/)).toHaveCount(0);
  await expect(page.locator('article [aria-current]')).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Промокод' })).toBeHidden();
  await page.locator('article button').click();
  await promo.click();
  await field.fill('BAD999');
  await rejectNext();
  await field.press('Enter');
  await expect(dialog.getByText(/недоступен/i)).toBeVisible();
  await expect(field).toBeFocused();
  await expect(dialog.getByText('В расчёте учтён FAN25.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Вернуть FAN25' }).click();
  await expect(promo).toBeFocused();
  await expect(
    dialog.getByRole('button', { name: /Оплатить 74,25/ }),
  ).toBeEnabled();
  await promo.click();
  await dialog.getByRole('button', { name: 'Убрать код' }).click();
  await expect(dialog.getByText('Есть промокод?')).toBeFocused();
  await expect(
    dialog.getByRole('button', { name: /Оплатить 99,00/ }),
  ).toBeEnabled();
  await page.setViewportSize({ width: 640, height: 450 });
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: /Оплатить/ })).toBeFocused();
  await page.keyboard.press('Tab');
  const result = dialog.getByText('Результат тестовой оплаты');
  await expect(result).toBeFocused();
  await expect
    .poll(() => result.evaluate((el) => el.getBoundingClientRect().bottom))
    .toBeLessThan(447);
  await expect(dialog.getByText(/Деньги не списываются/)).toBeInViewport({
    ratio: 1,
  });
  await page.setViewportSize({ width: 320, height: 568 });
  const action = page.locator('#packs article button');
  const normal = await action.evaluate((el) =>
    parseFloat(getComputedStyle(el).fontSize),
  );
  await page.addStyleTag({ content: 'html { font-size: 200% }' });
  expect(
    await action.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)),
  ).toBeGreaterThanOrEqual(normal * 2);
  expect(
    await dialog
      .locator('dd')
      .last()
      .evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getClientRects().length;
      }),
  ).toBe(1);
  const heading = dialog.locator('h3');
  await expect(heading).toContainText('Пролог');
  expect((await heading.boundingBox())?.width).toBeGreaterThan(180);
  await page.route(
    '**/api/authoring/test-payment/**',
    (route) =>
      route.fulfill({
        json: {
          order: {
            id: randomUUID(),
            createdAt: new Date().toISOString(),
            settledAt: new Date().toISOString(),
            status: 'cancelled',
            title: pack.titles.ru,
            chapters: pack.chapters,
            bonus: 0,
            currency: store.currency,
            precision: store.precision,
            price: pack.price,
            discount: '0',
            total: pack.price,
          },
        },
      }),
    { times: 1 },
  );
  await dialog.getByText('Результат тестовой оплаты').click();
  await dialog.getByRole('button', { name: 'Отменить заказ' }).click();
  await expect(dialog).toContainText('Главы не начислены.');
  await expect(dialog).not.toContainText('Промокод не потрачен');
  await page.keyboard.press('Escape');
  await catalog.locator('summary').click();
  await page.route(
    '**/api/authoring/quote/**',
    (r) =>
      r.fulfill({
        json: {
          revision: 1,
          currency: 'RUB',
          precision: 2,
          free: 3,
          packages: [
            {
              id: pack.id,
              chapters: 5,
              bonus: 0,
              price: '9900',
              discount: '0',
              total: '9900',
              codeStatus: 'unavailable',
              offers: [],
            },
          ],
        },
      }),
    { times: 1 },
  );
  await catalog.locator('input').fill('GIFT');
  const apply = catalog.getByRole('button', { name: 'Применить' });
  await apply.click();
  const claim = catalog.getByRole('button', { name: 'Получить 3 главы' });
  await expect(claim).toBeVisible();
  await expect(apply).toBeHidden();
  await catalog.locator('input').press('Enter');
  await expect(claim).toBeVisible();
  await page.route('**/api/authoring/quote/**', (r) => r.abort(), { times: 1 });
  await catalog.locator('input').fill('FAN25');
  await expect(claim).toBeHidden();
  await apply.click();
  await expect(catalog).toContainText('Не удалось проверить промокод');
  await expect(catalog).not.toContainText('Показан результат для GIFT');
  await expect(catalog.locator('input')).toHaveValue('FAN25');
  await apply.click();
  await expect(catalog.locator('summary')).toContainText('FAN25 · −25%');
  await catalog.locator('summary').click();
  await catalog.locator('input').fill('BAD999');
  await rejectNext();
  await apply.click();
  await expect(catalog.getByText(/недоступен/i)).toBeVisible();
  await expect(catalog.locator('input')).toBeFocused();
  await expect(catalog).not.toContainText('ещё не проверен');
  await expect(catalog.getByText('В расчёте учтён FAN25.')).toBeVisible();
  await page.addStyleTag({ content: 'html{font-size:200%}' });
  await expect(catalog.locator('input')).toHaveCSS(
    'font-size',
    isMobile ? '32px' : '28px',
  );
  await expect(page.locator('#faq button').first()).toHaveCSS(
    'font-size',
    '32px',
  );
});

test('новая цена требует подтверждения, после потери ответа и перезагрузки нет возврата к заказу', async ({
  page,
  isMobile,
}) => {
  const id = randomUUID();
  const store: StoreResult = {
    account: { id, balance: 0, privateStories: false },
    simulation: true,
    currency: 'RUB',
    currencies: ['RUB'],
    precision: 2,
    revision: 1,
    free: null,
    packages: ['Пролог', 'Сага'].map((ru, i) => ({
      id: randomUUID(),
      titles: { ru },
      image: null,
      recommended: false,
      chapters: i ? 80 : 5,
      bonus: 0,
      offers: [],
      codeStatus: 'unavailable',
      price: i ? '9'.repeat(18) : '9900',
      total: i ? '9'.repeat(18) : '9900',
      discount: '0',
    })),
  };
  await page.setViewportSize(
    isMobile ? { width: 320, height: 568 } : { width: 1366, height: 768 },
  );
  await page.route('**/api/authoring/session/**', (r) =>
    r.fulfill({
      json: {
        account: { id },
        csrfToken: 'A'.repeat(43),
        expiresAt: '2099-01-01T10:00:00Z',
      },
    }),
  );
  await page.route('**/api/authoring/store/**', (r) =>
    r.fulfill({ json: store }),
  );
  const actions: string[] = [];
  await page.route('**/api/authoring/test-payment/**', (r) => {
    const body = r.request().postDataJSON();
    actions.push(body.action);
    if (body.action === 'status') return r.fulfill({ json: { order: null } });
    if (body.price === '9900') {
      store.revision++;
      store.packages[0].price = store.packages[0].total = '12000';
      return r.fulfill({ status: 409, json: {} });
    }
    return r.abort();
  });
  await page.goto('/buy-chapters/');
  const dialog = page.getByRole('dialog');
  const saga = page.locator('article button').last();
  await saga.click();
  await expect(dialog.locator('dd')).toHaveCount(2);
  for (const amount of [saga, dialog.locator('dd').last()]) {
    expect(
      await amount.evaluate((el) => {
        const text = el.firstChild!;
        const start = text.textContent!.indexOf('999,99');
        const range = document.createRange();
        range.setStart(text, start);
        range.setEnd(text, start + 6);
        return (
          range.getClientRects().length === 1 &&
          el.scrollWidth <= el.clientWidth
        );
      }),
    ).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: /Купить за.*Пролог/ }).click();
  await expect(dialog).not.toContainText(/Скидка|Бонусные главы/);
  expect(actions).toEqual([]);
  await dialog.getByRole('button', { name: /Оплатить 99,00/ }).click();
  await expect(dialog).toContainText(/Цена выросла.*99,00.*120,00/);
  expect(actions).toEqual(['create']);
  await page.context().setOffline(true);
  await dialog.getByRole('button', { name: /Оплатить 120,00/ }).click();
  await expect(dialog).toContainText('Запрос на оплату не отправлен');
  await page.context().setOffline(false);
  await dialog.getByRole('button', { name: /Оплатить 120,00/ }).click();
  await expect(dialog).toContainText('Ответ не получен');
  await dialog.getByText('Проверить статус').click();
  await expect(dialog).toContainText('Заказ пока не найден');
  await expect(dialog.getByRole('button', { name: /Оплатить/ })).toHaveCount(0);
  await page.reload();
  await expect(saga).toBeEnabled();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByText(/Вернуться к заказу|Продолжить заказ/),
  ).toHaveCount(0);
  await saga.click();
  await expect(dialog).toContainText('Сага');
  await expect(dialog).not.toContainText('Пролог');
  expect(actions).toEqual(['create', 'create', 'status']);
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
});

test('при уменьшении высоты окна поле кода различимо и фокус доходит до FAQ над навигацией', async ({
  page,
  isMobile,
}) => {
  await page.emulateMedia({ colorScheme: isMobile ? 'dark' : 'light' });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.route('**/api/authoring/store/**', (route) =>
    route.fulfill({
      json: {
        revision: 1,
        account: null,
        currency: 'RUB',
        currencies: ['RUB'],
        precision: 2,
        free: null,
        packages: [5, 20, 40, 80].map((chapters) => ({
          id: randomUUID(),
          chapters,
          price: '9900',
          total: '9900',
          discount: '0',
          bonus: 0,
          offers: [],
          codeStatus: 'unavailable' as const,
          titles: {},
          image: null,
          recommended: false,
        })),
      } satisfies StoreResult,
    }),
  );
  await page.goto('/buy-chapters/');
  await page.getByText('Есть промокод?').press('Enter');
  const field = page.getByRole('textbox', { name: 'Промокод' });
  const contrast = await field.evaluate((input) => {
    const style = getComputedStyle(input);
    function luminance(color: string) {
      return Array.from(
        color.matchAll(/\d+/g),
        (match) => Number(match[0]) / 255,
      ).reduce(
        (sum, c, i) =>
          sum +
          [0.2126, 0.7152, 0.0722][i] *
            (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4),
        0.05,
      );
    }
    const a = luminance(style.borderTopColor),
      b = luminance(style.backgroundColor);
    return Math.max(a, b) / Math.min(a, b);
  });
  expect(contrast).toBeGreaterThanOrEqual(3);
  await field.focus();
  await page.setViewportSize({ width: 375, height: 480 });
  await field.fill('FAN25');
  const last = page.locator('#faq button').last();
  for (let i = 0; i < 16; i++) {
    await page.keyboard.press('Tab');
    const focused = page.locator(':focus');
    await expect(focused).toBeInViewport({ ratio: 1 });
    expect(
      await focused.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return el.contains(
          document.elementFromPoint(rect.x + rect.width / 2, rect.bottom - 2),
        );
      }),
    ).toBe(true);
    if (await last.evaluate((el) => el === document.activeElement)) break;
  }
  await expect(last).toBeFocused();
});

test('витрина центрирует неполные ряды и сохраняет ширину карточек последнего ряда', async ({
  page,
  isMobile,
}) => {
  const width = isMobile ? 375 : 1366;
  const height = isMobile ? 812 : 768;
  await page.setViewportSize({ width, height });
  const columns = isMobile ? 2 : 4;
  let count = 4;
  await page.route('**/api/authoring/store/**', (route) => {
    const store: StoreResult = {
      revision: 1,
      currency: 'RUB',
      precision: 2,
      free: null,
      currencies: ['RUB'],
      account: null,
      packages: Array.from({ length: count }, (_, i) => ({
        id: randomUUID(),
        chapters: 5 + i,
        price: '9900',
        total: '9900',
        discount: '0',
        bonus: 0,
        offers: [],
        codeStatus: 'unavailable',
        titles: { ru: i === 6 ? 'Я'.repeat(80) : `Пакет ${i + 1}` },
        image: null,
        recommended: i === 2,
      })),
    };
    return route.fulfill({ json: store });
  });
  for (count of [4, 1, 2, 3, 5, 6, 7]) {
    await page.goto('/buy-chapters/');
    const cards = page.locator('#packs article');
    await expect(cards).toHaveCount(count);
    await page.evaluate(() => document.fonts.ready);
    const boxes = await cards.evaluateAll((items) =>
      items.map((item) => item.getBoundingClientRect().toJSON()),
    );
    for (let i = 0; i < count; i += columns) {
      const last = boxes[Math.min(i + columns, count) - 1];
      expect(last.top).toBe(boxes[i].top);
      expect(Math.abs(boxes[i].left + last.right - width)).toBeLessThan(1);
      expect(last.width).toBeCloseTo(boxes[0].width, 0);
    }
    if (count === 1) expect(boxes[0].width).toBe(isMobile ? 280 : 340);
    if (count === 4) {
      await expect(cards.nth(columns - 1).getByRole('button')).toBeInViewport({
        ratio: 1,
      });
      if (isMobile) await expect(cards.nth(2)).toBeInViewport();
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
});
