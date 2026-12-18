import { expect, test } from '@playwright/test';
import { story, summaries } from '../fixtures/stories';
import {
  catalogPattern,
  fulfillCatalog,
  mockAnonymousReading,
  publicCatalogResponse,
  publicId,
  publicStoryResponse,
} from '../fixtures/public-reading';
import {
  openLibraryFilters,
  chooseLibraryTags,
} from '../helpers/library-controls';

test.beforeEach(async ({ page }) => mockAnonymousReading(page));
const records = Array.from({ length: 26 }, (_, index) => ({
  ...summaries[0],
  id: index + 1,
  title: `Публичная книга ${index + 1}`,
  tags: index < 24 ? ['море'] : ['море', 'за страницей'],
}));

for (const home of [false, true]) {
  test(`возврат из книги: ${home ? 'главная' : 'вторая страница с фильтрами'} без повторной загрузки`, async ({
    page,
  }) => {
    let requests = 0;
    await page.route(catalogPattern, (route) => {
      requests++;
      return fulfillCatalog(route, records);
    });
    const book = records[home ? 5 : 19];
    await page.route(`**/api/stories/${publicId(book.id)}/`, (route) =>
      route.fulfill({
        json: publicStoryResponse({ ...story, id: book.id, title: book.title }),
      }),
    );
    await page.goto(home ? '/' : '/library/?search=книга&language=ru');
    if (!home) {
      await openLibraryFilters(page);
      await page.getByRole('button', { name: 'Показать ещё' }).click();
    }
    const link = page.getByRole('link', { name: book.title, exact: true });
    await link.evaluate((node) => node.scrollIntoView({ block: 'center' }));
    const y = await page.evaluate(() => window.scrollY);
    expect(y).toBeGreaterThan(0);
    const url = page.url();
    const before = requests;
    await link.click();
    const title = page.getByRole('heading', { level: 1, name: book.title });
    await expect(title).toBeVisible();
    await page.goBack();
    async function checkReturn() {
      await expect(page).toHaveURL(url);
      await expect(page.getByRole('article')).toHaveCount(home ? 6 : 24);
      await expect(link).toBeInViewport();
      if (!home) {
        await expect(page.getByRole('combobox', { name: 'Язык' })).toHaveText(
          'Русский',
        );
        await expect(page.getByRole('searchbox')).toHaveValue('книга');
      }
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y);
      expect(requests).toBe(before);
    }
    await checkReturn();
    await page.goForward();
    await expect(title).toBeVisible();
    if (home) await page.goBack();
    else {
      await page
        .getByRole('link', { name: 'Далее', exact: true })
        .first()
        .click();
      await expect(page).toHaveURL(/chapter=/);
      await page
        .getByRole('link', { name: 'К библиотеке', exact: true })
        .click();
    }
    await checkReturn();
  });
}

test('одинаковые адреса в истории сохраняют собственную глубину и прокрутку', async ({
  page,
}) => {
  let requests = 0;
  await page.route(catalogPattern, (route) => {
    requests++;
    return fulfillCatalog(route, records);
  });
  await page.goto('/library/');
  const cards = page.getByRole('article');
  await page.getByRole('button', { name: 'Показать ещё' }).click();
  await expect(cards).toHaveCount(24);
  const tag = cards.nth(19).getByRole('link', { name: 'море' });
  await tag.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  const y = await page.evaluate(() => window.scrollY);
  await tag.click();
  await expect(page).toHaveURL(/tag=/);
  await expect(cards).toHaveCount(12);
  // Все 26 книг имеют метку «море». Заголовок меняется только с новой выдачей.
  const heading = page.getByRole('main').getByRole('heading', { level: 2 });
  const tagged = heading.filter({ hasText: 'море' });
  const unfiltered = heading.filter({ hasText: /^Истории$/ });
  await expect(tagged).toBeVisible();
  await openLibraryFilters(page);
  await page
    .getByRole('button', { name: 'Убрать условие: море', exact: true })
    .click();
  await expect(page).toHaveURL(/\/library\/$/);
  await expect(unfiltered).toBeVisible();
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 26',
  );
  await expect(
    page.getByRole('button', { name: 'Показать ещё' }),
  ).toBeEnabled();
  const before = requests;
  await page.goBack();
  await expect(page).toHaveURL(/tag=/);
  await expect(tagged).toBeVisible();
  await page.goBack();
  await expect(cards).toHaveCount(24);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y);
  await page.goForward();
  await expect(page).toHaveURL(/tag=/);
  await expect(tagged).toBeVisible();
  await expect(cards).toHaveCount(12);
  await page.goForward();
  await expect(page).toHaveURL(/\/library\/$/);
  await expect(unfiltered).toBeVisible();
  await expect(cards).toHaveCount(12);
  expect(requests).toBe(before);
});

test('каталог: 12 книг, общий счётчик, сохранность после ошибки следующей страницы и явный повтор', async ({
  page,
}) => {
  let failing = true;
  const requests: string[] = [];
  await page.route(catalogPattern, (route) => {
    const url = new URL(route.request().url());
    requests.push(url.search);
    if (url.searchParams.has('cursor') && failing)
      return route.fulfill({ status: 503, json: { error: 'SECRET' } });
    return fulfillCatalog(route, records);
  });
  await page.goto('/library/');
  await expect(page.getByRole('article')).toHaveCount(12);
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 26',
  );
  await page.getByRole('button', { name: 'Показать ещё' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'Уже загруженные остались',
  );
  await expect(page.getByText('SECRET')).toHaveCount(0);
  await expect(page.getByRole('article')).toHaveCount(12);
  const before = requests.length;
  failing = false;
  await page.getByRole('button', { name: 'Повторить загрузку' }).click();
  await expect(page.getByRole('article')).toHaveCount(24);
  expect(requests[before]).toBe(requests[before - 1]);
  await page.getByRole('button', { name: 'Показать ещё' }).click();
  await expect(page.getByRole('article')).toHaveCount(26);
  await expect(page.getByRole('button', { name: 'Показать ещё' })).toHaveCount(
    0,
  );
  expect(
    new Set(
      await page.getByRole('article').getByRole('heading').allTextContents(),
    ).size,
  ).toBe(26);
  await page.reload();
  await expect(page.getByRole('article')).toHaveCount(12);
});
test('подборки и фильтры видят теги за пределами первой страницы; новый фильтр не смешивает страницы', async ({
  page,
}) => {
  await page.route(catalogPattern, (route) => fulfillCatalog(route, records));
  await page.goto('/');
  await page
    .getByRole('region', { name: 'Истории по меткам' })
    .getByRole('link', { name: 'за страницей', exact: true })
    .click();
  await expect(page.getByRole('article')).toHaveCount(2);
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 2',
  );
  await openLibraryFilters(page);
  await chooseLibraryTags(page, ['море']);
  await expect(page.getByRole('article')).toHaveCount(2);
  await expect(
    page.getByRole('heading', { name: 'Публичная книга 25', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Публичная книга 1', exact: true }),
  ).toHaveCount(0);
});
test('возврат в окно и медленный поиск сохраняют карточки, фокус и место в списке', async ({
  page,
}) => {
  const pending = Promise.withResolvers<void>();
  let requests = 0;
  await page.route(catalogPattern, async (route) => {
    requests++;
    if (new URL(route.request().url()).searchParams.has('search'))
      await pending.promise;
    await fulfillCatalog(route, records);
  });
  await page.goto('/library/');
  await page.getByRole('button', { name: 'Показать ещё' }).click();
  const cards = page.getByRole('article');
  await expect(cards).toHaveCount(24);
  const link = page.getByRole('link', {
    name: 'Публичная книга 20',
    exact: true,
  });
  await link.scrollIntoViewIfNeeded();
  await link.focus();
  const before = requests;
  const y = await page.evaluate(() => {
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
    return window.scrollY;
  });
  expect(y).toBeGreaterThan(0);
  await expect(link).toBeFocused();
  await expect(cards).toHaveCount(24);
  expect(await page.evaluate(() => window.scrollY)).toBe(y);
  const card = await cards.nth(19).elementHandle();
  const search = page.getByRole('searchbox');
  await search.fill('Публичная книга 20');
  await search.press('Enter');
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Обновляем…',
  );
  expect(requests).toBe(before + 1);
  await expect(cards).toHaveCount(24);
  pending.resolve();
  await expect(cards).toHaveCount(1);
  await expect(search).toBeFocused();
  expect(await card.evaluate((node) => node.isConnected)).toBe(true);
});

test('запоздалая страница прежних условий не появляется после нового поиска', async ({
  page,
}) => {
  const pending = Promise.withResolvers<void>();
  let started = false;
  await page.route(catalogPattern, async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.has('cursor')) {
      started = true;
      await pending.promise;
    }
    await route.fulfill({
      json: publicCatalogResponse(records, route.request().url()),
    });
  });
  await page.goto('/library/');
  await expect(page.getByRole('article')).toHaveCount(12);
  await page.getByRole('button', { name: 'Показать ещё' }).click();
  await expect.poll(() => started).toBe(true);
  await page.getByRole('searchbox').fill('Публичная книга 26');
  await page.getByRole('searchbox').press('Enter');
  await expect(page.getByRole('article')).toHaveCount(1);
  pending.resolve();
  await expect(
    page.getByRole('heading', { name: 'Публичная книга 26', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(1);
});
