import { expect, test } from '@playwright/test';
import {
  accountSession,
  accountWorkspace,
  savedBook,
  continuationWorkspace,
  mockAuthoring,
} from '../fixtures/authoring';

test('фоновая проверка не прерывает ввод и сохраняет выделение', async ({
  page,
}) => {
  await mockAuthoring(page);
  await page.goto('/stories/new/');
  const field = page.locator('#creation-world');
  await field.fill('Море и маяк');
  await field.evaluate((element: HTMLTextAreaElement) =>
    element.setSelectionRange(2, 6),
  );
  const response = page.waitForResponse('**/api/authoring/workspace/');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await (await response).finished();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('Море и маяк');
  await expect(field).toHaveJSProperty('selectionStart', 2);
  await expect(field).toHaveJSProperty('selectionEnd', 6);
});

const draft = {
  id: '00000000-0000-4000-8000-000000000010',
  revision: 1,
  saveKey: '00000000-0000-4000-8000-000000000011',
  input: savedBook.input,
  operationId: null,
};
const operation = {
  id: '00000000-0000-4000-8000-000000000012',
  requestKey: '00000000-0000-4000-8000-000000000013',
  draftId: draft.id,
  status: 'queued',
  createdAt: '2026-12-15T00:00:00.000Z',
  result: null,
  failure: null,
};
const operationPath = `/stories/creating/?operation=${operation.id}`;

test('при возврате на форму автор открывает уже начатую операцию без нового запуска', async ({
  page,
}) => {
  const starts: string[] = [];
  await page.route('**/api/authoring/session/', (route) =>
    route.fulfill({ json: accountSession }),
  );
  await page.route('**/api/authoring/workspace/', (route) =>
    route.fulfill({
      json: {
        ...accountWorkspace,
        draft: { ...draft, operationId: operation.id },
        operation,
      },
    }),
  );
  await page.route('**/api/authoring/start/', (route) => {
    starts.push(route.request().url());
    return route.abort();
  });
  await page.route('**/api/authoring/operation/?id=*', (route) =>
    route.fulfill({ json: operation }),
  );
  await page.goto('/stories/new/');
  await expect(
    page.getByRole('heading', { name: draft.input.title }),
  ).toBeVisible();
  await expect(
    page.getByRole('form', { name: 'Создание первой главы' }),
  ).toHaveCount(0);
  await page.getByRole('link', { name: 'Посмотреть статус' }).click();
  await expect(page).toHaveURL(operationPath);
  expect(starts).toEqual([]);
});

test('старый черновик: пустой фандом блокирует запуск, свободный ввод сохраняется без заявки', async ({
  page,
}) => {
  const legacy = { ...draft, input: { ...draft.input, fandom: '' } };
  let starts = 0;
  await page.route('**/api/authoring/session/', (route) =>
    route.fulfill({ json: accountSession }),
  );
  await page.route('**/api/authoring/workspace/', (route) =>
    route.fulfill({ json: { ...accountWorkspace, draft: legacy } }),
  );
  await page.route('**/api/authoring/start/', (route) => {
    starts++;
    return route.abort();
  });
  await page.route('**/api/authoring/suggestions/**', (route) => route.abort());
  await page.route('**/api/authoring/save/', (route) => {
    const body = route.request().postDataJSON();
    return route.fulfill({
      json: {
        ...legacy,
        input: body.input,
        revision: 2,
        saveKey: body.saveKey,
      },
    });
  });
  await page.goto('/stories/new/');
  await expect(page.getByLabel('Метка 1', { exact: true })).toHaveValue(
    legacy.input.tags[0],
  );
  await page.getByRole('button', { name: 'Создать первую главу' }).click();
  const field = page.getByLabel('Фандом', { exact: true });
  await expect(field).toBeFocused();
  const saved = page.waitForRequest('**/api/authoring/save/');
  await field.fill('Новый фандом');
  await expect(page.getByText('Подсказки недоступны.')).toBeVisible();
  const { input } = (await saved).postDataJSON();
  expect(input.fandom).toBe('Новый фандом');
  expect(input.tags).toEqual(legacy.input.tags);
  expect(input.classification).toEqual({ fandom: null, tags: [null, null] });
  expect(starts).toBe(0);
});
const completed = {
  ...operation,
  status: 'succeeded',
  result: { storyId: savedBook.id },
};

test('запуск → каркас читалки → глава: один переход, без промежуточных экранов', async ({
  page,
}) => {
  const accept = Promise.withResolvers<void>();
  const checkReader = Promise.withResolvers<void>();
  const readOperation = Promise.withResolvers<void>();
  let started = false;
  let ready = false;
  let workspaceReads = 0;
  let starts = 0;
  const forbiddenStates: string[] = [];
  const paths: string[] = [];
  await page.exposeFunction('recordAuthoringFlash', (text: string) =>
    forbiddenStates.push(text),
  );
  await page.route('**/api/authoring/**', async (route) => {
    const action = new URL(route.request().url()).pathname
      .split('/')
      .filter(Boolean)
      .at(-1);
    if (action === 'session') {
      if (started) await checkReader.promise;
      return route.fulfill({ json: accountSession });
    }
    if (action === 'workspace') {
      workspaceReads++;
      return route.fulfill({ json: { ...accountWorkspace, draft } });
    }
    if (action === 'start') {
      starts++;
      await accept.promise;
      started = true;
      return route.fulfill({ status: 202, json: operation });
    }
    if (action === 'operation') {
      await readOperation.promise;
      return route.fulfill({ json: ready ? completed : operation });
    }
    if (action === 'story') return route.fulfill({ json: savedBook });
    if (action === 'continuation')
      return route.fulfill({ json: continuationWorkspace });
    return route.abort();
  });
  await page.goto('/stories/new/');
  const create = page.getByRole('button', {
    name: 'Создать первую главу',
    exact: true,
  });
  await expect(create).toBeEnabled();
  workspaceReads = 0;
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) paths.push(new URL(frame.url()).pathname);
  });
  await page.evaluate(() => {
    const observe = () => {
      const text = document.querySelector('main')?.textContent ?? '';
      for (const forbidden of [
        'Проверяем доступ…',
        'Посмотреть статус',
        'Открыть историю',
        'Не удалось узнать, началось ли создание первой главы',
      ]) {
        if (text.includes(forbidden)) {
          // Только диагностические метки: личные данные в журнал не передаются.
          const record = Reflect.get(window, 'recordAuthoringFlash') as (
            text: string,
          ) => Promise<void>;
          void record(forbidden);
        }
      }
    };
    new MutationObserver(observe).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  await create.click();
  await expect(page.getByRole('button', { name: 'Создаём…' })).toBeDisabled();
  await expect(page.getByRole('form')).toBeVisible();
  await expect(page).toHaveURL(/\/stories\/new\/$/);
  accept.resolve();
  await expect(page).toHaveURL(operationPath);
  await expect(
    page.getByText('Глава появится здесь автоматически.'),
  ).toBeVisible();
  await expect(page.getByText(savedBook.chapter.text)).toHaveCount(0);
  const waitingPanel = page.getByRole('article');
  await expect(waitingPanel).toBeVisible();
  const waitingBox = await waitingPanel.boundingBox();
  checkReader.resolve();
  await expect(
    page.getByText('Глава появится здесь автоматически.'),
  ).toBeVisible();
  readOperation.resolve();
  await expect(page.getByText('Первая глава в очереди.')).toBeVisible();
  ready = true;
  await page.getByRole('button', { name: 'Проверить статус' }).click();
  await expect(page.getByText(savedBook.chapter.text)).toBeVisible();
  const readyBox = await page.getByRole('article').boundingBox();
  expect(readyBox?.x).toBe(waitingBox?.x);
  expect(readyBox?.width).toBe(waitingBox?.width);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await expect(page).toHaveURL(operationPath);
  expect(paths.filter((path) => path !== '/stories/new/')).toEqual([
    '/stories/creating/',
  ]);
  expect(forbiddenStates).toEqual([]);
  expect(workspaceReads).toBe(0);
  expect(starts).toBe(1);
  await page.reload();
  await expect(page.getByText(savedBook.chapter.text)).toBeVisible();
  expect(starts).toBe(1);
});

test('быстрый готовый ответ не требует обновлять форму или менять адрес книги', async ({
  page,
}) => {
  let workspaceReads = 0;
  let storyReads = 0;
  let started = false;
  await page.route('**/api/authoring/**', (route) => {
    const url = route.request().url();
    if (url.includes('/session/'))
      return route.fulfill({ json: accountSession });
    if (url.includes('/workspace/')) {
      workspaceReads++;
      return route.fulfill({
        json: {
          ...accountWorkspace,
          draft,
          operation: started ? completed : null,
        },
      });
    }
    if (url.includes('/start/')) {
      started = true;
      return route.fulfill({ json: completed });
    }
    if (url.includes('/operation/')) return route.fulfill({ json: completed });
    if (url.includes('/continuation/'))
      return route.fulfill({ json: continuationWorkspace });
    if (url.includes('/story/')) {
      storyReads++;
      return route.fulfill({ json: savedBook });
    }
    return route.abort();
  });
  await page.goto('/stories/new/');
  await expect(
    page.getByRole('button', { name: 'Создать первую главу' }),
  ).toBeEnabled();
  workspaceReads = 0;
  await page.getByRole('button', { name: 'Создать первую главу' }).click();
  await expect(page.getByText(savedBook.chapter.text)).toBeVisible();
  await expect(page).toHaveURL(operationPath);
  expect(workspaceReads).toBe(0);
  expect(storyReads).toBe(1);
  await page.goBack();
  await expect(
    page.getByRole('link', { name: 'Открыть историю' }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Начать другую историю' }),
  ).toBeEnabled();
});

test('отклонённый запуск оставляет сохранённую форму и объясняет причину', async ({
  page,
}) => {
  await page.route('**/api/authoring/session/', (route) =>
    route.fulfill({ json: accountSession }),
  );
  await page.route('**/api/authoring/workspace/', (route) =>
    route.fulfill({ json: { ...accountWorkspace, draft } }),
  );
  await page.route('**/api/authoring/start/', (route) =>
    route.fulfill({
      status: 409,
      json: { error: { code: 'INSUFFICIENT_BALANCE' } },
    }),
  );
  await page.goto('/stories/new/');
  await page.getByRole('button', { name: 'Создать первую главу' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'Для запуска нужна 1 глава на балансе.',
  );
  await expect(page.getByLabel('Название (обязательно)')).toHaveValue(
    savedBook.input.title,
  );
  await expect(page).toHaveURL(/\/stories\/new\/$/);
});

test('неизвестный исход не повторяется автоматически; сверка использует тот же ключ', async ({
  page,
}) => {
  const keys: (string | undefined)[] = [];
  await page.route('**/api/authoring/session/', (route) =>
    route.fulfill({ json: accountSession }),
  );
  await page.route('**/api/authoring/workspace/', (route) =>
    route.fulfill({ json: { ...accountWorkspace, draft } }),
  );
  await page.route('**/api/authoring/start/', (route) => {
    keys.push(route.request().headers()['idempotency-key']);
    return keys.length === 1
      ? route.fulfill({
          status: 503,
          json: { error: { code: 'SERVICE_UNAVAILABLE' } },
        })
      : route.fulfill({ json: operation });
  });
  await page.route('**/api/authoring/operation/?id=*', (route) =>
    route.fulfill({ json: operation }),
  );
  await page.goto('/stories/new/');
  await page.getByRole('button', { name: 'Создать первую главу' }).click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'Не удалось узнать, началось ли создание первой главы',
  );
  await expect(
    page.getByRole('button', { name: 'Создать первую главу' }),
  ).toBeDisabled();
  await page.reload();
  await expect(page.getByText(/Повторим тот же запрос/)).toContainText(
    'Дважды за неё не спишем',
  );
  expect(keys).toHaveLength(1);
  await page
    .getByRole('button', { name: 'Повторить запрос за 1 главу' })
    .click();
  await expect(page).toHaveURL(operationPath);
  await expect(
    page.getByRole('heading', { name: 'Создаём первую главу' }),
  ).toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBe(keys[0]);
});

test('ошибка генерации и истечение сессии не раскрывают текст книги', async ({
  page,
}) => {
  let signedIn = true;
  await page.route('**/api/authoring/session/', (route) =>
    route.fulfill({
      json: signedIn
        ? accountSession
        : { account: null, csrfToken: null, expiresAt: null },
    }),
  );
  await page.route('**/api/authoring/operation/?id=*', (route) =>
    route.fulfill({
      json: { ...operation, status: 'failed', failure: 'GENERATION_FAILED' },
    }),
  );
  await page.goto(operationPath);
  await expect(
    page.getByRole('heading', { name: 'Не удалось создать первую главу' }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Вернуться к форме' }),
  ).toHaveAttribute('href', '/stories/new/');
  signedIn = false;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(
    page.getByRole('heading', { name: 'Войди, чтобы продолжить' }),
  ).toBeVisible();
  await expect(page.getByText(savedBook.chapter.text)).toHaveCount(0);
});
