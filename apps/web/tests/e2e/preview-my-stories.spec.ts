import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

import { choosePreviewOutcome } from '../helpers/select-controls';

const listUrl = '/my-stories/?preview=1';
const key = 'fanfy:story-preview:v1';

async function createFromList(page: Page, outcome = 'success') {
  await page.goto(listUrl);
  await page
    .getByRole('link', { name: 'Начать первую историю', exact: true })
    .click();
  await page.getByLabel('Название (обязательно)').fill('Письмо из будущего');
  await page.getByLabel('Фандом', { exact: true }).fill('Авторский мир');
  await page
    .getByLabel('Метки', { exact: true })
    .fill('Тайна, Дружба, Приключение, Город');
  if (outcome !== 'success') {
    await page.getByText('Проверить состояния демо', { exact: true }).click();
    await choosePreviewOutcome(page, outcome);
  }
  await page
    .getByRole('button', { name: 'Создать историю', exact: true })
    .click();
  await expect(page).toHaveURL(/\/stories\/preview\/$/);
}

const returnToList = async (page: Page) => {
  await page
    .getByRole('link', { name: 'К моим историям', exact: true })
    .click();
  await expect(page).toHaveURL(/\/my-stories\/\?preview=1$/);
};

test('полный путь: личный список → создание → главы → список → продолжение, без API', async ({
  page,
}) => {
  const apiRequests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.includes('/api/'))
      apiRequests.push(request.url());
  });
  await page.goto(listUrl);
  await page.evaluate(() => {
    localStorage.setItem('fanfy:creation:v1:account:1', 'untouched-creation');
    sessionStorage.setItem(
      'fanfy:editing:v1:account:1:story:1',
      'untouched-editing',
    );
  });
  await createFromList(page);
  await expect(
    page.getByRole('heading', { name: 'Письмо на рассвете', exact: true }),
  ).toBeVisible();
  await page
    .getByLabel('Пожелания к следующей главе', { exact: false })
    .fill('Встретить отправителя письма');
  await returnToList(page);
  const card = page.getByRole('article');
  await expect(card).toHaveCount(1);
  await expect(
    card.getByRole('heading', { name: 'Письмо из будущего' }),
  ).toBeVisible();
  await expect(card.getByRole('status')).toContainText('Можно продолжить');
  await expect(card).toContainText('Глав: 1');
  await expect(card.getByRole('list', { name: 'Теги истории' })).toContainText(
    '+1',
  );
  await page.reload();
  await card
    .getByRole('link', { name: 'Продолжить историю', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Письмо на рассвете', exact: true }),
  ).toBeFocused();
  await expect(
    page.getByLabel('Пожелания к следующей главе', { exact: false }),
  ).toHaveValue('Встретить отправителя письма');
  await page.getByRole('button', { name: 'Написать следующую главу' }).click();
  await expect(
    page.getByRole('heading', { name: 'За старым мостом', exact: true }),
  ).toBeFocused();
  await returnToList(page);
  await expect(card).toContainText('Глав: 2');
  await expect(card.getByRole('status')).toContainText('Вернёмся к главе 2.');
  await expect(
    page.getByRole('banner').getByRole('link', { name: /Fanfy Space/ }),
  ).toHaveAttribute('href', '/?preview=1');
  expect(apiRequests).toEqual([]);
  expect(
    await page.evaluate(() =>
      localStorage.getItem('fanfy:creation:v1:account:1'),
    ),
  ).toBe('untouched-creation');
  expect(
    await page.evaluate(() =>
      sessionStorage.getItem('fanfy:editing:v1:account:1:story:1'),
    ),
  ).toBe('untouched-editing');
});

test('карточка возвращает к последней открытой главе и обновляется после Back/Forward', async ({
  page,
}) => {
  await createFromList(page);
  await expect(
    page.getByRole('heading', { name: 'Письмо на рассвете', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Написать следующую главу' }).click();
  await expect(
    page.getByRole('heading', { name: 'За старым мостом', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Навигация по главам' })
    .first()
    .getByRole('link', { name: 'Назад', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Письмо на рассвете', exact: true }),
  ).toBeFocused();
  await returnToList(page);
  const resume = page
    .getByRole('article')
    .getByRole('link', { name: 'Продолжить историю', exact: true });
  await expect(resume).toHaveAttribute(
    'href',
    '/stories/preview/?chapter=1#preview-chapter-heading',
  );
  await resume.click();
  await expect(
    page.getByRole('heading', { name: 'Письмо на рассвете', exact: true }),
  ).toBeFocused();
  await page
    .getByRole('navigation', { name: 'Навигация по главам' })
    .first()
    .getByRole('link', { name: 'Далее', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'За старым мостом', exact: true }),
  ).toBeVisible();
  await returnToList(page);
  await page.goBack();
  await expect(
    page.getByRole('heading', { name: 'За старым мостом', exact: true }),
  ).toBeVisible();
  await page.goForward();
  await expect(page.getByRole('article').getByRole('status')).toContainText(
    'Вернёмся к главе 2.',
  );
  await expect(page.getByRole('banner')).toHaveCount(1);
  await expect(
    page.getByRole('banner').getByRole('link', { name: /Fanfy Space/ }),
  ).toHaveAttribute('href', '/?preview=1');
});

test('ожидание первой главы завершается прямо в списке тем же действием', async ({
  page,
}) => {
  await page.clock.install();
  await page.addInitScript(
    ({ storageKey, now }) => {
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({
          version: 1,
          draft: {
            title: 'История в работе',
            language: 'ru',
            fandom: '',
            world: '',
            tagsText: '',
            characters: [],
          },
          openingInstruction: 'Сохранить замысел',
          continuationInstruction: '',
          chapters: [],
          candidate: null,
          job: {
            id: 'same-operation',
            kind: 'first',
            status: 'pending',
            outcome: 'success',
            instruction: 'Сохранить замысел',
            readyAt: now + 60_000,
          },
        }),
      );
    },
    { storageKey: key, now: Date.now() },
  );
  await page.goto(listUrl);
  const card = page.getByRole('article');
  await expect(card.getByRole('status')).toContainText(
    'Первая глава готовится',
  );
  await expect(card).toContainText('Глав: 0');
  await expect(
    card.getByRole('link', { name: 'Открыть историю', exact: true }),
  ).toHaveAttribute('href', '/stories/preview/#preview-generation');
  await page.clock.fastForward(61_000);
  await expect(card.getByRole('status')).toContainText('Можно продолжить');
  await expect(card).toContainText('Глав: 1');
  await card.getByRole('link', { name: 'Продолжить историю' }).click();
  await expect(
    page.getByRole('heading', { name: 'Письмо на рассвете', exact: true }),
  ).toBeVisible();
});

test('ошибка и потерянный ответ видны в списке и ведут к исправлению или проверке', async ({
  page,
}) => {
  await createFromList(page, 'error');
  await expect(
    page.getByRole('heading', { name: 'Не удалось подготовить главу' }),
  ).toBeVisible();
  await returnToList(page);
  await expect(page.getByRole('article').getByRole('status')).toContainText(
    'Не удалось подготовить главу',
  );
  await page
    .getByRole('article')
    .getByRole('link', { name: 'Исправить и продолжить' })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Не удалось подготовить главу' }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Попробовать ещё раз', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Письмо на рассвете', exact: true }),
  ).toBeVisible();
  await page.getByText('Проверить состояния демо', { exact: true }).click();
  await choosePreviewOutcome(page, 'unknown');
  await page.getByRole('button', { name: 'Написать следующую главу' }).click();
  await expect(
    page.getByRole('heading', { name: 'Ответ потерян — проверим результат' }),
  ).toBeVisible();
  const operation = await page.evaluate(
    (storageKey) =>
      JSON.parse(sessionStorage.getItem(storageKey) ?? '{}').job.id as string,
    key,
  );
  await returnToList(page);
  await expect(page.getByRole('article').getByRole('status')).toContainText(
    'Нужно проверить результат',
  );
  await page.reload();
  await page
    .getByRole('article')
    .getByRole('link', { name: 'Проверить результат' })
    .click();
  expect(
    await page.evaluate(
      (storageKey) =>
        JSON.parse(sessionStorage.getItem(storageKey) ?? '{}').job.id as string,
      key,
    ),
  ).toBe(operation);
  await expect(
    page.getByRole('button', { name: 'Попробовать ещё раз', exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Проверить результат', exact: true })
    .click();
  await expect(
    page.getByRole('heading', { name: 'За старым мостом', exact: true }),
  ).toBeVisible();
});

test('ожидающий выбора вариант остаётся на карточке до явного решения', async ({
  page,
}) => {
  await createFromList(page);
  await expect(
    page.getByRole('heading', { name: 'Письмо на рассвете', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Переписать текущую главу' }).click();
  await page
    .getByRole('button', { name: 'Подготовить другой вариант' })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Какую версию оставим?' }),
  ).toBeVisible();
  await returnToList(page);
  const card = page.getByRole('article');
  await expect(card.getByRole('status')).toContainText(
    'Новый вариант ждёт выбора',
  );
  await expect(card).not.toContainText('Другой путь');
  await page.reload();
  await card.getByRole('link', { name: 'Выбрать версию' }).click();
  await expect(
    page.getByRole('heading', { name: 'Какую версию оставим?' }),
  ).toBeFocused();
  await page
    .getByRole('button', { name: 'Использовать новый вариант' })
    .click();
  await returnToList(page);
  await expect(card.getByRole('status')).toContainText('Можно продолжить');
  await card.getByRole('link', { name: 'Продолжить историю' }).click();
  await expect(
    page.getByRole('heading', { name: 'Другой путь', exact: true }),
  ).toBeVisible();
});

test('незавершённая форма не становится пустой книгой; шапка сохраняет деморежим', async ({
  page,
}) => {
  await page.goto(listUrl);
  await page.getByRole('link', { name: 'Начать первую историю' }).click();
  await page.getByLabel('Название (обязательно)').fill('Только идея');
  await page
    .getByRole('banner')
    .getByRole('link', { name: /Fanfy Space/ })
    .click();
  await expect(page).toHaveURL(/\/\?preview=1$/);
  await expect(
    page.getByRole('link', { name: 'Мои истории', exact: true }),
  ).toHaveAttribute('href', '/my-stories/?preview=1');
  await page.getByRole('link', { name: 'Мои истории', exact: true }).click();
  await expect(page).toHaveURL(/\/my-stories\/\?preview=1$/);
  await expect(page.getByRole('article')).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: 'Идея уже ждёт вас' }),
  ).toBeVisible();
  await page
    .getByRole('link', { name: 'Вернуться к параметрам', exact: true })
    .click();
  await expect(page.getByLabel('Название (обязательно)')).toHaveValue(
    'Только идея',
  );
});

test('темы, длинное название и увеличенный шрифт сохраняют карточку на узком экране', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await createFromList(page);
  await expect(
    page.getByRole('heading', { name: 'Письмо на рассвете', exact: true }),
  ).toBeVisible();
  await page.evaluate((storageKey) => {
    const value = JSON.parse(sessionStorage.getItem(storageKey) ?? '{}') as {
      draft: { title: string };
    };
    value.draft.title = 'ДлинноеНазваниеБезПробелов'.repeat(16);
    sessionStorage.setItem(storageKey, JSON.stringify(value));
  }, key);
  await page.goto(listUrl);
  await page.setViewportSize({ width: 320, height: 900 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark')
      await page.getByRole('button', { name: 'Переключить тему' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await expect(
      page
        .getByRole('article')
        .getByRole('link', { name: 'Продолжить историю' }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});

test('повреждённые данные демосписка не затираются и не превращаются в пустой список', async ({
  page,
}) => {
  await page.addInitScript((storageKey) => {
    sessionStorage.setItem(storageKey, 'damaged-preview');
  }, key);
  await page.goto(listUrl);
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'Сохранённые данные демо повреждены',
  );
  await expect(page.getByRole('article')).toHaveCount(0);
  await expect(
    page.getByRole('link', { name: 'Начать первую историю', exact: true }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(
      (storageKey) => sessionStorage.getItem(storageKey),
      key,
    ),
  ).toBe('damaged-preview');
});
