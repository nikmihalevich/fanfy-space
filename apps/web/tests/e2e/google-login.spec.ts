import { expect, test } from '@playwright/test';

test('без настройки Stage вход Google закрыт и не создаёт cookie', async ({
  request,
}) => {
  const start = await request.post('/api/auth/google/start/', {
    data: { returnTo: '/' },
  });
  const callback = await request.get(
    '/api/auth/google/callback/?code=test&state=test',
    { maxRedirects: 0 },
  );
  for (const response of [start, callback]) {
    expect(response.status()).toBe(404);
    expect(response.headers()['set-cookie']).toBeUndefined();
    expect(response.headers()['cache-control']).toContain('no-store');
  }
});
