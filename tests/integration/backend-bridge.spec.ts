import { expect, test } from '@playwright/test';

test('браузер читает синтетический каталог через Next.js, не напрямую из Python', async ({
  page,
}) => {
  await page.goto('/fanfy/');
  const result = await page.evaluate(async () => {
    const response = await fetch('/fanfy/api/stories/summaries/');
    return {
      status: response.status,
      cache: response.headers.get('cache-control'),
      body: await response.json(),
    };
  });

  expect(result.status).toBe(200);
  expect(result.cache).toBe('private, no-store');
  expect(result.body).toEqual([
    expect.objectContaining({ id: 3, chapterCount: 0 }),
    expect.objectContaining({ id: 2, chapterCount: 1 }),
    expect.objectContaining({ id: 1, chapterCount: 2 }),
  ]);
  expect(JSON.stringify(result.body)).not.toContain('LOCAL_PRIVATE');
});

test('читает главы без сохранённых авторских инструкций', async ({
  request,
}) => {
  const response = await request.get('/fanfy/api/stories/1/');
  expect(response.status()).toBe(200);
  const story = await response.json();
  expect(story.chapters).toHaveLength(2);
  expect(story.chapters[0]).toEqual({
    id: 1,
    title: 'Письмо без адреса',
    body: expect.any(String),
    revision: 0,
  });
  expect(JSON.stringify(story)).not.toContain('LOCAL_PRIVATE_INSTRUCTION');
});

test('не раскрывает непубличную и несуществующую истории', async ({
  request,
}) => {
  for (const id of [4, 999999]) {
    const response = await request.get(`/fanfy/api/stories/${id}/`);
    expect(response.status()).toBe(404);
    expect(await response.json()).toEqual({ error: 'Not found' });
  }
});

test('поддельный заголовок сессии не даёт доступ к закрытой истории', async ({
  request,
}) => {
  const response = await request.get('/fanfy/api/stories/4/', {
    headers: {
      'X-Fanfy-Session': 'spoofed',
      'X-Fanfy-Bridge': 'spoofed',
      'X-Fanfy-Client': 'a'.repeat(64),
    },
  });
  expect(response.status()).toBe(404);
});

test('не открывает административные маршруты и генерацию', async ({
  request,
}) => {
  for (const path of [
    'admin/settings',
    'auth/google/start',
    'stories/1/generation',
  ]) {
    expect((await request.get(`/fanfy/api/${path}/`)).status()).toBe(404);
  }
});

test('не поддерживает запись через мост чтения', async ({ request }) => {
  const response = await request.post('/fanfy/api/stories/1/', {
    data: { title: 'Must not change' },
  });
  expect(response.status()).toBe(405);
});

test('не принимает неоднозначную cookie и query-параметры', async ({
  request,
}) => {
  const duplicate = await request.get('/fanfy/api/stories/summaries/', {
    headers: { Cookie: 'fanfy_session=one; fanfy_session=two' },
  });
  expect(duplicate.status()).toBe(400);
  const query = await request.get(
    '/fanfy/api/stories/1/?url=https://example.com',
  );
  expect(query.status()).toBe(400);
});

test('HEAD возвращает статус без тела', async ({ request }) => {
  const response = await request.head('/fanfy/api/stories/1/');
  expect(response.status()).toBe(200);
  expect(await response.body()).toHaveLength(0);
});

test('мои истории не открываются без сессии или по поддельному заголовку', async ({
  request,
}) => {
  const response = await request.get('/fanfy/api/account/stories/summaries/', {
    headers: { 'X-Fanfy-Session': 'spoofed' },
  });
  expect(response.status()).toBe(401);
  expect(response.headers()['cache-control']).toBe('private, no-store');
  const extended = await request.get('/fanfy/api/account/stories/');
  expect(extended.status()).toBe(404);
});
