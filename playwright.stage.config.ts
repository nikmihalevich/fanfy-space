import { defineConfig, devices } from '@playwright/test';

const origin = process.env.FNF_STAGE_TEST_ORIGIN;
if (!origin || !/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin)) {
  throw new Error(
    'Stage-тесты допускают только отдельный локальный QA-сервер.',
  );
}

export default defineConfig({
  testDir: './tests/stage',
  fullyParallel: true,
  forbidOnly: true,
  workers: 2,
  retries: 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: origin,
    locale: 'ru-RU',
    trace: 'off',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-chromium', use: { ...devices['Pixel 7'] } },
  ],
});
