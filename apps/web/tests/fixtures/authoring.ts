import type { Page } from '@playwright/test';

export const accountSession = {
  account: { id: '00000000-0000-4000-8000-000000000001' },
  csrfToken: 'a'.repeat(43),
  expiresAt: new Date(Date.now() + 86400000).toISOString(),
};
export const ownedBook = {
  id: '00000000-0000-4000-8000-000000000002',
  title: 'Письма с маяка',
  language: 'ru',
  fandom: 'Оригинальная история',
  world: 'Остров, море и письмо.',
  tags: ['море', 'тайна'],
  published: true,
  createdAt: '2026-12-15T00:00:00.000Z',
};
export const ownedList = {
  accountId: accountSession.account.id,
  items: [
    ownedBook,
    {
      ...ownedBook,
      id: '00000000-0000-4000-8000-000000000003',
      title: 'Другая история',
      published: false,
    },
  ],
  nextCursor: null,
  pendingCreation: null,
};
export const savedBook = {
  id: ownedBook.id,
  input: {
    title: ownedBook.title,
    language: 'ru',
    fandom: ownedBook.fandom,
    world: ownedBook.world,
    characters: [],
    tags: ownedBook.tags,
    publish: true,
  },
  published: true,
  chapter: {
    id: '00000000-0000-4000-8000-000000000004',
    text: 'Утром к маяку пришло письмо.',
  },
};
export const accountWorkspace = {
  accountId: accountSession.account.id,
  canCreatePrivateStories: false,
  balance: { availableChapters: 7, reservedChapters: 1 },
  draft: null,
  operation: null,
};
export const continuationWorkspace = {
  accountId: accountSession.account.id,
  storyId: savedBook.id,
  storyRevision: 1,
  latestChapterId: savedBook.chapter.id,
  nextChapterNumber: 2,
  balance: { availableChapters: 7, reservedChapters: 0 },
  draft: null,
  operation: null,
};
export async function mockAuthoring(page: Page) {
  await page.route('**/api/authoring/session/', (route) =>
    route.fulfill({ json: accountSession }),
  );
  await page.route('**/api/authoring/workspace/', (route) =>
    route.fulfill({ json: accountWorkspace }),
  );
  await page.route('**/api/authoring/stories/', (route) =>
    route.fulfill({ json: ownedList }),
  );
  await page.route('**/api/authoring/story/?id=*', (route) =>
    route.fulfill({ json: savedBook }),
  );
  await page.route('**/api/authoring/continuation/?id=*', (route) =>
    route.fulfill({ json: continuationWorkspace }),
  );
}
