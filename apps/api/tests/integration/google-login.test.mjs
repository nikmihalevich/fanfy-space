import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { customFetch } from 'openid-client';
import { GoogleLogin } from '@fanfy/backend/accounts';
import { createGoogleClient } from '../../../../packages/backend/dist/accounts/google-login.js';
import {
  createDatabase,
  readLocalConfiguration,
} from '@fanfy/backend/infrastructure';
import { createApi } from '../../dist/bootstrap.js';

const origin = 'http://127.0.0.1:3000';
const encode = (value) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

test('Google: локальный OIDC, подпись, PKCE, одноразовый callback, однократное начисление и блокировка', async (t) => {
  const { databaseUrl } = readLocalConfiguration();
  assert.equal(process.env.FNF_SERVER_QA, '1');
  assert.equal(new URL(databaseUrl).pathname, '/fanfy_next_qa');
  process.env.FNF_AUTH_WEB_ORIGIN = origin;
  const db = createDatabase(databaseUrl);
  const app = await createApi();
  const codes = new Map();
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
  });
  const provider = createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/oauth2/v3/certs') {
      res.end(
        JSON.stringify({
          keys: [
            {
              ...publicKey.export({ format: 'jwk' }),
              kid: 'local',
              alg: 'RS256',
            },
          ],
        }),
      );
      return;
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    const data = new URLSearchParams(body);
    const code = data.get('code');
    const attempt = codes.get(code);
    codes.delete(code);
    if (
      !attempt ||
      req.url !== '/token' ||
      data.get('client_secret') !== 'qa-secret' ||
      data.get('redirect_uri') !== `${origin}/api/auth/google/callback/` ||
      attempt.challenge !==
        createHash('sha256')
          .update(data.get('code_verifier'))
          .digest('base64url')
    ) {
      res.writeHead(400).end('{}');
      return;
    }
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: 'https://accounts.google.com',
      aud: 'qa',
      sub: 'qa-sub',
      iat: now,
      exp: now + 120,
      nonce: attempt.nonce,
      email: 'qa@example.org',
      email_verified: true,
      ...attempt.claims,
    };
    const input = `${encode({ alg: 'RS256', kid: 'local' })}.${encode(claims)}`;
    const signature = sign('sha256', Buffer.from(input), privateKey);
    if (attempt.forge) signature[0] ^= 1;
    res.end(
      JSON.stringify({
        access_token: 'local',
        token_type: 'Bearer',
        id_token: `${input}.${signature.toString('base64url')}`,
      }),
    );
  });
  t.after(async () => {
    provider.close();
    await app.close();
    await db.$disconnect();
  });
  await new Promise((resolve) => provider.listen(0, '127.0.0.1', resolve));
  await app.listen(0, '127.0.0.1');
  const api = await app.getUrl();
  const google = app.get(GoogleLogin);
  const client = createGoogleClient('qa', 'qa-secret');
  client[customFetch] = (url, options) =>
    fetch(
      `http://127.0.0.1:${provider.address().port}${new URL(url).pathname}`,
      options,
    );
  google.client = client;
  const start = (returnTo = '/my-stories/?a=1#test', web = origin) =>
    fetch(`${api}/api/auth/google/start`, {
      method: 'POST',
      headers: { origin: web, 'content-type': 'application/json' },
      body: JSON.stringify({ returnTo }),
    });
  assert.equal((await start('//evil.example')).status, 400);
  assert.equal((await start('/', 'https://evil.example')).status, 403);
  async function begin(claims = {}, forge = false) {
    const response = await start();
    assert.equal(response.status, 200);
    const params = new URL((await response.json()).url).searchParams;
    const cookie = response.headers.get('set-cookie').split(';')[0];
    const state = params.get('state');
    const code = `test-${state}`;
    codes.set(code, {
      challenge: params.get('code_challenge'),
      nonce: params.get('nonce'),
      claims,
      forge,
    });
    return (customCookie = cookie) =>
      fetch(`${api}/api/auth/google/callback?state=${state}&code=${code}`, {
        redirect: 'manual',
        headers: { cookie: customCookie },
      });
  }
  for (const finish of [
    await begin({ nonce: 'wrong' }),
    await begin({}, true),
    await begin({ aud: 'other' }),
  ]) {
    const denied = await finish();
    assert.ok(denied.status >= 400);
    assert.equal(denied.headers.get('set-cookie'), null);
  }
  assert.equal(await db.authIdentity.count(), 0);
  const first = await begin(),
    second = await begin();
  assert.equal(
    (await first(`__Host-fnf_google=${'a'.repeat(43)}`)).status,
    400,
  );
  const responses = await Promise.all([first(), second()]);
  for (const result of responses) {
    assert.equal(result.status, 303);
    assert.equal(
      result.headers.get('location'),
      `${origin}/my-stories/?a=1#test`,
    );
  }
  assert.equal((await first()).status, 400);
  const cookie = responses[0].headers
    .getSetCookie()
    .find((c) => c.startsWith('fnf_session='))
    .split(';')[0];
  const { account } = await (
    await fetch(`${api}/api/session`, { headers: { cookie } })
  ).json();
  assert.equal(account.email, 'qa@example.org');
  assert.equal(
    (await (await begin({ email: 'changed@example.org' }))()).status,
    303,
  );
  const saved = await db.account.findUniqueOrThrow({
    where: { id: account.id },
    include: { ledger: true, identities: true, access: true },
  });
  assert.equal(saved.availableChapters, 10);
  assert.equal(saved.access.role, 'user');
  assert.equal(saved.ledger.length, 1);
  assert.equal(saved.identities[0].email, 'changed@example.org');
  assert.equal(await db.authIdentity.count(), 1);
  await db.account.update({
    where: { id: account.id },
    data: { blockedAt: new Date() },
  });
  assert.equal((await (await begin())()).status, 403);
  assert.equal((await (await begin({ sub: 'separate' }))()).status, 303);
  assert.equal(await db.authIdentity.count(), 2);
});
