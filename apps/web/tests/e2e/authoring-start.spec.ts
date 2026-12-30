import { expect, test } from '@playwright/test';
import { emptyCreationInput } from '@fanfy/api-contracts/authoring';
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

test('гость заполняет форму и переносит её только по подтверждению после входа', async ({
  page,
  isMobile,
}) => {
  await mockAuthoring(page);
  let signedIn = false;
  const writes: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/authoring/') && request.method() !== 'GET')
      writes.push(request.url());
  });
  await page.route('**/api/authoring/session/', (route) =>
    route.fulfill({
      json: signedIn
        ? accountSession
        : { account: null, csrfToken: null, expiresAt: null },
    }),
  );
  await page.route('**/api/authoring/workspace/', (route) =>
    route.fulfill({ json: { ...accountWorkspace, draft } }),
  );
  await page.goto('/my-stories/');
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('link', { name: 'Мои истории' })).toHaveCount(0);
  const hero = page.getByRole('region', {
    name: 'Любимые миры. Твои истории.',
  });
  const create = hero.getByRole('link', { name: 'Создать историю' });
  if (isMobile)
    expect((await create.boundingBox())?.width).toBe(
      (await hero.getByRole('link', { name: 'Читать истории' }).boundingBox())
        ?.width,
    );
  await create.click();
  const title = page.locator('#creation-title');
  await title.fill('Путь домой');
  await page.getByLabel('Фандом', { exact: true }).fill('Свой мир');
  await page.locator('#creation-world').fill('Ночь у реки');
  await page.getByRole('button', { name: 'Создать первую главу' }).click();
  const dialog = page.getByRole('dialog', {
    name: 'Войди, чтобы создать главу',
  });
  await expect(dialog.getByText('10 глав бесплатно')).toBeVisible();
  await dialog.getByRole('button', { name: 'Не сейчас' }).click();
  await expect(title).toHaveValue('Путь домой');
  await page.reload();
  await expect(title).toHaveValue('Путь домой');
  signedIn = true;
  await page.evaluate(() =>
    window.dispatchEvent(new Event('fanfy:session-changed')),
  );
  await expect(title).toHaveValue(draft.input.title);
  await expect(page.getByText(/Гостевой текст заменит/)).toBeVisible();
  expect(writes).toEqual([]);
  await page.getByRole('button', { name: 'Перенести текст' }).click();
  await expect(title).toHaveValue('Путь домой');
  await expect(page.locator('#creation-world')).toHaveValue('Ночь у реки');
});
test('гостевая копия переживает сбой обеих записей и удаляется после подтверждения сервера', async ({
  page,
}) => {
  await mockAuthoring(page);
  const key = 'fanfy:guest-creation:v1';
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (this === localStorage && name.startsWith('fanfy:creation-backup:'))
        throw new DOMException('Quota exceeded', 'QuotaExceededError');
      write.call(this, name, value);
    };
  });
  const confirm = Promise.withResolvers<void>();
  await page.route('**/api/authoring/save/', async (route) => {
    await confirm.promise;
    const { input, saveKey } = route.request().postDataJSON();
    return route.fulfill({ json: { ...draft, input, saveKey } });
  });
  await page.route('**/api/authoring/save/', (route) => route.abort(), {
    times: 1,
  });
  await page.goto('/stories/new/');
  await page.evaluate(
    ({ key, input }) => sessionStorage.setItem(key, JSON.stringify(input)),
    { key, input: draft.input },
  );
  await page.reload();
  const transfer = page.getByRole('button', { name: 'Перенести текст' });
  const failed = page.waitForEvent('requestfailed', (request) =>
    request.url().endsWith('/api/authoring/save/'),
  );
  await transfer.click();
  await failed;
  const read = () => page.evaluate((key) => sessionStorage.getItem(key), key);
  expect(await read()).toContain(draft.input.title);
  page.on('dialog', (dialog) => dialog.accept());
  await page.reload();
  await transfer.click();
  await expect(page.locator('#creation-title')).toHaveValue(draft.input.title);
  expect(await read()).toContain(draft.input.title);
  confirm.resolve();
  await expect.poll(read).toBeNull();
});

test('ответ на предыдущее сохранение не удаляет гостевой текст', async ({
  page,
}) => {
  await mockAuthoring(page);
  const key = 'fanfy:guest-creation:v1';
  const first = Promise.withResolvers<void>();
  const second = Promise.withResolvers<void>();
  const saving = Promise.withResolvers<void>();
  const imported = Promise.withResolvers<void>();
  await page.route('**/api/authoring/save/', async (route) => {
    const { input, saveKey, expectedRevision } = route.request().postDataJSON();
    if (expectedRevision === 0) {
      saving.resolve();
      await first.promise;
    } else {
      imported.resolve();
      await second.promise;
    }
    return route.fulfill({
      json: { ...draft, revision: expectedRevision + 1, input, saveKey },
    });
  });
  await page.goto('/stories/new/');
  await page.evaluate(
    ({ key, input }) => sessionStorage.setItem(key, JSON.stringify(input)),
    { key, input: draft.input },
  );
  await page.reload();
  await page.locator('#creation-title').fill('До переноса');
  await saving.promise;
  await page.getByRole('button', { name: 'Перенести текст' }).click();
  first.resolve();
  await imported.promise;
  const read = () => page.evaluate((key) => sessionStorage.getItem(key), key);
  expect(await read()).toContain(draft.input.title);
  second.resolve();
  await expect.poll(read).toBeNull();
});

const operationPath = `/stories/creating/?operation=${operation.id}`;

test('на телефоне кнопка гостя остаётся над меню и возвращается в форму без дубликата', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.route('**/api/authoring/session/', (route) =>
    route.fulfill({
      json: { account: null, csrfToken: null, expiresAt: null },
    }),
  );
  await page.goto('/stories/new/');
  const action = page.getByRole('button', { name: 'Создать первую главу' });
  await page.locator('#creation-title').fill('Луна');
  await page.getByLabel('Фандом', { exact: true }).fill('Свой мир');
  await expect(action).not.toBeInViewport();
  await page.locator('#creation-world').fill('Погасли звёзды.');
  await page.locator('#creation-world').blur();
  await expect(action).toBeInViewport({ ratio: 1 });
  const nav = await page.locator('#workspace-links').boundingBox();
  const box = await action.boundingBox();
  expect(box?.height).toBe(48);
  expect(box!.y + box!.height).toBeLessThan(nav!.y);
  await action.click();
  await page.getByRole('button', { name: 'Не сейчас' }).click();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect
    .poll(() => action.evaluate((el) => el.getBoundingClientRect().top))
    .toBeLessThan(box!.y - 60);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(action).toBeInViewport({ ratio: 1 });
  await page.locator('#creation-title').fill('  ');
  await expect(action).not.toBeInViewport();
});

test('на телефоне переход к подтверждению не запускает генерацию', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mockAuthoring(page);
  await page.route('**/api/authoring/workspace/', (route) =>
    route.fulfill({ json: { ...accountWorkspace, draft } }),
  );
  const starts: string[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/api/authoring/start/'))
      starts.push(request.url());
  });
  await page.goto('/stories/new/');
  const jump = page.getByRole('button', { name: 'К подтверждению' });
  await expect(jump).toBeInViewport();
  await jump.click();
  await expect(jump).toBeHidden();
  await expect(
    page.getByRole('complementary', { name: 'Первая глава' }),
  ).toBeFocused();
  await expect(page.getByText(/Стоимость: 1 глава/)).toBeInViewport();
  expect(starts).toEqual([]);
});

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

test('после потери ответа новой формы проверяем текущий черновик без повторной записи', async ({
  page,
}) => {
  await mockAuthoring(page);
  let writes = 0;
  await page.route('**/api/authoring/workspace/', (route) =>
    route.fulfill({
      json: {
        ...accountWorkspace,
        draft: writes
          ? {
              ...draft,
              revision: 3,
              input: { ...draft.input, title: 'Вторая история' },
            }
          : draft,
        operation: writes ? null : completed,
      },
    }),
  );
  await page.route('**/api/authoring/new/', (route) => {
    writes++;
    return route.abort();
  });
  await page.goto('/stories/new/');
  await page.getByRole('button', { name: 'Попробовать снова' }).click();
  await expect(page.getByLabel('Название (обязательно)')).toHaveValue(
    'Вторая история',
  );
  expect(writes).toBe(1);
});

test('переход к покупке из формы сохраняет свежий ввод в текущей вкладке', async ({
  page,
}) => {
  await mockAuthoring(page);
  await page.route('**/api/authoring/sales-access/', (route) =>
    route.fulfill({ json: { visible: true, canOrder: true } }),
  );
  let world = '';
  await page.route('**/api/authoring/save/', (route) => {
    const body = route.request().postDataJSON();
    world = body.input.world;
    return route.fulfill({
      json: { ...draft, input: body.input, saveKey: body.saveKey },
    });
  });
  await page.goto('/stories/new/');
  const link = page.getByRole('link', { name: 'Купить главы' });
  await expect(link).toBeVisible();
  await page.locator('#creation-world').fill('Новый мир');
  await link.click();
  await expect(page).toHaveURL('/buy-chapters/?from=story&target=new');
  expect(world).toBe('Новый мир');
});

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
  let newForms = 0;
  await page.route('**/api/authoring/**', (route) => {
    const url = route.request().url();
    if (url.endsWith('/authoring/new/')) {
      newForms++;
      const body = route.request().postDataJSON();
      expect(body.expectedRevision).toBe(draft.revision);
      return route.fulfill({
        json: {
          ...draft,
          revision: 2,
          saveKey: body.saveKey,
          input: emptyCreationInput('ru'),
        },
      });
    }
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
  await expect(page.getByLabel('Название (обязательно)')).toHaveValue('');
  await expect(page.getByText('Начать другую историю')).toHaveCount(0);
  expect(newForms).toBe(1);
  expect(storyReads).toBe(1);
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
