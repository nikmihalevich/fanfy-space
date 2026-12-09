import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';

export async function sessionHandoff(session, port = 3000) {
  if (
    !/^[A-Za-z0-9_-]{1,128}$/.test(session) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    throw new Error('Некорректная локальная сессия или порт.');
  }
  const secret = randomBytes(32).toString('hex');
  let used = false;
  const server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    const expectedHost = `127.0.0.1:${server.address().port}`;
    const supplied = (request.url ?? '').slice('/install/'.length);
    if (
      used ||
      request.method !== 'GET' ||
      request.headers.host !== expectedHost ||
      request.headers.origin ||
      !request.url?.startsWith('/install/') ||
      !/^[a-f0-9]{64}$/.test(supplied) ||
      !timingSafeEqual(Buffer.from(supplied), Buffer.from(secret))
    ) {
      response.writeHead(404).end();
      return;
    }
    used = true;
    response.setHeader('Set-Cookie', [
      'fanfy_session=; Path=/fanfy/; Max-Age=0; HttpOnly; SameSite=Lax',
      `fanfy_session=${session}; Path=/; Max-Age=604800; HttpOnly; SameSite=Lax`,
    ]);
    response
      .writeHead(303, {
        Location: `http://127.0.0.1:${port}/stories/new/`,
      })
      .end();
    server.close();
  });
  server.requestTimeout = 5_000;
  server.headersTimeout = 5_000;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const timer = setTimeout(() => server.close(), 120_000);
  server.once('close', () => clearTimeout(timer));
  return {
    url: `http://127.0.0.1:${server.address().port}/install/${secret}`,
    close: () => server.close(),
  };
}
