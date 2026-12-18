import { fileURLToPath } from 'node:url';
import { defineConfig, globalIgnores } from 'eslint/config';
import next from 'eslint-config-next/core-web-vitals';
import typescript from 'eslint-config-next/typescript';

export default defineConfig([
  ...next,
  ...typescript,
  globalIgnores([
    '**/.next/**',
    '**/next-env.d.ts',
    '**/coverage/**',
    '**/playwright-report/**',
    '**/test-results/**',
    '**/.runtime/**',
    '**/dist/**',
    'packages/backend/src/generated/**',
  ]),
  {
    settings: {
      next: { rootDir: fileURLToPath(new URL('./apps/web/', import.meta.url)) },
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@fanfy/backend',
                '@fanfy/backend/**',
                '@fanfy/api',
                '@fanfy/worker',
                '**/packages/backend/**',
                '**/apps/api/**',
                '**/apps/worker/**',
              ],
              message:
                'Frontend не импортирует серверные приложения и правила.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/{api,worker}/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@fanfy/web',
                '@fanfy/web/**',
                '@fanfy/api',
                '@fanfy/api/**',
                '@fanfy/worker',
                '@fanfy/worker/**',
                '**/apps/**',
                '**/packages/**',
              ],
              message:
                'Приложения используют публичные API общих пакетов и не импортируют друг друга.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['packages/backend/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@fanfy/web',
                '@fanfy/api',
                '@fanfy/worker',
                '**/apps/**',
              ],
              message: 'Общий серверный пакет не импортирует приложения.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['packages/api-contracts/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@fanfy/backend',
                '@fanfy/backend/**',
                '@fanfy/api',
                '@fanfy/worker',
                '@fanfy/web',
                '@prisma/*',
                '@nestjs/*',
                'pg',
                'pg-boss',
                'node:*',
                '**/backend/**',
                '**/apps/**',
              ],
              message: 'Контракты должны оставаться пригодными для браузера.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/web/{app,src}/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}'],
    ignores: [
      'apps/web/src/shared/lib/local-storage/local-storage.ts',
      '**/*.{test,spec}.*',
      '**/{__tests__,tests}/**',
    ],
    rules: {
      'no-restricted-globals': [
        'error',
        {
          checkGlobalObject: true,
          globals: [
            {
              name: 'localStorage',
              message: 'Используйте публичный API shared/lib/local-storage.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/web/{app,src}/**/*.{ts,tsx}'],
    ignores: [
      'apps/web/src/shared/ui/**',
      '**/*.test.{ts,tsx}',
      '**/*.spec.{ts,tsx}',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "JSXOpeningElement[name.type='JSXIdentifier'][name.name=/^(button|input|select|textarea)$/]",
          message:
            'Используйте компоненты UI kit Fanfy. Базовые контролы размещайте в shared/ui, не создавайте параллельную нативную реализацию на странице.',
        },
      ],
    },
  },
]);
