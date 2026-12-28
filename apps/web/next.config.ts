import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';
import { version } from '../../package.json';

const config: NextConfig = {
  trailingSlash: true,
  // В QA плавающий значок Next.js перекрывает кнопки на узком экране.
  devIndicators:
    process.env.FNF_SALES_REVIEW === '1' ||
    process.env.FNF_SALES_REVIEW === 'preview' ||
    process.env.FNF_SALES_REVIEW === 'console' ||
    process.env.FNF_AUTH_TEST_SERVER === '1' ||
    process.env.FNF_CATALOG_REVIEW === '1' ||
    process.env.FNF_TEST_SERVER === '1'
      ? false
      : undefined,
  poweredByHeader: false,
  // В строке запроса может быть ещё не опубликованное название.
  logging: {
    incomingRequests: {
      ignore: [/^\/api\/authoring\/suggestions\//, /^\/api\/auth\/google\//],
    },
  },
  // Решение о 404 и SEO должно завершиться до отправки HTML, не после streaming.
  htmlLimitedBots: /.*/,
  // Только несекретные build-time значения.
  env: {
    FNF_APP_VERSION: version,
    FNF_COMMIT_SHA: /^[a-f0-9]{40}$/.test(process.env.FNF_COMMIT_SHA ?? '')
      ? process.env.FNF_COMMIT_SHA
      : 'unknown',
  },
  // Тестовый dev-сервер не должен захватывать lock обычного npm run dev.
  distDir:
    process.env.FNF_SALES_REVIEW === 'console'
      ? '.runtime/sales-console'
      : process.env.FNF_SALES_REVIEW === 'preview'
        ? '.runtime/sales-preview'
        : process.env.FNF_SALES_REVIEW === '1'
          ? '.runtime/sales-review'
          : process.env.FNF_CATALOG_REVIEW === '1'
            ? '.runtime/catalog-review'
            : process.env.FNF_AUTH_TEST_SERVER === '1'
              ? '.runtime/auth-tests'
              : process.env.FNF_TEST_SERVER === '1'
                ? '.runtime/next-tests'
                : '.next',
  output: process.env.FNF_STANDALONE === '1' ? 'standalone' : undefined,
  outputFileTracingRoot: fileURLToPath(new URL('../..', import.meta.url)),
};

export default config;
