import assert from 'node:assert/strict';
import test from 'node:test';

import { sessionHandoff } from './local-session-handoff.mjs';

test('одноразовая локальная установка HttpOnly-cookie без токена в URL', async () => {
  const handoff = await sessionHandoff('synthetic_session');
  try {
    assert.ok(!handoff.url.includes('synthetic_session'));
    const invalid = await fetch(handoff.url + 'x', { redirect: 'manual' });
    assert.equal(invalid.status, 404);
    const cross = await fetch(handoff.url, {
      headers: { Origin: 'http://foreign.test' },
      redirect: 'manual',
    });
    assert.equal(cross.status, 404);
    const response = await fetch(handoff.url, { redirect: 'manual' });
    assert.equal(response.status, 303);
    assert.deepEqual(response.headers.getSetCookie(), [
      'fanfy_session=; Path=/fanfy/; Max-Age=0; HttpOnly; SameSite=Lax',
      'fanfy_session=synthetic_session; Path=/; Max-Age=604800; HttpOnly; SameSite=Lax',
    ]);
    assert.equal(
      response.headers.get('location'),
      'http://127.0.0.1:3000/stories/new/',
    );
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  } finally {
    handoff.close();
  }
});

test('не допускает произвольный cookie или адрес frontend', async () => {
  await assert.rejects(sessionHandoff('a; insecure'));
  await assert.rejects(sessionHandoff('valid', 65536));
});
