import fsd from '@feature-sliced/steiger-plugin';
import { defineConfig } from 'steiger';

export default defineConfig([
  ...fsd.configs.recommended,
  {
    // C23: публичное и авторское чтение пока в одном слайсе.
    // Удалить при появлении второго слайса-потребителя.
    files: ['./src/widgets/story-reader{,/**}'],
    rules: { 'fsd/insignificant-slice': 'off' },
  },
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
