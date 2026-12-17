import { expect, test } from '@playwright/test';

test('обычный frontend не открывает dev-вход и не выдаёт сессионные cookie', async ({
  request,
}) => {
  for (const [path, method] of [
    ['/dev/login/', 'GET'],
    ['/api/dev/auth/session/', 'GET'],
    ['/api/dev/auth/login/', 'POST'],
    ['/api/dev/auth/logout/', 'POST'],
    ['/dev/first-chapter/', 'GET'],
    ['/api/dev/first-chapter/workspace/', 'GET'],
    ['/api/dev/first-chapter/start/', 'POST'],
    ['/api/dev/first-chapter/save/', 'PUT'],
  ]) {
    const response = await request.fetch(path, { method });
    expect(response.status(), path).toBe(404);
    expect(response.headers()['set-cookie'] ?? '').not.toContain('fnf_session');
  }
});
