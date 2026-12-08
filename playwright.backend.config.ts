import { defineConfig, devices } from '@playwright/test';

if (
  !/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.FNF_TEST_API_ORIGIN ?? '')
) {
  throw new Error('Запускайте эту конфигурацию через npm run test:backend.');
}

export default defineConfig({
  testDir: './tests/integration',
  fullyParallel: true,
  forbidOnly: true,
  workers: process.env.CI ? 2 : undefined,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:3100',
    locale: 'ru-RU',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    {
      name: 'mobile-chromium',
      testMatch: '**/catalog-reader.spec.ts',
      use: { ...devices['Pixel 7'] },
    },
  ],
  webServer: {
    command: 'npm run dev -- --port 3100',
    url: 'http://127.0.0.1:3100/fanfy/',
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      FNF_API_ORIGIN: process.env.FNF_TEST_API_ORIGIN ?? '',
      FNF_TEST_SERVER: '1',
      FNF_WEB_ORIGIN: 'http://127.0.0.1:3100',
    },
  },
});
