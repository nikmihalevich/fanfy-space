import { chromium, expect } from '@playwright/test';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { setTimeout } from 'node:timers/promises';
export async function browserOrigin() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return `http://127.0.0.1:${port}`;
}
export async function withWeb(origin, api, run) {
  const web = spawn(
    process.execPath,
    [
      createRequire(import.meta.url).resolve('next/dist/bin/next'),
      'dev',
      '--hostname',
      '127.0.0.1',
      '--port',
      new URL(origin).port,
    ],
    {
      cwd: new URL('../../../web/', import.meta.url),
      env: {
        ...process.env,
        FNF_AI_MASTER_KEY: '',
        FNF_DATABASE_URL: '',
        NODE_ENV: 'development',
        FNF_DEV_API_ORIGIN: api,
        FNF_AUTHORING_API_ORIGIN: api,
        FNF_PUBLIC_API_ORIGIN: api,
        FNF_AUTH_TEST_SERVER: '1',
        FNF_TEST_SERVER: '',
        NEXT_TELEMETRY_DISABLED: '1',
      },
      stdio: 'ignore',
    },
  );
  let browser;
  try {
    const until = Date.now() + 60000;
    while (true) {
      if (web.exitCode !== null || Date.now() > until)
        throw new Error('Не запустился QA Web');
      if (
        (
          await fetch(origin + '/api/health/', {
            signal: AbortSignal.timeout(3000),
          }).catch(() => null)
        )?.ok
      )
        break;
      await setTimeout(200);
    }
    browser = await chromium.launch();
    await run(browser);
  } finally {
    await browser?.close();
    if (web.exitCode === null) {
      const done = once(web, 'exit');
      web.kill();
      await done;
    }
  }
}
export async function twoTabs(origin, api, secret, save) {
  await withWeb(origin, api, async (browser) => {
    const context = await browser.newContext({
      locale: 'ru-RU',
      viewport: { width: 375, height: 812 },
    });
    await context.addCookies([
      {
        name: 'fnf_session',
        value: secret,
        url: origin,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    const old = await context.newPage(),
      current = await context.newPage();
    await old.goto(origin + '/stories/new/');
    const revoke = old.getByRole('button', { name: 'Отозвать согласие на ИИ' });
    await expect(revoke).toBeVisible({ timeout: 15000 });
    await save();
    await current.goto(origin + '/stories/new/');
    await expect(
      current.getByRole('button', { name: 'Отозвать согласие на ИИ' }),
    ).toBeVisible();
    old.once('dialog', (dialog) => dialog.accept());
    await revoke.click();
    await expect(
      old.getByText(/Согласие для созданной книги отозвано/),
    ).toBeVisible({ timeout: 15000 });
  });
}
