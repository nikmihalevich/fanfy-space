import { expect, test } from '@playwright/test';

import { story, summaries } from '../fixtures/stories';
import {
  catalogPattern,
  fulfillCatalog,
  publicCatalogResponse,
  publicStoryPattern,
  publicStoryResponse,
  mockAnonymousReading,
} from '../fixtures/public-reading';
import {
  chooseLibraryLanguage,
  chooseLibraryTags,
  openLibraryFilters,
  resetLibraryFilters,
} from '../helpers/library-controls';

test.beforeEach(async ({ page }) => mockAnonymousReading(page));

test('Select языка использует kit в обеих темах: список, клавиатура, неизвестное значение и мобильная ширина', async ({
  page,
}) => {
  const unknownLanguage = 'custom_language_'.repeat(12);
  let requests = 0;
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.route(catalogPattern, (route) => {
    requests++;
    return fulfillCatalog(route, [
      ...summaries,
      { ...summaries[0], id: 3, language: unknownLanguage },
    ]);
  });
  await page.goto('/library/?language=' + unknownLanguage);
  await openLibraryFilters(page);
  const language = page.getByRole('combobox', { name: 'Язык' });
  await expect(language).toHaveText(unknownLanguage);
  const initialRequests = requests;
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark')
      await page.getByRole('button', { name: 'Переключить тему' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await openLibraryFilters(page);
      if (width !== 375 || theme !== 'light')
        await chooseLibraryLanguage(page, unknownLanguage);
      await language.focus();
      await page.keyboard.press('Enter');
      const list = page.getByRole('listbox');
      await expect(list).toBeVisible();
      await expect(
        list.getByRole('option', { name: unknownLanguage, selected: true }),
      ).toBeFocused();
      expect((await language.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      expect(
        await list.evaluate(
          (element) => element.scrollWidth <= element.clientWidth + 1,
        ),
      ).toBe(true);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.keyboard.press('Home');
      await page.keyboard.press('Enter');
      await expect(list).not.toBeVisible();
      await expect(language).toBeFocused();
      await expect(language).toHaveText('Все языки');
      await expect(page).not.toHaveURL(/language=/);
      await page.keyboard.press('Enter');
      await expect(list).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(language).toBeFocused();
      await expect(language).toHaveText('Все языки');
    }
  }
  expect(requests).toBeGreaterThan(initialRequests);
});

test('на телефоне фильтры свёрнуты со счётчиком, на ПК поля видны без популярных вариантов снаружи', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.route(catalogPattern, (route) => fulfillCatalog(route, summaries));
  await page.goto('/library/?fandom=Остров&language=ru&tag=тайна');
  const form = page.getByRole('search');
  const toggle = page.getByRole('button', { name: /^Фильтры/ });
  const fandom = page.getByRole('button', { name: 'Выбрать фандом' });
  await expect(toggle).toHaveText('Фильтры · 3');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(fandom).not.toBeVisible();
  await expect(page.getByRole('searchbox')).toBeVisible();
  expect((await form.boundingBox())?.height).toBeLessThan(220);
  await toggle.click();
  await expect(fandom).toBeVisible();
  await chooseLibraryTags(page, ['письма']);
  await expect(toggle).toHaveText('Фильтры · 4');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(
    page.getByRole('heading', { name: 'Ничего не найдено' }),
  ).toBeVisible();
  await toggle.click();
  await expect(fandom).not.toBeVisible();
  await resetLibraryFilters(page);
  await expect(toggle).toHaveText('Фильтры');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 2',
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(toggle).not.toBeVisible();
  await expect(fandom).toBeVisible();
  await expect(form.getByRole('button', { name: /^Остров/ })).toHaveCount(0);
  await expect(
    form.getByRole('button', { name: 'Выбрать метки' }),
  ).toBeVisible();
  await expect(form.getByRole('combobox', { name: 'Язык' })).toBeVisible();
  await expect(form.locator('button[type="submit"]')).toHaveCount(0);
});

test('на ПК поиск, фандом, метки и язык стоят в одной строке; сброс и плашки не ломают компоновку', async ({
  page,
}) => {
  await page.route(catalogPattern, (route) => fulfillCatalog(route, summaries));
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/library/');
  const form = page.getByRole('search');
  const search = form.getByRole('searchbox');
  const fandom = form.getByRole('button', { name: 'Выбрать фандом' });
  const tags = form.getByRole('button', { name: 'Выбрать метки' });
  const language = form.getByRole('combobox');
  const reset = form.getByRole('button', { name: 'Сбросить фильтры' });
  await expect(fandom).toBeVisible();
  await expect(reset).toHaveCount(0);
  await search.focus();
  for (const control of [fandom, tags, language]) {
    await page.keyboard.press('Tab');
    await expect(control).toBeFocused();
  }
  for (const active of [false, true]) {
    if (active) {
      await chooseLibraryTags(page, ['тайна']);
      await chooseLibraryLanguage(page, 'Русский');
      await expect(tags).toHaveText('Метки: 1');
      await expect(reset).toBeVisible();
    }
    for (const width of [1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const bounds = await Promise.all(
        [search, fandom, tags, language, ...(active ? [reset] : [])].map(
          (control) => control.boundingBox(),
        ),
      );
      const bottoms = bounds.map((box) => {
        expect(box).not.toBeNull();
        return box ? box.y + box.height : 0;
      });
      expect(Math.max(...bottoms) - Math.min(...bottoms)).toBeLessThan(2);
      if (active) {
        const chips = await form
          .getByRole('list', { name: 'Выбранные метки' })
          .boundingBox();
        expect(chips?.y).toBeGreaterThan(Math.max(...bottoms));
      } else {
        expect((await form.boundingBox())?.height).toBeLessThan(130);
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
  }
});

test('Back отменяет ещё не отправленный поиск, не возвращая его после паузы', async ({
  page,
}) => {
  await page.route(catalogPattern, (route) => fulfillCatalog(route, summaries));
  await page.goto('/library/');
  await openLibraryFilters(page);
  await chooseLibraryLanguage(page, 'Русский');
  await expect(page).toHaveURL(/language=ru/);
  await page.clock.install();
  await page.getByRole('searchbox').fill('не отправлять');
  await page.goBack();
  await page.clock.runFor(1000);
  await expect(page).toHaveURL(/\/library\/$/);
  await expect(page.getByRole('searchbox')).toHaveValue('');
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 2',
  );
});

test('поиск применяется после паузы или Enter без потери фокуса, фильтры — сразу', async ({
  page,
}) => {
  let requests = 0;
  await page.route(catalogPattern, (route) => {
    requests++;
    return fulfillCatalog(route, summaries);
  });
  await page.goto('/library/');
  const status = page.getByRole('main').getByRole('status');
  await expect(status).toHaveText('Найдено: 2');
  const initialRequests = requests;
  const search = page.getByRole('searchbox', { name: 'Поиск историй' });
  await search.fill('Маяк');
  await expect(status).toHaveText('Найдено: 1');
  await expect(page).toHaveURL(/search=/);
  await expect(search).toBeFocused();
  await search.press('End');
  await search.pressSequentially(' в тумане');
  await expect(search).toHaveValue('Маяк в тумане');
  await expect(page).toHaveURL(/search=/);
  await page.getByRole('button', { name: 'Очистить поисковый запрос' }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await expect(status).toHaveText('Найдено: 2');
  await search.fill('Winter');
  await search.press('Enter');
  await expect(status).toHaveText('Найдено: 1');
  await expect(search).toBeFocused();
  await page.getByRole('button', { name: 'Очистить поисковый запрос' }).click();
  await expect(status).toHaveText('Найдено: 2');
  await openLibraryFilters(page);
  await chooseLibraryLanguage(page, 'Английский');
  await expect(status).toHaveText('Найдено: 1');
  await expect(page).toHaveURL(/language=en/);
  await page.goBack();
  await expect(status).toHaveText('Найдено: 2');
  await expect(page.getByRole('combobox', { name: 'Язык' })).toHaveText(
    'Все языки',
  );
  await page.goForward();
  await expect(page.getByRole('combobox', { name: 'Язык' })).toHaveText(
    'Английский',
  );
  expect(requests).toBeGreaterThan(initialRequests);
});

test('ошибка и повтор сохраняют условия из URL, пустая выдача доступна для сброса', async ({
  page,
}) => {
  let failing = true;
  let requests = 0;
  await page.route(catalogPattern, (route) => {
    requests++;
    return route.fulfill(
      failing
        ? { status: 503, json: { error: 'INTERNAL_DETAIL' } }
        : { json: publicCatalogResponse(summaries, route.request().url()) },
    );
  });
  await page.goto('/library/?search=missing&tag=unknown');
  await expect(
    page.getByRole('heading', { name: 'Не удалось загрузить библиотеку' }),
  ).toBeVisible();
  const initialRequests = requests;
  await expect(page.getByText('INTERNAL_DETAIL')).toHaveCount(0);
  failing = false;
  await page.getByRole('button', { name: 'Попробовать снова' }).click();
  await expect(
    page.getByRole('heading', { name: 'Ничего не найдено' }),
  ).toBeVisible();
  await expect(page.getByRole('searchbox')).toHaveValue('missing');
  await openLibraryFilters(page);
  await expect(
    page.getByRole('button', { name: 'Убрать условие: unknown' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Выбрать метки' }).click();
  await expect(page.getByRole('checkbox', { name: 'unknown' })).toBeChecked();
  await page.getByRole('button', { name: 'Готово' }).click();
  expect(requests).toBe(initialRequests + 1);
  await resetLibraryFilters(page);
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 2',
  );
});

test('снятие метки и сброс сразу меняют выдачу; плашки не дублируют поиск, фандом и язык', async ({
  page,
}) => {
  let requests = 0;
  await page.route(catalogPattern, (route) => {
    requests++;
    return fulfillCatalog(route, summaries);
  });
  await page.goto('/library/?fandom=Остров&language=ru&tag=тайна');
  const status = page.getByRole('main').getByRole('status');
  await expect(status).toHaveText('Найдено: 1');
  const initialRequests = requests;
  const search = page.getByRole('searchbox', { name: 'Поиск историй' });
  await openLibraryFilters(page);
  await expect(
    page.getByRole('list', { name: 'Выбранные метки' }).getByRole('button'),
  ).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Выбрать фандом' })).toHaveText(
    'Остров',
  );
  await page.getByRole('button', { name: 'Убрать условие: тайна' }).click();
  await expect(page).not.toHaveURL(/tag=/);
  await expect(page.getByRole('combobox', { name: 'Язык' })).toHaveText(
    'Русский',
  );
  await expect(status).toHaveText('Найдено: 1');
  const beforeReset = page.url();
  await search.fill('не отправлять после сброса');
  await page.getByRole('button', { name: 'Сбросить фильтры' }).click();
  await expect(search).toHaveValue('');
  await expect(page.getByRole('combobox', { name: 'Язык' })).toHaveText(
    'Все языки',
  );
  await expect(page.getByRole('list', { name: 'Выбранные метки' })).toHaveCount(
    0,
  );
  await expect(page).toHaveURL(/\/library\/$/);
  await expect(status).toHaveText('Найдено: 2');
  await page.goBack();
  await expect(page).toHaveURL(beforeReset);
  await expect(page.getByRole('list', { name: 'Выбранные метки' })).toHaveCount(
    0,
  );
  await expect(page.getByRole('combobox', { name: 'Язык' })).toHaveText(
    'Русский',
  );
  expect(requests).toBeGreaterThan(initialRequests);
});

test('карточки ведут к чтению и тегам, возврат из истории сохраняет фильтры', async ({
  page,
}) => {
  await page.route(catalogPattern, (route) => fulfillCatalog(route, summaries));
  await page.route(publicStoryPattern, (route) =>
    route.fulfill({ json: publicStoryResponse(story) }),
  );
  await page.goto('/library/?language=ru');
  await page.getByRole('link', { name: `Читать: ${story.title}` }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(story.title);
  await page.goBack();
  await expect(page).toHaveURL(/language=ru/);
  await openLibraryFilters(page);
  await expect(page.getByRole('combobox', { name: 'Язык' })).toHaveText(
    'Русский',
  );
  await page
    .getByRole('article')
    .getByRole('link', { name: 'тайна', exact: true })
    .click();
  await expect(page).toHaveURL(/language=ru&tag=/);
  await expect(
    page.getByRole('button', { name: 'Убрать условие: тайна' }),
  ).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Язык' })).toHaveText(
    'Русский',
  );
  await resetLibraryFilters(page);
  await expect(
    page.getByRole('link', { name: 'Читать: Winter letters' }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('article')
      .getByRole('link', { name: /Редактировать|Избранное|Опубликовать/ }),
  ).toHaveCount(0);
});

test('несколько меток пересекаются; выбор, поиск, отдельное снятие, reload и Back/Forward сохраняют смысл', async ({
  page,
}) => {
  const records = [
    { ...summaries[0], tags: ['тайна', 'письма', 'море, шторм', 'тайна'] },
    { ...summaries[1], language: 'ru', tags: ['тайна'] },
    { ...summaries[0], id: 3, title: 'Письма', tags: ['письма'] },
  ];
  let requests = 0;
  await page.route(catalogPattern, (route) => {
    requests++;
    return fulfillCatalog(route, records);
  });
  await page.goto('/library/?language=ru');
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 3',
  );
  const initial = requests;
  await openLibraryFilters(page);
  await page.getByRole('button', { name: 'Выбрать метки' }).click();
  const dialog = page.getByRole('dialog');
  const search = dialog.getByRole('searchbox', { name: 'Поиск меток' });
  await expect(search).toBeFocused();
  await search.fill('ТАЙ');
  await dialog.getByRole('checkbox', { name: 'тайна' }).check();
  await expect(dialog.getByRole('checkbox', { name: 'письма' })).toHaveCount(0);
  await dialog
    .getByRole('button', { name: 'Очистить поиск вариантов' })
    .click();
  await dialog.getByRole('checkbox', { name: 'письма' }).check();
  await dialog.getByRole('button', { name: 'Готово' }).click();
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 1',
  );
  expect(new URL(page.url()).searchParams.getAll('tag')).toEqual([
    'тайна',
    'письма',
  ]);
  await expect(
    page.getByRole('heading', { name: 'Истории со всеми выбранными метками' }),
  ).toBeVisible();
  await page
    .getByRole('list', { name: 'Выбранные метки' })
    .getByRole('button', { name: 'Убрать условие: письма', exact: true })
    .click();
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 2',
  );
  await expect(page.getByRole('combobox', { name: 'Язык' })).toHaveText(
    'Русский',
  );
  await page.goBack();
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 1',
  );
  await page.goForward();
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 2',
  );
  expect(requests).toBeGreaterThan(initial);
  await page.reload();
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 2',
  );
  await chooseLibraryTags(page, ['море, шторм']);
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 1',
  );
  expect(new URL(page.url()).searchParams.getAll('tag')).toEqual([
    'тайна',
    'море, шторм',
  ]);
});

test('популярные варианты применяются сразу; ссылки карточек сохраняют остальные условия', async ({
  page,
}) => {
  await page.route(catalogPattern, (route) => fulfillCatalog(route, summaries));
  await page.goto('/library/?language=ru');
  await openLibraryFilters(page);
  await page.getByRole('searchbox', { name: 'Поиск историй' }).fill('Маяк');
  const form = page.getByRole('search', { name: 'Поиск и фильтры историй' });
  await expect(form).toHaveCount(1);
  await expect(form.locator('button[type="submit"]')).toHaveCount(0);
  await form.getByRole('button', { name: 'Выбрать фандом' }).click();
  const dialog = page.getByRole('dialog', { name: 'Выбрать фандом' });
  await dialog.getByRole('button', { name: /^Остров/ }).click();
  await expect(page).toHaveURL(/fandom=/);
  await expect(dialog.getByRole('button', { name: /^Остров/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page).toHaveURL(/search=/);
  await dialog.getByRole('button', { name: 'Готово' }).click();
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 1',
  );
  let params = new URL(page.url()).searchParams;
  expect(params.get('search')).toBe('Маяк');
  expect(params.get('language')).toBe('ru');
  expect(params.get('fandom')).toBe('Остров');
  await page
    .getByRole('article')
    .getByRole('link', { name: 'тайна', exact: true })
    .click();
  await expect(
    page.getByRole('button', { name: 'Убрать условие: тайна', exact: true }),
  ).toBeVisible();
  params = new URL(page.url()).searchParams;
  expect(params.get('search')).toBe('Маяк');
  expect(params.get('fandom')).toBe('Остров');
  expect(params.get('language')).toBe('ru');
  expect(params.getAll('tag')).toEqual(['тайна']);
  // Фандом уже выбран: URL останется прежним даже до завершения перехода.
  const navigation = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === '/library/' &&
      url.searchParams.get('fandom') === 'Остров' &&
      url.searchParams.get('tag') === 'тайна' &&
      response.request().headers().rsc === '1'
    );
  });
  await page
    .getByRole('article')
    .getByRole('link', { name: 'Остров', exact: true })
    .click();
  const response = await navigation;
  expect(response.ok()).toBe(true);
  expect(await response.finished()).toBeNull();
  expect(new URL(page.url()).searchParams.getAll('tag')).toEqual(['тайна']);
});

test('полный список доступен с клавиатуры; применение не закрывает окно, язык не сбрасывает выбор', async ({
  page,
}) => {
  await page.route(catalogPattern, (route) => fulfillCatalog(route, summaries));
  await page.goto('/library/');
  await openLibraryFilters(page);
  await page
    .getByRole('button', { name: 'Выбрать фандом', exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Выбрать фандом' });
  const search = dialog.getByRole('searchbox', { name: 'Поиск фандомов' });
  await expect(search).toBeFocused();
  await search.fill('ОСТ');
  const radio = dialog.getByRole('radio', { name: 'Остров' });
  await radio.focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Выбрать фандом', exact: true }),
  ).toBeFocused();
  await expect(page.getByRole('button', { name: 'Выбрать фандом' })).toHaveText(
    'Остров',
  );
  await chooseLibraryTags(page, ['тайна']);
  await page
    .getByRole('searchbox', { name: 'Поиск историй' })
    .fill('USER_INPUT');
  await page.getByRole('searchbox', { name: 'Поиск историй' }).press('Enter');
  const url = page.url();
  await page.getByRole('button', { name: 'Выбрать язык интерфейса' }).click();
  await page
    .getByRole('menuitemradio', { name: 'English', exact: true })
    .click();
  await expect(
    page.getByRole('searchbox', { name: 'Search stories' }),
  ).toHaveValue('USER_INPUT');
  await expect(page.getByRole('button', { name: 'Choose fandom' })).toHaveText(
    'Остров',
  );
  await expect(
    page.getByRole('button', { name: 'Remove filter: тайна' }),
  ).toBeVisible();
  await expect(page).toHaveURL(url);
  await expect(page.getByRole('combobox', { name: 'Language' })).toHaveText(
    'All languages',
  );
  await page.getByRole('button', { name: 'Choose tags' }).click();
  await expect(page.getByRole('checkbox', { name: 'тайна' })).toBeChecked();
});

test('обе темы, длинные значения и увеличенный шрифт сохраняют адаптивность библиотеки', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  const longText = 'ОченьДлиннаяИстория'.repeat(30);
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.route(catalogPattern, (route) =>
    fulfillCatalog(route, [
      {
        ...summaries[0],
        title: longText,
        fandom: longText,
        tags: [longText, 'тайна'],
        excerpt: '<script>window.XSS = true</script>',
      },
      summaries[1],
      { ...summaries[0], id: 3 },
    ]),
  );
  await page.goto('/library/?fandom=' + encodeURIComponent(longText));
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark')
      await page.getByRole('button', { name: 'Переключить тему' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    for (const viewport of [
      { width: 320, height: 740 },
      { width: 375, height: 812 },
      { width: 812, height: 375 },
      { width: 1440, height: 1000 },
    ]) {
      await page.setViewportSize(viewport);
      await openLibraryFilters(page);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      for (const action of await page
        .getByRole('article')
        .getByRole('link')
        .all()) {
        expect((await action.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      }
    }
  }
  await page.addStyleTag({ content: 'html { font-size: 200%; }' });
  for (const width of [320, 375, 812, 1440]) {
    await page.setViewportSize({ width, height: 812 });
    await openLibraryFilters(page);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  expect(await page.evaluate(() => Object.hasOwn(window, 'XSS'))).toBe(false);
  await resetLibraryFilters(page);
  await expect(page.getByRole('article')).toHaveCount(3);
  expect(errors).toEqual([]);
});

test('большой список меток ищется без потери выбора; диалог помещается на узком экране и при крупном шрифте', async ({
  page,
}) => {
  const longTag = 'ОченьДлиннаяМетка'.repeat(12);
  const tags = [
    longTag,
    ...Array.from({ length: 110 }, (_, index) => `Метка ${index}`),
  ];
  await page.route(catalogPattern, (route) =>
    fulfillCatalog(route, [{ ...summaries[0], tags }]),
  );
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.goto('/library/');
  await page.setViewportSize({ width: 320, height: 740 });
  await openLibraryFilters(page);
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark')
      await page.getByRole('button', { name: 'Переключить тему' }).click();
    await page
      .getByRole('button', { name: 'Выбрать метки', exact: true })
      .click();
    const dialog = page.getByRole('dialog', { name: 'Выбрать метки' });
    const search = dialog.getByRole('searchbox', { name: 'Поиск меток' });
    await expect(search).toBeFocused();
    await search.fill('ОченьДлинная');
    await dialog.getByRole('checkbox', { name: longTag, exact: true }).check();
    await search.fill('Метка 109');
    await dialog
      .getByRole('checkbox', { name: 'Метка 109', exact: true })
      .check();
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(
      await dialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth + 1,
      ),
    ).toBe(true);
    await dialog.getByRole('button', { name: 'Готово', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Выбрать метки', exact: true }),
    ).toBeFocused();
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '';
    });
  }
  await expect(page).toHaveURL(/tag=/);
  await expect(page.getByRole('main').getByRole('status')).toHaveText(
    'Найдено: 1',
  );
  expect(new URL(page.url()).searchParams.getAll('tag')).toEqual([
    longTag,
    'Метка 109',
  ]);
  const card = page.getByRole('article');
  await expect(
    card.getByRole('link', { name: 'Метка 109', exact: true }),
  ).not.toBeVisible();
  await card.locator('summary').click();
  await expect(
    card.getByRole('link', { name: 'Метка 109', exact: true }),
  ).toBeVisible();
});

test('четыре языка сохраняют выбранные метки и язык историй, счётчики не считают повторы', async ({
  page,
}) => {
  const records = [
    { ...summaries[0], tags: ['USER_TAG', 'USER_TAG', 'OTHER_TAG'] },
    { ...summaries[1], tags: ['USER_TAG'] },
  ];
  await page.route(catalogPattern, (route) => fulfillCatalog(route, records));
  await page.goto('/library/?language=ru');
  await openLibraryFilters(page);
  const form = page.getByRole('search', { name: 'Поиск и фильтры историй' });
  await form.getByRole('button', { name: 'Выбрать метки' }).click();
  const quick = page
    .getByRole('dialog')
    .getByRole('button', { name: /^USER_TAG/ });
  await expect(quick).toContainText('2');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Готово' })
    .click();
  await chooseLibraryTags(page, ['USER_TAG', 'OTHER_TAG']);
  const url = page.url();
  for (const language of [
    {
      name: 'English',
      storyLanguage: 'Russian',
      choose: 'Choose tags',
      remove: 'Remove filter',
      done: 'Done',
    },
    {
      name: 'Español',
      storyLanguage: 'Ruso',
      choose: 'Elegir etiquetas',
      remove: 'Quitar filtro',
      done: 'Listo',
    },
    {
      name: 'Português (Brasil)',
      storyLanguage: 'Russo',
      choose: 'Escolher tags',
      remove: 'Remover filtro',
      done: 'Concluir',
    },
    {
      name: 'Русский',
      storyLanguage: 'Русский',
      choose: 'Выбрать метки',
      remove: 'Убрать условие',
      done: 'Готово',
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
    const trigger = page.getByRole('button', {
      name: language.choose,
      exact: true,
    });
    for (const tag of ['USER_TAG', 'OTHER_TAG'])
      await expect(
        page.getByRole('button', {
          name: `${language.remove}: ${tag}`,
          exact: true,
        }),
      ).toBeVisible();
    await trigger.click();
    const dialog = page.getByRole('dialog');
    await expect(
      dialog.getByRole('checkbox', { name: 'USER_TAG', exact: true }),
    ).toBeChecked();
    await expect(
      dialog.getByRole('checkbox', { name: 'OTHER_TAG', exact: true }),
    ).toBeChecked();
    await dialog
      .getByRole('button', { name: language.done, exact: true })
      .click();
    await expect(page.getByRole('combobox')).toHaveText(language.storyLanguage);
    await expect(page).toHaveURL(url);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});
