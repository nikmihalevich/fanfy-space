import type { NextConfig } from 'next';
import { APP_BASE_PATH } from './src/shared/config/index';

const config: NextConfig = {
  basePath: APP_BASE_PATH,
  trailingSlash: true,
  poweredByHeader: false,
  // Тестовый dev-сервер не должен захватывать lock обычного npm run dev.
  distDir:
    process.env.FNF_TEST_SERVER === '1' ? '.runtime/next-tests' : '.next',
  output: process.env.FNF_STANDALONE === '1' ? 'standalone' : undefined,
};

export default config;
