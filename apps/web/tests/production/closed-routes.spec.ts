import { expect, test } from '@playwright/test';

test('production не открывает dev-просмотры даже со старым stage-флагом', async ({
  request,
}) => {
  for (const path of [
    '/ui-kit/',
    '/stories/new/?preview=1',
    '/my-stories/?preview=1',
    '/stories/preview/',
    '/stories/1/edit/',
    '/dev/login/',
    '/dev/first-chapter/',
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(404);
    expect(await response.text()).not.toContain('USER_INSTRUCTION');
  }
  for (const [path, method] of [
    ['/api/dev/auth/session/', 'GET'],
    ['/api/dev/auth/login/', 'POST'],
    ['/api/dev/auth/logout/', 'POST'],
    ['/api/dev/first-chapter/workspace/', 'GET'],
    ['/api/dev/first-chapter/start/', 'POST'],
    ['/api/dev/first-chapter/save/', 'PUT'],
    ['/api/authoring/session/', 'GET'],
    ['/api/authoring/stories/', 'GET'],
    ['/api/authoring/start/', 'POST'],
  ]) {
    const response = await request.fetch(path, { method });
    expect(response.status(), path).toBe(404);
    expect(response.headers()['set-cookie']).toBeUndefined();
  }
});

test('без нового API доступны оболочка и безопасные отказы, но не старые записи', async ({
  request,
}) => {
  const home = await request.get('/');
  expect(home.status()).toBe(200);
  expect(await home.text()).toContain('Твоя магия фанфиков');
  const create = await request.get('/stories/new/');
  expect(create.status()).toBe(200);
  expect(await create.text()).toContain('Проверяем доступ');
  const read = await request.get('/api/stories/');
  expect(read.status()).toBe(503);
  expect(await read.json()).toEqual({ error: { code: 'SERVICE_UNAVAILABLE' } });
  expect(read.headers()['cache-control']).toBe('private, no-store');
  for (const [method, path] of [
    ['GET', '/api/account/'],
    ['GET', '/api/account/stories/1/'],
    ['POST', '/api/stories/'],
    ['PUT', '/api/stories/1/'],
  ]) {
    const response = await request.fetch(path, { method });
    expect(response.status()).toBe(404);
  }
  const health = await request.get('/api/health/');
  expect(health.status()).toBe(200);
  expect(await health.json()).toEqual({ ok: true, commit: 'a'.repeat(40) });
});

test('production по умолчанию остаётся закрытым от индексации', async ({
  request,
}) => {
  const response = await request.get('/');
  const html = await response.text();
  expect(html).toContain('noindex, nofollow');
  expect(html).not.toContain('rel="canonical"');
  const robots = await request.get('/robots.txt');
  expect(await robots.text()).toContain('Disallow: /');
  const sitemap = await request.get('/sitemap.xml');
  expect(await sitemap.text()).not.toContain('<loc>');
});
