import type { NextConfig } from 'next';
import { version } from './package.json';

const config: NextConfig = {
  trailingSlash: true,
  poweredByHeader: false,
  // Решение о 404 и SEO должно завершиться до отправки HTML, не после streaming.
  htmlLimitedBots: /.*/,
  // Только несекретные build-time значения; обычный production не становится stage.
  env: {
    FNF_APP_VERSION: version,
    FNF_STAGE_DEMOS: process.env.FNF_STAGE_DEMOS === '1' ? '1' : '0',
    FNF_COMMIT_SHA: /^[a-f0-9]{40}$/.test(process.env.FNF_COMMIT_SHA ?? '')
      ? process.env.FNF_COMMIT_SHA
      : 'unknown',
  },
  // Тестовый dev-сервер не должен захватывать lock обычного npm run dev.
  distDir:
    process.env.FNF_TEST_SERVER === '1' ? '.runtime/next-tests' : '.next',
  output: process.env.FNF_STANDALONE === '1' ? 'standalone' : undefined,
};

export default config;
