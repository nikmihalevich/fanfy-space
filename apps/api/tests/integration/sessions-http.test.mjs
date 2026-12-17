import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { request as httpRequest } from 'node:http';
import { issueDevLogin } from '@fanfy/backend/dev-login';
import {
  createDatabase,
  readLocalConfiguration,
} from '@fanfy/backend/infrastructure';
import {
  authenticatedSessionSchema,
  sessionResponseSchema,
  accessErrorSchema,
} from '@fanfy/api-contracts/session';
import { createApi } from '../../dist/bootstrap.js';

const configuration = readLocalConfiguration();
if (
  process.env.FNF_SERVER_QA !== '1' ||
  new URL(configuration.databaseUrl).pathname !== '/fanfy_next_qa'
) {
  throw new Error('Требуется одноразовая QA PostgreSQL.');
}
const database = createDatabase(configuration.databaseUrl);
const webOrigin = 'http://127.0.0.1:3000';
let app;
let origin;
before(async () => {
  process.env.FNF_DEV_LOGIN = '1';
  process.env.FNF_AUTH_WEB_ORIGIN = webOrigin;
  app = await createApi();
  await app.listen(0, '127.0.0.1');
  origin = await app.getUrl();
});
after(async () => {
  await app?.close();
  await database.$disconnect();
});

async function login() {
  const link = await issueDevLogin(database, webOrigin);
  const response = await fetch(`${origin}/api/dev/login`, {
    method: 'POST',
    headers: { Origin: webOrigin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: new URL(link).hash.slice(1) }),
  });
  assert.equal(response.status, 200);
  return {
    cookie: response.headers.get('set-cookie').split(';')[0],
    setCookie: response.headers.get('set-cookie'),
    session: authenticatedSessionSchema.parse(await response.json()),
  };
}

test('обычный HTTP bootstrap и защищённый аккаунт без входа', async () => {
  const session = await fetch(`${origin}/api/session`);
  assert.equal(session.status, 200);
  assert.deepEqual(sessionResponseSchema.parse(await session.json()), {
    account: null,
    csrfToken: null,
    expiresAt: null,
  });
  const response = await fetch(`${origin}/api/me`);
  assert.equal(response.status, 401);
  assert.equal(
    accessErrorSchema.parse(await response.json()).error.code,
    'AUTHENTICATION_REQUIRED',
  );
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('GET подтверждения не выдаёт сессию; новая cookie HttpOnly host-only и не содержит аккаунт', async () => {
  const page = await fetch(`${origin}/api/dev/login`, { redirect: 'manual' });
  assert.equal(page.status, 303);
  assert.equal(page.headers.get('set-cookie'), null);
  assert.equal(page.headers.get('location'), `${webOrigin}/dev/login/`);
  const first = await login();
  assert.match(first.setCookie, /HttpOnly/i);
  assert.match(first.setCookie, /SameSite=Lax/i);
  assert.match(first.setCookie, /Path=\//i);
  assert.match(first.setCookie, /Max-Age=604800/i);
  assert.doesNotMatch(first.setCookie, /Domain=|Secure|account|csrfToken/i);
  const current = await fetch(`${origin}/api/session`, {
    headers: { Cookie: first.cookie },
  });
  assert.deepEqual(await current.json(), first.session);
  assert.equal(current.headers.get('set-cookie'), null);
  const me = await fetch(`${origin}/api/me`, {
    headers: { Cookie: first.cookie },
  });
  assert.deepEqual(await me.json(), first.session.account);
});

test('Origin, CSRF, Host и формат запроса проверяются без утечки входного секрета', async () => {
  const first = await login();
  const second = await login();
  for (const extra of [
    { Origin: 'https://evil.example', 'X-CSRF-Token': first.session.csrfToken },
    { 'X-CSRF-Token': first.session.csrfToken },
    { Origin: webOrigin },
    { Origin: webOrigin, 'X-CSRF-Token': second.session.csrfToken },
    {
      Origin: webOrigin,
      'X-CSRF-Token': first.session.csrfToken,
      'Sec-Fetch-Site': 'cross-site',
    },
  ]) {
    const response = await fetch(`${origin}/api/logout`, {
      method: 'POST',
      headers: { Cookie: first.cookie, ...extra },
    });
    assert.equal(response.status, 403);
    assert.equal(
      accessErrorSchema.parse(await response.json()).error.code,
      'CSRF_REJECTED',
    );
  }
  // Node fetch нормализует Host; здесь нужен настоящий запрос с подменённым заголовком.
  const hostileStatus = await new Promise((resolve, reject) => {
    const request = httpRequest(
      `${origin}/api/session`,
      {
        headers: { Host: 'attacker.example', Cookie: first.cookie },
      },
      (response) => {
        response.resume();
        resolve(response.statusCode);
      },
    );
    request.on('error', reject);
    request.end();
  });
  assert.equal(hostileStatus, 403);
  for (const [body, headers] of [
    [
      '{"token":"DO_NOT_ECHO',
      { Origin: webOrigin, 'Content-Type': 'application/json' },
    ],
    [
      JSON.stringify({ token: 'DO_NOT_ECHO', accountId: 'foreign' }),
      { Origin: webOrigin, 'Content-Type': 'application/json' },
    ],
    [
      'token=DO_NOT_ECHO',
      {
        Origin: webOrigin,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    ],
    [
      '{}',
      { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
    ],
  ]) {
    const response = await fetch(`${origin}/api/dev/login`, {
      method: 'POST',
      headers,
      body,
    });
    assert.ok(
      [400, 403].includes(response.status),
      `Статус ${response.status}`,
    );
    assert.doesNotMatch(
      await response.text(),
      /DO_NOT_ECHO|Prisma|SELECT|stack/,
    );
  }
  assert.equal(
    (await fetch(`${origin}/api/me`, { headers: { Cookie: first.cookie } }))
      .status,
    200,
  );
});

test('обычный выход идемпотентен и отзывает только текущую сессию', async () => {
  const first = await login();
  const second = await login();
  assert.equal(first.session.account.id, second.session.account.id);
  assert.notEqual(first.cookie, second.cookie);
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(`${origin}/api/logout`, {
      method: 'POST',
      headers: {
        Cookie: first.cookie,
        Origin: webOrigin,
        'X-CSRF-Token': first.session.csrfToken,
      },
    });
    assert.equal(response.status, 204);
    assert.match(response.headers.get('set-cookie'), /fnf_session=;/);
  }
  assert.equal(
    (await fetch(`${origin}/api/me`, { headers: { Cookie: first.cookie } }))
      .status,
    401,
  );
  assert.equal(
    (await fetch(`${origin}/api/me`, { headers: { Cookie: second.cookie } }))
      .status,
    200,
  );
});

test('ошибка реальной БД даёт безопасный 503 и не выдаёт cookie частичного входа', async () => {
  const first = await login();
  const link = await issueDevLogin(database, webOrigin);
  const token = new URL(link).hash.slice(1);
  await database.$executeRaw`ALTER TABLE "Session" RENAME TO "qa_unavailable_session"`;
  try {
    const read = await fetch(`${origin}/api/session`, {
      headers: { Cookie: first.cookie },
    });
    assert.equal(read.status, 503);
    assert.deepEqual(await read.json(), {
      error: { code: 'SERVICE_UNAVAILABLE' },
    });
    const exchange = await fetch(`${origin}/api/dev/login`, {
      method: 'POST',
      headers: { Origin: webOrigin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    assert.equal(exchange.status, 503);
    assert.equal(exchange.headers.get('set-cookie'), null);
    assert.deepEqual(await exchange.json(), {
      error: { code: 'SERVICE_UNAVAILABLE' },
    });
  } finally {
    await database.$executeRaw`ALTER TABLE "qa_unavailable_session" RENAME TO "Session"`;
  }
  // Неуспешная транзакция не погасила ссылку и не испортила прежнюю сессию.
  assert.equal(
    (await fetch(`${origin}/api/me`, { headers: { Cookie: first.cookie } }))
      .status,
    200,
  );
  const recovered = await fetch(`${origin}/api/dev/login`, {
    method: 'POST',
    headers: { Origin: webOrigin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  assert.equal(recovered.status, 200);
});

test('без dev-модуля обычные сессии работают, dev-маршрута и OpenAPI-операции нет', async () => {
  const first = await login();
  process.env.FNF_DEV_LOGIN = '';
  let disabled;
  try {
    disabled = await createApi();
    await disabled.listen(0, '127.0.0.1');
    const url = await disabled.getUrl();
    for (const method of ['GET', 'POST']) {
      assert.equal(
        (await fetch(`${url}/api/dev/login`, { method })).status,
        404,
      );
    }
    assert.equal(
      (await fetch(`${url}/api/me`, { headers: { Cookie: first.cookie } }))
        .status,
      200,
    );
    const document = await (await fetch(`${url}/openapi.json`)).json();
    assert.equal(document.paths['/api/dev/login'], undefined);
    assert.ok(document.paths['/api/session'].get);
    assert.ok(document.components.securitySchemes.sessionCookie);
  } finally {
    process.env.FNF_DEV_LOGIN = '1';
    await disabled?.close();
  }
  const document = await (await fetch(`${origin}/openapi.json`)).json();
  assert.ok(
    document.paths['/api/dev/login'].post.requestBody.content[
      'application/json'
    ],
  );
});
