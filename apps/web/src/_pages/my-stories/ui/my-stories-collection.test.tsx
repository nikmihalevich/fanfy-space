import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { MyStoriesCollection } from './my-stories-collection';

const replace = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));

const id = '00000000-0000-4000-8000-000000000001';
const session = {
  account: { id },
  csrfToken: 'a'.repeat(43),
  expiresAt: '2026-12-22T00:00:00.000Z',
};
const story = {
  id: '00000000-0000-4000-8000-000000000002',
  title: 'Личная книга',
  language: 'ru',
  fandom: '',
  world: 'Начало',
  tags: [],
  published: false,
  createdAt: '2026-12-15T00:00:00.000Z',
};
const list = {
  accountId: id,
  items: [story],
  nextCursor: null,
  pendingCreation: null,
};
afterEach(() => vi.unstubAllGlobals());
function mockList(getList: () => Response | Promise<Response>) {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      url.includes('/session/')
        ? Promise.resolve(Response.json(session))
        : Promise.resolve(getList()),
    ),
  );
}
test('различает загрузку, пустой список и серверный черновик', async () => {
  mockList(() => Response.json({ ...list, items: [] }));
  render(<MyStoriesCollection />);
  expect(screen.getByRole('status')).toHaveTextContent(
    'Загружаем твои истории',
  );
  await screen.findByText('Здесь начнётся твоя первая история');
  expect(screen.getByText(/Черновик сохранится в аккаунте/)).toBeVisible();
});
test('показывает статус и UUID-ссылку на свою книгу, без публикации или редактора', async () => {
  mockList(() => Response.json(list));
  render(<MyStoriesCollection />);
  await screen.findByText('Только мне');
  expect(screen.getByRole('link', { name: story.title })).toHaveAttribute(
    'href',
    `/stories/${story.id}`,
  );
  expect(screen.queryByRole('button', { name: 'Опубликовать' })).toBeNull();
  expect(screen.queryByRole('link', { name: /Редактировать/ })).toBeNull();
});
test.each(['focus', 'pageshow', 'fanfy:session-changed'])(
  '%s: прежние карточки скрываются при потере доступа',
  async (event) => {
    let signedIn = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        Response.json(
          url.includes('/session/')
            ? signedIn
              ? session
              : { account: null, csrfToken: null, expiresAt: null }
            : list,
        ),
      ),
    );
    render(<MyStoriesCollection />);
    await screen.findByText(story.title);
    signedIn = false;
    act(() => window.dispatchEvent(new Event(event)));
    if (event === 'focus') expect(screen.getByText(story.title)).toBeVisible();
    else expect(screen.queryByText(story.title)).toBeNull();
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
    expect(screen.queryByText(story.title)).toBeNull();
    signedIn = true;
    act(() => window.dispatchEvent(new Event('fanfy:session-changed')));
    await screen.findByText(story.title);
  },
);
test('временный отказ требует явного повтора и не раскрывает техническую ошибку', async () => {
  let failed = true;
  mockList(() =>
    failed
      ? Response.json({ error: { code: 'INTERNAL_SECRET' } }, { status: 503 })
      : Response.json(list),
  );
  render(<MyStoriesCollection />);
  await screen.findByRole('heading', { name: 'Не удалось загрузить истории' });
  expect(screen.queryByText('INTERNAL_SECRET')).toBeNull();
  failed = false;
  await userEvent.click(
    screen.getByRole('button', { name: 'Попробовать снова' }),
  );
  await screen.findByText(story.title);
});
test('обновление сохраняет список до ответа, несовпадение аккаунта скрывает его', async () => {
  const pending = Promise.withResolvers<Response>();
  let refreshing = false;
  mockList(() => (refreshing ? pending.promise : Response.json(list)));
  render(<MyStoriesCollection />);
  await screen.findByText(story.title);
  refreshing = true;
  await userEvent.click(
    screen.getByRole('button', { name: 'Обновить список' }),
  );
  expect(screen.getByText(story.title)).toBeVisible();
  expect(
    screen.getByRole('button', { name: 'Обновить список' }),
  ).toBeDisabled();
  await act(async () =>
    pending.resolve(
      Response.json({
        ...list,
        accountId: '00000000-0000-4000-8000-000000000099',
      }),
    ),
  );
  await screen.findByRole('heading', { name: 'Не удалось загрузить истории' });
  expect(screen.queryByText(story.title)).toBeNull();
});
test('неуспешная операция — отдельная карточка, не сохранённая пустая книга', async () => {
  const operation = {
    id: '00000000-0000-4000-8000-000000000003',
    draftId: id,
    requestKey: id,
    createdAt: story.createdAt,
    status: 'failed',
    result: null,
    failure: 'GENERATION_FAILED',
  };
  mockList(() =>
    Response.json({
      ...list,
      items: [],
      pendingCreation: { title: 'Неуспешная', operation },
    }),
  );
  render(<MyStoriesCollection />);
  await screen.findByText('Первая глава не создана');
  expect(
    screen.getByRole('link', { name: 'Посмотреть статус' }),
  ).toHaveAttribute('href', `/stories/creating?operation=${operation.id}`);
  expect(screen.queryByRole('link', { name: /Читать:/ })).toBeNull();
});
