import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

import { choosePreviewOutcome } from '../helpers/select-controls';

const creationUrl = '/fanfy/stories/new/?preview=1';
const storageKey = 'fanfy:story-preview:v1';

async function createStory(page: Page, outcome = 'success') {
  await page.goto(creationUrl);
  await page.getByLabel('Название (обязательно)').fill('Письмо из будущего');
  await page
    .getByLabel('Пожелания к первой главе')
    .fill('Начать с загадочного письма.');
  if (outcome !== 'success') {
    await page.getByText('Проверить состояния демо', { exact: true }).click();
    await choosePreviewOutcome(page, outcome);
  }
  await page
    .getByRole('button', { name: 'Создать историю', exact: true })
    .click();
  await expect(page).toHaveURL(/\/stories\/preview\/$/);
}

async function waitForFirstChapter(page: Page) {
  await expect(
    page.getByRole('heading', { name: 'Письмо на рассвете', exact: true }),
  ).toBeVisible();
}

test('форма → первая глава → продолжение: без API, пустой книги и повторного запуска после reload', async ({
  page,
}) => {
  const apiRequests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.includes('/api/'))
      apiRequests.push(request.url());
  });
  await page.goto(creationUrl);
  await page.evaluate(() => {
    localStorage.setItem('fanfy:creation:v1:account:1', 'untouched-real-draft');
  });
  await page
    .getByRole('button', { name: 'Создать историю', exact: true })
    .click();
  await expect(page.getByLabel('Название (обязательно)')).toBeFocused();
  await expect(
    page.getByText('Введите название истории.', { exact: true }),
  ).toBeVisible();
  await page.getByLabel('Название (обязательно)').fill('Письмо из будущего');
  await page.getByLabel('Описание мира').fill('Город на берегу реки');
  await page
    .getByRole('button', { name: 'Добавить персонажа', exact: true })
    .click();
  await page.getByLabel('Имя персонажа 1', { exact: true }).fill('Мира');
  await page
    .getByLabel('Пожелания к первой главе')
    .fill('Начать с загадочного письма.');
  await page
    .getByRole('button', { name: 'Создать историю', exact: true })
    .click();
  await expect(page).toHaveURL(/\/stories\/preview\/$/);
  await expect(
    page.getByRole('heading', { name: 'Готовим первую главу…' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Создать первую главу', exact: true }),
  ).toHaveCount(0);
  const pendingId = await page.evaluate(
    (key) => JSON.parse(sessionStorage.getItem(key) ?? '{}').job.id as string,
    storageKey,
  );
  await page.reload();
  await waitForFirstChapter(page);
  await expect(page.getByRole('article')).toContainText('Мира');
  expect(
    await page.evaluate((key) => {
      const value = JSON.parse(sessionStorage.getItem(key) ?? '{}');
      return { count: value.chapters.length, job: value.job };
    }, storageKey),
  ).toEqual({ count: 1, job: null });
  expect(pendingId).toBeTruthy();
  await page
    .getByLabel('Пожелания к следующей главе', { exact: false })
    .fill('Отправиться к мосту');
  await page
    .getByRole('button', { name: 'Написать следующую главу', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Пишем следующую главу…' }),
  ).toBeVisible();
  await expect(page.getByRole('article')).toContainText('Письмо на рассвете');
  await expect(
    page.getByRole('heading', { name: 'За старым мостом', exact: true }),
  ).toBeFocused();
  await expect(page.getByText('Глава 2 / 2', { exact: true })).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'За старым мостом', exact: true }),
  ).toBeVisible();
  const nav = page
    .getByRole('navigation', { name: 'Навигация по главам' })
    .first();
  await nav.getByRole('link', { name: 'Назад', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Письмо на рассвете', exact: true }),
  ).toBeFocused();
  await expect(
    page.getByRole('button', { name: 'Написать следующую главу' }),
  ).toHaveCount(0);
  await page.goBack();
  await expect(
    page.getByRole('heading', { name: 'За старым мостом', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('banner')).toHaveCount(1);
  await expect(
    page.getByRole('group', { name: 'Оглавление истории' }),
  ).toHaveCount(1);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(
    await page.evaluate(() =>
      localStorage.getItem('fanfy:creation:v1:account:1'),
    ),
  ).toBe('untouched-real-draft');
  expect(apiRequests).toEqual([]);
});

test('переписывание: прежний текст не меняется до решения; отказ и принятие переживают reload', async ({
  page,
}) => {
  await createStory(page);
  await waitForFirstChapter(page);
  const oldText = await page.getByRole('article').textContent();
  await page.getByRole('button', { name: 'Переписать текущую главу' }).click();
  await page
    .getByLabel('Что изменить в главе?', { exact: false })
    .fill('Другой путь');
  await page
    .getByRole('button', { name: 'Подготовить другой вариант' })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Какую версию оставим?' }),
  ).toBeFocused();
  await expect(
    page.getByRole('button', { name: 'Написать следующую главу' }),
  ).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Какую версию оставим?' }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Прежний текст', exact: true })
    .click();
  await expect(
    page.getByRole('region', { name: 'Прежний текст главы' }),
  ).toContainText('Письмо на рассвете');
  await page
    .getByRole('button', { name: 'Оставить прежний', exact: true })
    .click();
  expect(await page.getByRole('article').textContent()).toBe(oldText);
  await page.getByRole('button', { name: 'Переписать текущую главу' }).click();
  await page
    .getByRole('button', { name: 'Подготовить другой вариант' })
    .click();
  await page
    .getByRole('button', { name: 'Использовать новый вариант' })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Другой путь', exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Другой путь', exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      (key) =>
        JSON.parse(sessionStorage.getItem(key) ?? '{}').chapters
          .length as number,
      storageKey,
    ),
  ).toBe(1);
});

test('ошибка первой главы сохраняет параметры и позволяет их изменить без новой пустой истории', async ({
  page,
}) => {
  await createStory(page, 'error');
  await expect(
    page.getByRole('heading', { name: 'Не удалось подготовить главу' }),
  ).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Вернуться к параметрам', exact: true })
    .click();
  await expect(page).toHaveURL(/\/stories\/new\/\?preview=1$/);
  await expect(page.getByLabel('Название (обязательно)')).toHaveValue(
    'Письмо из будущего',
  );
  await expect(page.getByLabel('Пожелания к первой главе')).toHaveValue(
    'Начать с загадочного письма.',
  );
  await page
    .getByRole('button', { name: 'Создать историю', exact: true })
    .click();
  await waitForFirstChapter(page);
});

test('потерянный ответ не повторяется: после reload доступна проверка того же действия', async ({
  page,
}) => {
  await createStory(page, 'unknown');
  await expect(
    page.getByRole('heading', { name: 'Ответ потерян — проверим результат' }),
  ).toBeVisible();
  const before = await page.evaluate(
    (key) =>
      JSON.parse(sessionStorage.getItem(key) ?? '{}').job as {
        id: string;
        instruction: string;
      },
    storageKey,
  );
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Ответ потерян — проверим результат' }),
  ).toBeVisible();
  const after = await page.evaluate(
    (key) =>
      JSON.parse(sessionStorage.getItem(key) ?? '{}').job as {
        id: string;
        instruction: string;
      },
    storageKey,
  );
  expect(after).toEqual(before);
  await expect(
    page.getByRole('button', { name: 'Попробовать ещё раз', exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Проверить результат', exact: true })
    .click();
  await waitForFirstChapter(page);
  await expect(
    page.getByRole('button', { name: 'Написать следующую главу' }),
  ).toBeVisible();
});

test('прямой вход без демо, возврат к начатой истории и явный перезапуск', async ({
  page,
}) => {
  await page.goto('/fanfy/stories/preview/');
  await expect(
    page.getByRole('heading', { name: 'Начнём с вашей идеи' }),
  ).toBeVisible();
  await page
    .getByRole('link', { name: 'Создать историю', exact: true })
    .click();
  await page.getByLabel('Название (обязательно)').fill('Одна история');
  await page
    .getByRole('button', { name: 'Создать историю', exact: true })
    .click();
  await waitForFirstChapter(page);
  await page.getByRole('link', { name: 'К созданию истории' }).click();
  await expect(
    page.getByText('Вы уже начали эту историю.', { exact: false }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Начать другую демонстрацию' })
    .click();
  await page.getByRole('button', { name: 'Отмена', exact: true }).click();
  await expect(
    page.getByRole('link', { name: 'Вернуться к истории', exact: false }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Начать другую демонстрацию' })
    .click();
  await page
    .getByRole('button', { name: 'Очистить демо и начать заново' })
    .click();
  await expect(page.getByLabel('Название (обязательно)')).toHaveValue('');
});

test('повреждённое хранилище не перезаписывается и не запускает сценарий', async ({
  page,
}) => {
  await page.addInitScript(
    (key) => sessionStorage.setItem(key, 'broken-preview'),
    storageKey,
  );
  await page.goto(creationUrl);
  await expect(
    page.getByText('Сохранённые данные демо повреждены', { exact: false }),
  ).toBeVisible();
  expect(
    await page.evaluate((key) => sessionStorage.getItem(key), storageKey),
  ).toBe('broken-preview');
  await expect(
    page.getByRole('button', { name: 'Создать историю', exact: true }),
  ).toHaveCount(0);
});

test('отказ записи сохраняет поля и не открывает пустую историю', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'fanfy:story-preview:v1')
        throw new DOMException('Full', 'QuotaExceededError');
      original.call(this, key, value);
    };
  });
  await page.goto(creationUrl);
  await page.getByLabel('Название (обязательно)').fill('Сохранить в памяти');
  await page
    .getByRole('button', { name: 'Создать историю', exact: true })
    .click();
  await expect(page).toHaveURL(/\/stories\/new\/\?preview=1$/);
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'Не удалось сохранить параметры демо',
  );
  await expect(page.getByLabel('Название (обязательно)')).toHaveValue(
    'Сохранить в памяти',
  );
});

test('ошибка переписывания возвращает к тому же действию; явный повтор не теряет прежнюю главу', async ({
  page,
}) => {
  await createStory(page);
  await waitForFirstChapter(page);
  await page.getByText('Проверить состояния демо', { exact: true }).click();
  await choosePreviewOutcome(page, 'error');
  await page.getByRole('button', { name: 'Переписать текущую главу' }).click();
  await page
    .getByLabel('Что изменить в главе?', { exact: false })
    .fill('Сохранить этот замысел');
  await page
    .getByRole('button', { name: 'Подготовить другой вариант' })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Не удалось подготовить главу' }),
  ).toBeVisible();
  await expect(page.getByRole('article')).toContainText('Письмо на рассвете');
  await page.getByRole('button', { name: 'Изменить пожелания' }).click();
  await expect(
    page.getByLabel('Что изменить в главе?', { exact: false }),
  ).toHaveValue('Сохранить этот замысел');
  await page
    .getByRole('button', { name: 'Подготовить другой вариант' })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Какую версию оставим?' }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Оставить прежний', exact: true })
    .click();
  await choosePreviewOutcome(page, 'error');
  await page.getByRole('button', { name: 'Написать следующую главу' }).click();
  await expect(
    page.getByRole('heading', { name: 'Не удалось подготовить главу' }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Попробовать ещё раз', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'За старым мостом', exact: true }),
  ).toBeVisible();
});

test('темы, длинное название, увеличенный шрифт и reduced motion не ломают авторские действия', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await createStory(page);
  await waitForFirstChapter(page);
  await page.evaluate((key) => {
    const value = JSON.parse(sessionStorage.getItem(key) ?? '{}') as {
      draft: { title: string };
    };
    value.draft.title = 'ДлинноеНазваниеБезПробелов'.repeat(16);
    sessionStorage.setItem(key, JSON.stringify(value));
  }, storageKey);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    'ДлинноеНазваниеБезПробелов',
  );
  await page.setViewportSize({ width: 320, height: 900 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark')
      await page.getByRole('button', { name: 'Переключить тему' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(
      page.getByRole('button', { name: 'Написать следующую главу' }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.getByRole('button', { name: 'Переписать текущую главу' }).click();
  await page
    .getByRole('button', { name: 'Подготовить другой вариант' })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Какую версию оставим?' }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});
