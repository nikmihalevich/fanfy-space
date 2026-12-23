import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import {
  continuationWorkspaceSchema,
  operationSchema,
  savedStorySchema,
} from '@fanfy/api-contracts/authoring';
import {
  accountSession,
  continuationWorkspace,
  ownedBook,
  savedBook,
} from '../fixtures/authoring';

const draftId = '00000000-0000-4000-8000-000000000031';
const operationId = '00000000-0000-4000-8000-000000000032';
const candidateId = '00000000-0000-4000-8000-000000000033';
const latestId = '00000000-0000-4000-8000-000000000034';
const original = 'Старая вторая глава остаётся действующей.';
const alternative = 'Другой вариант второй главы — письмо под дверью.';
async function setup(
  page: Page,
  unknownDecision = false,
  unknownStart = false,
  deferChoiceRefresh = false,
) {
  const choiceRefresh = Promise.withResolvers<void>();
  const book = savedStorySchema.parse({
    ...savedBook,
    revision: 2,
    chapters: [
      { ...savedBook.chapter, number: 1 },
      { id: latestId, number: 2, text: original },
    ],
  });
  const workspace = continuationWorkspaceSchema.parse({
    ...continuationWorkspace,
    storyRevision: 2,
    latestChapterId: latestId,
    nextChapterNumber: 3,
    draft: {
      id: latestId,
      revision: 1,
      saveKey: latestId,
      input: { instructions: 'Пожелания продолжения' },
      operationId: null,
    },
    rewrite: {
      draft: {
        id: draftId,
        revision: 1,
        saveKey: draftId,
        input: { instructions: 'Больше диалогов' },
        operationId: null,
      },
      operation: null,
      candidate: null,
    },
  });
  const rewrite = workspace.rewrite!;
  const starts: { key: string | undefined; body: unknown }[] = [];
  const decisions: unknown[] = [];
  const saves: unknown[] = [];
  let loseSaveResponse = false;
  await page.route('**/api/authoring/**', (route) => {
    const request = route.request();
    const action = new URL(request.url()).pathname
      .split('/')
      .filter(Boolean)
      .at(-1);
    if (action === 'session') return route.fulfill({ json: accountSession });
    if (action === 'story') return route.fulfill({ json: book });
    if (action === 'continuation') {
      if (deferChoiceRefresh && decisions.length)
        return choiceRefresh.promise.then(() =>
          route.fulfill({ json: workspace }),
        );
      return route.fulfill({ json: workspace });
    }
    if (action === 'stories')
      return route.fulfill({
        json: {
          accountId: accountSession.account.id,
          items: [
            {
              ...ownedBook,
              chapterCount: 2,
              rewrite: rewrite.operation,
              pendingCandidate:
                rewrite.candidate?.choice === null
                  ? { id: candidateId, chapterId: latestId }
                  : null,
            },
          ],
          pendingCreation: null,
          nextCursor: null,
        },
      });
    if (action === 'save-rewrite' || action === 'save-continuation') {
      const body = request.postDataJSON();
      saves.push({ action, body });
      const current =
        action === 'save-rewrite' ? rewrite.draft! : workspace.draft!;
      if (current.saveKey !== body.saveKey) {
        current.revision++;
        current.saveKey = body.saveKey;
        current.input = body.input;
      }
      if (loseSaveResponse) {
        loseSaveResponse = false;
        return route.fulfill({
          status: 503,
          json: { error: { code: 'SERVICE_UNAVAILABLE' } },
        });
      }
      return route.fulfill({ json: current });
    }
    if (action === 'start') {
      starts.push({
        key: request.headers()['idempotency-key'],
        body: request.postDataJSON(),
      });
      const rewriting = request.postDataJSON().kind === 'rewrite';
      const operation =
        (rewriting ? rewrite.operation : workspace.operation) ??
        operationSchema.parse({
          id: operationId,
          kind: rewriting ? 'rewrite' : 'continuation',
          requestKey: starts[0]!.key,
          draftId: rewriting ? draftId : latestId,
          targetStoryId: book.id,
          baseChapterId: latestId,
          chapterNumber: rewriting ? 2 : 3,
          status: 'queued',
          createdAt: '2026-12-15T00:00:00.000Z',
          result: null,
          failure: null,
        });
      if (rewriting) {
        rewrite.operation = operation;
        rewrite.draft!.operationId = operationId;
      } else {
        workspace.operation = operation;
        workspace.draft!.operationId = operationId;
      }
      workspace.balance = { availableChapters: 6, reservedChapters: 1 };
      if (unknownStart && starts.length === 1)
        return route.fulfill({
          status: 503,
          json: { error: { code: 'SERVICE_UNAVAILABLE' } },
        });
      return route.fulfill({ status: 202, json: operation });
    }
    if (action === 'decide-candidate') {
      const body = request.postDataJSON();
      decisions.push(body);
      if (
        rewrite.candidate!.choice &&
        rewrite.candidate!.choice !== body.choice
      )
        return route.fulfill({
          status: 409,
          json: { error: { code: 'CANDIDATE_DECISION_CONFLICT' } },
        });
      if (!rewrite.candidate!.choice) {
        rewrite.candidate!.choice = body.choice;
        if (body.choice === 'accept') book.chapters[1]!.text = alternative;
        book.revision++;
        workspace.storyRevision++;
      }
      if (unknownDecision && decisions.length === 1)
        return route.fulfill({
          status: 503,
          json: { error: { code: 'SERVICE_UNAVAILABLE' } },
        });
      return route.fulfill({ json: rewrite.candidate });
    }
    return route.abort();
  });
  return {
    book,
    workspace,
    starts,
    saves,
    decisions,
    loseNextSaveResponse: () => {
      loseSaveResponse = true;
    },
    releaseChoiceRefresh: () => choiceRefresh.resolve(),
    finish(failed = false) {
      rewrite.operation!.status = failed ? 'failed' : 'succeeded';
      workspace.balance.reservedChapters = 0;
      if (failed) {
        workspace.balance.availableChapters++;
        rewrite.operation!.failure = 'GENERATION_FAILED';
        return;
      }
      rewrite.operation!.result = {
        storyId: book.id,
        chapterId: latestId,
        candidateId,
      };
      rewrite.candidate = {
        id: candidateId,
        chapterId: latestId,
        originalText: original,
        text: alternative,
        choice: null,
      };
      rewrite.draft!.revision++;
      rewrite.draft!.input = { instructions: '' };
      book.revision++;
      workspace.storyRevision++;
    },
  };
}
async function openRewrite(page: Page) {
  await page.goto(`/stories/${savedBook.id}/?chapter=${latestId}`);
  await page
    .getByRole('button', { name: 'Переписать главу', exact: true })
    .click();
}
async function startRewrite(page: Page) {
  await openRewrite(page);
  await page
    .getByRole('button', { name: 'Подготовить новый вариант', exact: true })
    .click();
}

test('переписывание: отдельные автосохранённые пожелания не заменяют продолжение', async ({
  page,
}) => {
  const api = await setup(page);
  await openRewrite(page);
  await expect(page.getByLabel('Что изменить?')).toHaveValue('Больше диалогов');
  await page.getByLabel('Что изменить?').fill('Изменить развязку');
  await expect(page.locator('#rewrite-save')).toHaveText('Сохранено');
  await page.getByRole('button', { name: 'Вернуться к продолжению' }).click();
  await expect(page.getByLabel('Что произойдёт дальше?')).toHaveValue(
    'Пожелания продолжения',
  );
  await page.reload();
  await page
    .getByRole('button', { name: 'Переписать главу', exact: true })
    .click();
  await expect(page.getByLabel('Что изменить?')).toHaveValue(
    'Изменить развязку',
  );
  expect(api.starts).toHaveLength(0);
});
test('переписывание: старый текст доступен в ожидании; сравнение и отказ не меняют главу', async ({
  page,
}) => {
  const api = await setup(page);
  await startRewrite(page);
  await expect(
    page.getByText('Готовим новый вариант', { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(original, { exact: true })).toBeVisible();
  api.finish();
  await expect(page.getByText(alternative, { exact: true })).toBeVisible();
  await page
    .getByRole('button', { name: 'Текущий текст', exact: true })
    .click();
  await expect(page.getByText(original, { exact: true })).toBeVisible();
  await expect(page.getByText(alternative, { exact: true })).toHaveCount(0);
  await page
    .getByRole('button', { name: 'Новый вариант', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Оставить текущий текст', exact: true })
    .click();
  await expect(page.getByText(original, { exact: true })).toBeVisible();
  await expect(page.getByLabel('Что произойдёт дальше?')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(latestId));
  expect(api.book.chapters).toHaveLength(2);
  expect(api.decisions).toHaveLength(1);
  expect(api.workspace.balance.availableChapters).toBe(6);
});
test('переписывание: кандидат переживает reload и открывается с карточки; принятие сохраняет ссылку', async ({
  page,
}) => {
  const api = await setup(page);
  await startRewrite(page);
  api.finish();
  await page.goto('/my-stories/');
  await expect(page.getByText('Новый вариант ждёт выбора')).toBeVisible();
  await page.getByRole('link', { name: ownedBook.title, exact: true }).click();
  await expect(page.getByText(alternative, { exact: true })).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Использовать новый вариант' }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Использовать новый вариант' })
    .click();
  await expect(page.getByLabel('Что произойдёт дальше?')).toBeVisible();
  await expect(page.getByText(alternative, { exact: true })).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Глава 2', exact: true }),
  ).toBeVisible();
  await expect(page.getByText(alternative, { exact: true })).toBeVisible();
  expect(api.starts).toHaveLength(1);
  expect(api.decisions).toHaveLength(1);
  expect(api.book.chapters).toHaveLength(2);
});
for (const [choice, other, confirm] of [
  [
    'Использовать новый вариант',
    'Оставить текущий текст',
    'Подтвердить новый вариант',
  ],
  [
    'Оставить текущий текст',
    'Использовать новый вариант',
    'Подтвердить текущий текст',
  ],
] as const) {
  test(`переписывание: после потери ответа и перезагрузки можно только ${confirm}`, async ({
    page,
  }) => {
    const api = await setup(page, true);
    await startRewrite(page);
    api.finish();
    await page.getByRole('button', { name: choice }).click();
    await expect(page.getByRole('main').getByRole('alert')).toContainText(
      'Не удалось подтвердить выбор',
    );
    await expect(page.getByRole('button', { name: other })).toBeDisabled();
    await page.reload();
    await expect(page.getByRole('main').getByRole('alert')).toContainText(
      'Не удалось подтвердить выбор',
    );
    await expect(
      page.getByRole('button', { name: 'Продолжить историю', exact: true }),
    ).toHaveCount(0);
    expect(api.decisions).toHaveLength(1);
    await page.getByRole('button', { name: confirm }).click();
    await expect(page.getByLabel('Что произойдёт дальше?')).toBeVisible();
    expect(api.decisions).toHaveLength(2);
    expect(api.decisions[0]).toEqual(api.decisions[1]);
    expect(api.starts).toHaveLength(1);
  });
}
test('переписывание: готовность не переключает чтение предыдущей главы', async ({
  page,
}) => {
  const api = await setup(page);
  await startRewrite(page);
  await page.goto(`/stories/${savedBook.id}/?chapter=${savedBook.chapter.id}`);
  api.finish();
  await expect(page.getByRole('main').getByRole('status')).toHaveCount(0);
  await expect(page.getByText(savedBook.chapter.text)).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Использовать новый вариант' }),
  ).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(savedBook.chapter.text)).toBeVisible();
  await page.getByRole('link', { name: 'Далее', exact: true }).first().click();
  await expect(page.getByText(alternative, { exact: true })).toBeVisible();
});
test('переписывание: неизвестный запуск требует явной сверки с прежним ключом', async ({
  page,
}) => {
  const api = await setup(page, false, true);
  await startRewrite(page);
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'Не удалось узнать, началась ли работа над новым вариантом. Проверить статус можно бесплатно.',
  );
  await expect(page.getByLabel('Что изменить?')).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Вернуться к продолжению' }),
  ).toBeDisabled();
  expect(api.starts).toHaveLength(1);
  await page
    .getByRole('button', { name: 'Повторить запрос за 1 главу' })
    .click();
  await expect(
    page.getByText('Готовим новый вариант', { exact: true }),
  ).toBeVisible();
  expect(api.starts).toHaveLength(2);
  expect(api.starts[0]).toEqual(api.starts[1]);
});
test('переписывание: ошибка возвращает форму с пожеланиями и прежним текстом', async ({
  page,
}) => {
  const api = await setup(page);
  await startRewrite(page);
  api.finish(true);
  await expect(page.getByLabel('Что изменить?')).toHaveValue('Больше диалогов');
  await expect(page.getByText(original, { exact: true })).toBeVisible();
  await expect(
    page.getByRole('button', {
      name: 'Подготовить новый вариант',
      exact: true,
    }),
  ).toBeEnabled();
  expect(api.workspace.balance.availableChapters).toBe(7);
});

test('переписывание: длинный текст, четыре языка, темы и крупный шрифт не ломают сравнение', async ({
  page,
}) => {
  const api = await setup(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await startRewrite(page);
  api.finish();
  const text = `Текст кандидата ${'длинноеслово'.repeat(150)}`;
  api.workspace.rewrite!.candidate!.text = text;
  await expect(page.getByText(text, { exact: true })).toBeVisible();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '24px';
  });
  for (const language of [
    'Русский',
    'English',
    'Español',
    'Português (Brasil)',
  ]) {
    await page
      .getByRole('button', {
        name: /Выбрать язык интерфейса|Choose interface language|Elegir idioma de la interfaz|Escolher idioma da interface/,
      })
      .click();
    await page
      .getByRole('menuitemradio', { name: language, exact: true })
      .click();
    for (const theme of ['light', 'dark']) {
      await page.evaluate((theme) => {
        document.documentElement.dataset.theme = theme;
      }, theme);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await expect(page.getByText(text, { exact: true })).toBeVisible();
    }
  }
  expect(api.decisions).toHaveLength(0);
  expect(api.starts).toHaveLength(1);
});

test('переписывание: после выбора новый запуск ждёт актуальную ревизию книги', async ({
  page,
}) => {
  const api = await setup(page, false, false, true);
  await startRewrite(page);
  api.finish();
  await page
    .getByRole('button', { name: 'Оставить текущий текст', exact: true })
    .click();
  await expect(
    page.getByText('Сохраняем выбранный вариант…', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Продолжить историю', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', {
      name: 'Подготовить новый вариант',
      exact: true,
    }),
  ).toHaveCount(0);
  api.releaseChoiceRefresh();
  await expect(page.getByLabel('Что произойдёт дальше?')).toBeVisible();
  await page
    .getByRole('button', { name: 'Переписать главу', exact: true })
    .click();
  await page
    .getByRole('button', { name: 'Подготовить новый вариант', exact: true })
    .click();
  await expect.poll(() => api.starts.length).toBe(2);
  expect(api.starts[1]?.body).toMatchObject({
    expectedStoryRevision: 4,
    expectedRevision: 2,
  });
});

for (const kind of ['continuation', 'rewrite'] as const) {
  test(`формы: скрытое автосохранение ${kind} не переключает выбранный режим`, async ({
    page,
  }) => {
    const api = await setup(page);
    const gate = Promise.withResolvers<void>();
    await page.route(`**/api/authoring/save-${kind}/**`, async (route) => {
      await gate.promise;
      await route.fallback();
    });
    await page.goto(`/stories/${savedBook.id}/?chapter=${latestId}`);
    if (kind === 'rewrite')
      await page
        .getByRole('button', { name: 'Переписать главу', exact: true })
        .click();
    const source =
      kind === 'rewrite' ? 'Что изменить?' : 'Что произойдёт дальше?';
    const target =
      kind === 'rewrite' ? 'Что произойдёт дальше?' : 'Что изменить?';
    const request = page.waitForRequest(`**/api/authoring/save-${kind}/**`);
    await page.getByLabel(source).fill('Пожелания перед переключением');
    await page
      .getByRole('button', {
        name:
          kind === 'rewrite' ? 'Вернуться к продолжению' : 'Переписать главу',
        exact: true,
      })
      .click();
    try {
      await request;
      await expect(page.getByLabel(target)).toBeVisible();
      await expect(page.getByLabel(target)).toBeFocused();
      gate.resolve();
      await expect.poll(() => api.saves.length).toBe(1);
      await expect(page.getByLabel(target)).toBeVisible();
      expect(api.starts).toHaveLength(0);
    } finally {
      gate.resolve();
    }
  });

  test(`формы: явный запуск ${kind} показывает создание, блокирует переключение и не повторяется`, async ({
    page,
  }) => {
    const api = await setup(page);
    const gate = Promise.withResolvers<void>();
    await page.route('**/api/authoring/start/', async (route) => {
      await gate.promise;
      await route.fallback();
    });
    await page.goto(`/stories/${savedBook.id}/?chapter=${latestId}`);
    if (kind === 'rewrite')
      await page
        .getByRole('button', { name: 'Переписать главу', exact: true })
        .click();
    const request = page.waitForRequest('**/api/authoring/start/');
    await page
      .getByRole('button', {
        name:
          kind === 'rewrite'
            ? 'Подготовить новый вариант'
            : 'Продолжить историю',
        exact: true,
      })
      .click();
    try {
      await request;
      await expect(
        page.getByRole('button', {
          name:
            kind === 'rewrite' ? 'Готовим новый вариант…' : 'Создаём главу…',
          exact: true,
        }),
      ).toBeDisabled();
      await expect(
        page.getByRole('button', {
          name:
            kind === 'rewrite' ? 'Вернуться к продолжению' : 'Переписать главу',
          exact: true,
        }),
      ).toBeDisabled();
      await expect(
        page.getByRole('button', { name: 'Проверить статус' }),
      ).toHaveCount(0);
    } finally {
      gate.resolve();
    }
    await expect.poll(() => api.starts.length).toBe(1);
  });
}

test('формы: автосохранение не изображает запуск генерации и не блокирует смену режима', async ({
  page,
}) => {
  const api = await setup(page);
  const gate = Promise.withResolvers<void>();
  await page.route('**/api/authoring/save-continuation/**', async (route) => {
    await gate.promise;
    await route.fallback();
  });
  await page.goto(`/stories/${savedBook.id}/?chapter=${latestId}`);
  const request = page.waitForRequest('**/api/authoring/save-continuation/**');
  await page.getByLabel('Что произойдёт дальше?').fill('Отправиться к маяку');
  try {
    await request;
    await expect(page.locator('#continuation-save')).toHaveText('Сохраняем…');
    await expect(
      page.getByRole('button', { name: 'Продолжить историю', exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole('button', { name: 'Создаём…', exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Переписать главу', exact: true }),
    ).toBeEnabled();
    expect(api.starts).toHaveLength(0);
  } finally {
    gate.resolve();
  }
});

test('формы: потерянное сохранение допускает местный ввод и переключение, сверяет старый снимок до нового', async ({
  page,
}) => {
  const api = await setup(page);
  api.loseNextSaveResponse();
  await page.goto(`/stories/${savedBook.id}/?chapter=${latestId}`);
  await page.getByLabel('Что произойдёт дальше?').fill('Первый снимок');
  await expect(page.locator('#continuation-save')).toContainText(
    'Не удалось подтвердить сохранение',
  );
  await expect(page.getByLabel('Что произойдёт дальше?')).toBeEnabled();
  await page.getByLabel('Что произойдёт дальше?').fill('Новый местный ввод');
  await page
    .getByRole('button', { name: 'Переписать главу', exact: true })
    .click();
  await expect(page.getByLabel('Что изменить?')).toHaveValue('Больше диалогов');
  await page.getByRole('button', { name: 'Вернуться к продолжению' }).click();
  await expect(page.getByLabel('Что произойдёт дальше?')).toHaveValue(
    'Новый местный ввод',
  );
  await expect(
    page.getByRole('button', { name: 'Продолжить историю', exact: true }),
  ).toBeDisabled();
  expect(api.saves).toHaveLength(1);
  await page.reload();
  await expect(page.getByLabel('Что произойдёт дальше?')).toHaveValue(
    'Новый местный ввод',
  );
  await page
    .getByRole('button', { name: 'Повторить сохранение', exact: true })
    .click();
  await expect(page.locator('#continuation-save')).toHaveText('Сохранено');
  await expect.poll(() => api.saves.length).toBe(3);
  expect(api.saves[0]).toEqual(api.saves[1]);
  expect(api.saves[2]).toMatchObject({
    body: { input: { instructions: 'Новый местный ввод' } },
  });
  expect(api.starts).toHaveLength(0);
});

test('формы: режим и раздельные пожелания переживают reload; панель выровнена по главе', async ({
  page,
}) => {
  const api = await setup(page);
  await openRewrite(page);
  await page.getByLabel('Что изменить?').fill('Другой финал');
  await expect(page.locator('#rewrite-save')).toHaveText('Сохранено');
  await page.reload();
  await expect(page.getByLabel('Что изменить?')).toHaveValue('Другой финал');
  const form = page.getByRole('region', {
    name: 'Переписать главу 2',
    exact: true,
  });
  await expect(form).toBeVisible();
  const panel = await form.boundingBox();
  const chapter = await page.getByRole('article').boundingBox();
  expect(panel?.x).toBe(chapter?.x);
  expect(panel?.width).toBe(chapter?.width);
  await expect(form).toContainText('Стоимость: 1 глава · Доступно: 7');
  await expect(page.locator('#rewrite-count')).toContainText('12 / 10');
  await page.getByRole('button', { name: 'Вернуться к продолжению' }).click();
  await page.reload();
  await expect(page.getByLabel('Что произойдёт дальше?')).toHaveValue(
    'Пожелания продолжения',
  );
  expect(api.starts).toHaveLength(0);
});

test('формы: четыре языка, две темы, крупный шрифт и поворот экрана сохраняют ввод и доступность действий', async ({
  page,
}) => {
  const api = await setup(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await openRewrite(page);
  await page
    .getByLabel('Что изменить?')
    .fill('Сохранить события, изменить финал');
  await expect(page.locator('#rewrite-save')).toHaveText('Сохранено');
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '24px';
  });
  for (const language of [
    'Русский',
    'English',
    'Español',
    'Português (Brasil)',
  ]) {
    await page
      .getByRole('button', {
        name: /Выбрать язык интерфейса|Choose interface language|Elegir idioma de la interfaz|Escolher idioma da interface/,
      })
      .click();
    await page
      .getByRole('menuitemradio', { name: language, exact: true })
      .click();
    for (const viewport of [
      { width: 375, height: 812 },
      { width: 812, height: 375 },
    ]) {
      await page.setViewportSize(viewport);
      for (const theme of ['light', 'dark']) {
        await page.evaluate((theme) => {
          document.documentElement.dataset.theme = theme;
        }, theme);
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        const panel = page
          .getByRole('region')
          .filter({ has: page.locator('#rewrite-instructions') });
        await expect(panel.getByRole('textbox')).toHaveValue(
          'Сохранить события, изменить финал',
        );
        for (const button of await panel.getByRole('button').all()) {
          const box = await button.boundingBox();
          expect(box!.height).toBeGreaterThanOrEqual(44);
          expect(box!.x).toBeGreaterThanOrEqual(0);
          expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
        }
      }
    }
  }
  expect(api.starts).toHaveLength(0);
  expect(api.decisions).toHaveLength(0);
});
