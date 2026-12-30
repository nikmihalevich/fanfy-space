import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  accountSession,
  savedBook,
  continuationWorkspace,
} from '../fixtures/authoring';

const draftId = '00000000-0000-4000-8000-000000000021';
const operationId = '00000000-0000-4000-8000-000000000022';
const chapterId = '00000000-0000-4000-8000-000000000023';
test('ссылка покупки из продолжения хранит книгу и главу даже без chapter в адресе', async ({
  page,
}) => {
  await setup(page);
  await page.route('**/api/authoring/sales-access/', (route) =>
    route.fulfill({ json: { visible: true, canOrder: true } }),
  );
  await page.goto(`/stories/${savedBook.id}/`);
  await expect(
    page.getByRole('link', { name: 'Купить главы' }),
  ).toHaveAttribute(
    'href',
    `/buy-chapters/?from=story&book=${savedBook.id}&chapter=${savedBook.chapter.id}`,
  );
});
async function setup(page: Page, unknown = false, unknownSave = false) {
  const book = {
    ...savedBook,
    revision: 1,
    chapters: [{ ...savedBook.chapter, number: 1 }],
  };
  const workspace = {
    ...continuationWorkspace,
    draft: {
      id: draftId,
      revision: 1,
      saveKey: draftId,
      input: { instructions: 'Дойти до маяка.' },
      operationId: null as string | null,
    },
    operation: null as {
      id: string;
      kind: string;
      targetStoryId: string;
      chapterNumber: number;
      requestKey: string;
      draftId: string;
      status: string;
      createdAt: string;
      result: { storyId: string; chapterId: string } | null;
      failure: string | null;
    } | null,
  };
  const starts: { key: string | undefined; body: unknown }[] = [];
  const saves: unknown[] = [];
  await page.route('**/api/authoring/**', (route) => {
    const request = route.request();
    const action = new URL(request.url()).pathname
      .split('/')
      .filter(Boolean)
      .at(-1);
    if (action === 'session') return route.fulfill({ json: accountSession });
    if (action === 'story') return route.fulfill({ json: book });
    if (action === 'continuation') return route.fulfill({ json: workspace });
    if (action === 'save-continuation') {
      const body = request.postDataJSON();
      saves.push(body);
      if (workspace.draft.saveKey !== body.saveKey)
        workspace.draft = {
          ...workspace.draft,
          revision: workspace.draft.revision + 1,
          saveKey: body.saveKey,
          input: body.input,
        };
      if (unknownSave && saves.length === 1)
        return route.fulfill({
          status: 503,
          json: { error: { code: 'SERVICE_UNAVAILABLE' } },
        });
      return route.fulfill({ json: workspace.draft });
    }
    if (action === 'start') {
      starts.push({
        key: request.headers()['idempotency-key'],
        body: request.postDataJSON(),
      });
      workspace.operation ??= {
        id: operationId,
        kind: 'continuation',
        targetStoryId: book.id,
        chapterNumber: 2,
        requestKey: starts[0]!.key!,
        draftId,
        status: 'queued',
        createdAt: '2026-12-15T00:00:00.000Z',
        result: null,
        failure: null,
      };
      workspace.draft.operationId = operationId;
      workspace.balance = { availableChapters: 6, reservedChapters: 1 };
      if (unknown && starts.length === 1)
        return route.fulfill({
          status: 503,
          json: { error: { code: 'SERVICE_UNAVAILABLE' } },
        });
      return route.fulfill({ status: 202, json: workspace.operation });
    }
    return route.abort();
  });
  return {
    starts,
    saves,
    finish(failed = false) {
      workspace.operation!.status = failed ? 'failed' : 'succeeded';
      workspace.operation!.failure = failed ? 'GENERATION_FAILED' : null;
      workspace.balance.reservedChapters = 0;
      if (failed) {
        workspace.balance.availableChapters++;
        return;
      }
      workspace.operation!.result = { storyId: book.id, chapterId };
      book.chapters.push({
        id: chapterId,
        number: 2,
        text: 'Вторая сохранённая глава у маяка.',
      });
      book.revision++;
      workspace.storyRevision++;
      workspace.latestChapterId = chapterId;
      workspace.nextChapterNumber = 3;
      workspace.draft.revision++;
      workspace.draft.input = { instructions: '' };
    },
  };
}

test('продолжение: результат появляется на месте ожидания, reload не запускает новую главу', async ({
  page,
}) => {
  const api = await setup(page);
  await page.goto(`/stories/${savedBook.id}/`);
  await expect(page.getByLabel('Что произойдёт дальше?')).toHaveValue(
    'Дойти до маяка.',
  );
  await page
    .getByRole('button', { name: 'Продолжить историю', exact: true })
    .click();
  await expect(
    page.getByText('Создаётся глава 2', { exact: true }),
  ).toBeVisible();
  const article = page.getByRole('article');
  await expect(article).toBeVisible();
  const waiting = await article.boundingBox();
  expect(waiting).not.toBeNull();
  api.finish();
  await expect(
    page.getByText('Вторая сохранённая глава у маяка.'),
  ).toBeVisible();
  await expect(page.getByLabel('Что произойдёт дальше?')).toHaveValue('');
  await expect(
    page.getByText('Книга сохранена с намерением публикации.', {
      exact: false,
    }),
  ).toHaveCount(0);
  await expect(article).toBeVisible();
  const ready = await article.boundingBox();
  expect(ready).not.toBeNull();
  expect(ready?.x).toBe(waiting?.x);
  expect(ready?.width).toBe(waiting?.width);
  await page.reload();
  await expect(
    page.getByText('Вторая сохранённая глава у маяка.'),
  ).toBeVisible();
  expect(api.starts).toHaveLength(1);
});

test('продолжение: старая глава остаётся без уведомлений после успеха, reload и повторного входа на страницу', async ({
  page,
}) => {
  const api = await setup(page);
  await page.goto(`/stories/${savedBook.id}/`);
  await page
    .getByRole('button', { name: 'Продолжить историю', exact: true })
    .click();
  await expect(
    page.getByText('Создаётся глава 2', { exact: true }),
  ).toBeVisible();
  await page.goto(`/stories/${savedBook.id}/?chapter=${savedBook.chapter.id}`);
  api.finish();
  const next = page.getByRole('link', { name: 'Далее', exact: true }).first();
  await expect(next).toHaveAttribute(
    'href',
    `/stories/${savedBook.id}/?chapter=${chapterId}#chapter-heading`,
  );
  await expect(
    page.getByRole('link', { name: 'Новая глава готова' }),
  ).toHaveCount(0);
  await expect(page.getByText(savedBook.chapter.text)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(savedBook.chapter.id));
  await expect(page.getByLabel('Что произойдёт дальше?')).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('status')).toHaveCount(0);
  for (let reload = 0; reload < 2; reload++) {
    await page.reload();
    await expect(page.getByText(savedBook.chapter.text)).toBeVisible();
    await expect(page.getByRole('main').getByRole('status')).toHaveCount(0);
  }
  await next.click();
  await expect(
    page.getByText('Вторая сохранённая глава у маяка.'),
  ).toBeVisible();
  await page.getByRole('button', { name: /Добавить пожелания/ }).click();
  await expect(page.getByLabel('Что произойдёт дальше?')).toBeFocused();
  await page.goto(`/stories/${savedBook.id}/?chapter=${savedBook.chapter.id}`);
  await expect(page.getByText(savedBook.chapter.text)).toBeVisible();
  await expect(page.getByRole('main').getByRole('status')).toHaveCount(0);
  await expect(page.getByLabel('Что произойдёт дальше?')).toHaveCount(0);
  expect(api.starts).toHaveLength(1);
});

test('продолжение: проверка находит принятый запрос без нового запуска', async ({
  page,
}) => {
  const api = await setup(page, true);
  await page.goto(`/stories/${savedBook.id}/`);
  await page
    .getByRole('button', { name: 'Продолжить историю', exact: true })
    .click();
  await page.getByRole('button', { name: 'Проверить статус' }).click();
  await expect(
    page.getByText('Создаётся глава 2', { exact: true }),
  ).toBeVisible();
  expect(api.starts).toHaveLength(1);
});

test('продолжение: неизвестный старт сверяется только явно тем же ключом', async ({
  page,
}) => {
  const api = await setup(page, true);
  await page.goto(`/stories/${savedBook.id}/`);
  await page
    .getByRole('button', { name: 'Продолжить историю', exact: true })
    .click();
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'Не удалось узнать, началось ли создание главы. Проверить статус можно бесплатно.',
  );
  await expect(page.getByLabel('Что произойдёт дальше?')).toBeDisabled();
  expect(api.starts).toHaveLength(1);
  await page
    .getByRole('button', { name: 'Повторить запрос за 1 главу' })
    .click();
  await expect(
    page.getByText('Создаётся глава 2', { exact: true }),
  ).toBeVisible();
  expect(api.starts).toHaveLength(2);
  expect(api.starts[0]).toEqual(api.starts[1]);
});

test('продолжение: технический неуспех сохраняет пожелания для исправления', async ({
  page,
}) => {
  const api = await setup(page);
  await page.goto(`/stories/${savedBook.id}/`);
  await page
    .getByRole('button', { name: 'Продолжить историю', exact: true })
    .click();
  await expect(
    page.getByText('Создаётся глава 2', { exact: true }),
  ).toBeVisible();
  api.finish(true);
  await expect(page.getByLabel('Что произойдёт дальше?')).toHaveValue(
    'Дойти до маяка.',
  );
  await expect(page.getByText('1 глава', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Продолжить историю', exact: true }),
  ).toBeEnabled();
  await page.getByLabel('Что произойдёт дальше?').fill('Изменённые пожелания');
  await expect(page.locator('#continuation-save')).toHaveText('Сохранено');
  expect(api.starts).toHaveLength(1);
});

test('продолжение: потерянное подтверждение автосохранения восстанавливается после reload с прежним ключом', async ({
  page,
}) => {
  const api = await setup(page, false, true);
  await page.goto(`/stories/${savedBook.id}/`);
  await page
    .getByLabel('Что произойдёт дальше?')
    .fill('Новая сохранённая версия');
  await expect(page.locator('#continuation-save')).toContainText(
    'Не удалось подтвердить сохранение',
  );
  expect(api.saves).toHaveLength(1);
  await page.reload();
  await expect(page.getByLabel('Что произойдёт дальше?')).toHaveValue(
    'Новая сохранённая версия',
  );
  await expect(
    page.getByRole('button', { name: 'Повторить сохранение' }),
  ).toBeVisible();
  expect(api.saves).toHaveLength(1);
  await page.getByRole('button', { name: 'Повторить сохранение' }).click();
  await expect(page.locator('#continuation-save')).toHaveText('Сохранено');
  expect(api.saves).toHaveLength(2);
  expect(api.saves[0]).toEqual(api.saves[1]);
  expect(api.starts).toHaveLength(0);
});
