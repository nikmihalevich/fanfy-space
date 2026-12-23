import { expect, test } from '@playwright/test';

import { story, summaries } from '../fixtures/stories';
import {
  catalogPattern,
  fulfillCatalog,
  publicCatalogResponse,
  publicStoryPath,
  publicStoryPattern,
  publicStoryResponse,
  mockAnonymousReading,
} from '../fixtures/public-reading';

test.beforeEach(async ({ page }) => mockAnonymousReading(page));

test('главная показывает ограниченную витрину и только публичные подборки', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.includes('/api/'))
      requests.push(new URL(request.url()).pathname);
  });
  await page.route(catalogPattern, (route) =>
    fulfillCatalog(
      route,
      Array.from({ length: 10 }, (_, index) => ({
        ...summaries[0],
        id: index + 1,
        title: `История ${index + 1}`,
      })),
    ),
  );
  await page.goto('/');
  await expect(page.getByRole('article')).toHaveCount(6);
  await expect(
    page
      .getByRole('region', { name: 'Найди свою вселенную' })
      .getByRole('link'),
  ).toHaveCount(1);
  await expect(
    page.getByRole('region', { name: 'Истории по меткам' }).getByRole('link'),
  ).toHaveCount(1);
  await expect(
    page.getByRole('link', { name: 'История 7', exact: true }),
  ).toHaveCount(0);
  expect(requests.length).toBeGreaterThan(0);
  expect(
    requests.every(
      (path) => path === '/api/stories/' || path.startsWith('/api/authoring/'),
    ),
  ).toBe(true);
});

for (const topic of [
  { section: 'Найди свою вселенную', name: 'Остров', parameter: 'fandom' },
  { section: 'Истории по меткам', name: 'тайна', parameter: 'tag' },
]) {
  test(`подборка ${topic.parameter} открывает применённый фильтр библиотеки`, async ({
    page,
  }) => {
    await page.route(catalogPattern, (route) =>
      fulfillCatalog(route, summaries),
    );
    await page.goto('/');
    await page
      .getByRole('region', { name: topic.section })
      .getByRole('link', { name: topic.name, exact: true })
      .click();
    await expect(page).toHaveURL(
      (url) =>
        url.pathname === '/library/' &&
        url.searchParams.get(topic.parameter) === topic.name,
    );
    await expect(page.getByRole('article')).toHaveCount(1);
    await expect(
      page.getByRole('heading', { name: 'Маяк в тумане' }),
    ).toBeVisible();
  });
}

test('витрина ведёт к настоящей читалке', async ({ page }) => {
  await page.route(catalogPattern, (route) => fulfillCatalog(route, summaries));
  await page.route(publicStoryPattern, (route) =>
    route.fulfill({ json: publicStoryResponse(story) }),
  );
  await page.goto('/');
  await page.getByRole('link', { name: 'Читать: Маяк в тумане' }).click();
  await expect(page).toHaveURL(new RegExp(`${publicStoryPath}$`));
  await expect(
    page.getByRole('heading', { name: 'Глава 1', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('Первая строка.', { exact: false }),
  ).toBeVisible();
});

test('загрузка и пустой каталог не блокируют создание и инструкцию', async ({
  page,
}) => {
  const ready = Promise.withResolvers<void>();
  await page.route(catalogPattern, async (route) => {
    await ready.promise;
    await fulfillCatalog(route, []);
  });
  await page.goto('/');
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Загружаем подборки и истории…',
  );
  await expect(
    page.getByRole('heading', { name: 'Первая глава начинается с идеи' }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('region', { name: 'Любимые миры. Твои истории.' })
      .getByRole('link', { name: 'Создать историю', exact: true }),
  ).toHaveAttribute('href', '/stories/new/');
  ready.resolve();
  await expect(
    page.getByRole('heading', { name: 'Пока нет публичных историй' }),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Найди свою вселенную' }),
  ).toHaveCount(0);
  await expect(page.getByRole('article')).toHaveCount(0);
  await page
    .getByRole('region', { name: 'Любимые миры. Твои истории.' })
    .getByRole('link', { name: 'Создать историю', exact: true })
    .click();
  await expect(page).toHaveURL(/\/stories\/new\/$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Создать историю',
  );
});

test('повреждённый ответ скрыт, восстановление требует явного повтора', async ({
  page,
}) => {
  let failing = true;
  let requests = 0;
  await page.route(catalogPattern, (route) => {
    requests++;
    return route.fulfill({
      json: failing
        ? { unexpected: 'INTERNAL_SECRET' }
        : publicCatalogResponse(summaries, route.request().url()),
    });
  });
  await page.goto('/');
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'Не удалось загрузить данные',
  );
  await expect(page.getByText('INTERNAL_SECRET')).toHaveCount(0);
  const before = requests;
  failing = false;
  await page.getByRole('button', { name: 'Попробовать снова' }).click();
  await expect(page.getByRole('article')).toHaveCount(2);
  expect(requests).toBe(before + 1);
});

test('смена языка переводит секции без повторного API, контент остаётся исходным', async ({
  page,
}) => {
  let requests = 0;
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route(catalogPattern, (route) => {
    requests++;
    return fulfillCatalog(route, summaries);
  });
  await page.goto('/');
  await expect(page.getByRole('article')).toHaveCount(2);
  const before = requests;
  for (const language of [
    {
      name: 'English',
      footer: 'Version',
      heading: 'Your fanfiction magic',
      steps: 'The first chapter starts with an idea',
    },
    {
      name: 'Español',
      footer: 'Versión',
      heading: 'La magia de tus fanfics',
      steps: 'El primer capítulo empieza con una idea',
    },
    {
      name: 'Português (Brasil)',
      footer: 'Versão',
      heading: 'A magia das suas fanfics',
      steps: 'O primeiro capítulo começa com uma ideia',
    },
    {
      name: 'Русский',
      footer: 'Версия',
      heading: 'Любимые миры. Твои истории.',
      steps: 'Первая глава начинается с идеи',
    },
  ]) {
    await page
      .getByRole('button', {
        name: /Выбрать язык интерфейса|Choose interface language|Elegir idioma de la interfaz|Escolher idioma da interface/,
      })
      .click();
    await page
      .getByRole('menuitemradio', { name: language.name, exact: true })
      .click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      language.heading,
    );
    await expect(
      page.getByRole('heading', { name: language.steps, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Маяк в тумане', exact: true }),
    ).toBeVisible();
    await expect(page).toHaveURL('http://127.0.0.1:3100/');
    await expect(page.getByRole('contentinfo')).toContainText(language.footer);
  }
  expect(requests).toBe(before);
  expect(errors).toEqual([]);
});

test('узкий экран, длинный контент, темы и крупный шрифт не создают горизонтальный скролл', async ({
  page,
}) => {
  await page.route(catalogPattern, (route) =>
    fulfillCatalog(route, [
      {
        ...summaries[0],
        title: 'ОченьДлинноеНазвание'.repeat(12),
        fandom: 'ОченьДлинныйФандом'.repeat(12),
        tags: ['ОченьДлиннаяМетка'.repeat(12)],
      },
    ]),
  );
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByRole('article')).toHaveCount(1);
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '20px';
    });
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.getByRole('button', { name: /тему/ }).click();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
