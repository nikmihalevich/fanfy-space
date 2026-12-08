import fsd from '@feature-sliced/steiger-plugin';
import { defineConfig } from 'steiger';

export default defineConfig([
  ...fsd.configs.recommended,
  {
    // Next.js резервирует app/pages: FSD-слои имеют документированный префикс.
    // Только проверка написания этих двух имён; границы импортов не ослабляются.
    files: ['./src/_app{,/**}', './src/_pages{,/**}'],
    rules: {
      'fsd/typo-in-layer-name': 'off',
    },
  },
  {
    rules: {
      'fsd/import-locality': 'error',
      'fsd/no-wildcard-exports': 'error',
    },
  },
]);
