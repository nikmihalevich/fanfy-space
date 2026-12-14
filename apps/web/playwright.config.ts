import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.FNF_E2E_PORT ?? 3100);
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw new Error('FNF_E2E_PORT должен быть локальным портом 1024–65535.');
const origin = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  workers: process.env.CI ? 2 : undefined,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: origin,
    locale: 'ru-RU',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-chromium', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    cwd: import.meta.dirname,
    command: `npm run dev -- --port ${port}`,
    url: `${origin}/`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      FNF_TEST_SERVER: '1',
      FNF_AUTH_TEST_SERVER: '',
      FNF_DEV_LOGIN: '',
    },
  },
});
