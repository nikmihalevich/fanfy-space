import { defineConfig } from '@playwright/test';

const port = 3200;
const origin = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: './tests/production',
  outputDir: '.runtime/production-results',
  forbidOnly: Boolean(process.env.CI),
  workers: 1,
  retries: 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: origin },
  webServer: {
    cwd: import.meta.dirname,
    command: `npm run build && npm run start -- --port ${port}`,
    url: `${origin}/api/health/`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      FNF_TEST_SERVER: '',
      FNF_STAGE_DEMOS: '1',
      FNF_DEV_LOGIN: '1',
      FNF_DEV_FIRST_CHAPTER: '1',
      FNF_SERVER_MODE: 'local',
      FNF_AUTH_WEB_ORIGIN: origin,
      FNF_DEV_API_ORIGIN: 'http://127.0.0.1:1',
      FNF_API_ORIGIN: 'http://127.0.0.1:1',
      FNF_WEB_ORIGIN: origin,
      FNF_SITE_ORIGIN: '',
      FNF_SEO_INDEXING: '0',
      FNF_COMMIT_SHA: 'a'.repeat(40),
      NEXT_TELEMETRY_DISABLED: '1',
    },
  },
});
