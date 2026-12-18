import { join } from 'node:path';
import fsd from '@feature-sliced/steiger-plugin';
import { defineConfig, type Config, type Rule } from 'steiger';

// C24: исключение через files скрывает от правила второй импорт entities/dictionary.
// Удалить фильтр при появлении второго слайса-потребителя редактора.
function withEditorException(rule: Rule): Rule {
  if (rule.name !== 'fsd/insignificant-slice') return rule;
  return {
    ...rule,
    async check(root, options) {
      const { diagnostics } = await rule.check.call(this, root, options);
      const editor = join(root.path, 'features', 'edit-story-tags');
      const reader = join('pages', 'reader');
      return {
        diagnostics: diagnostics.filter(
          ({ location, message }) =>
            location.path !== editor ||
            !message.startsWith(
              `This slice has only one reference in slice "${reader}".`,
            ),
        ),
      };
    },
  };
}

const recommended: Config<Rule[]> = fsd.configs.recommended;

export default defineConfig([
  ...recommended.map((config) =>
    'ruleDefinitions' in config
      ? {
          ...config,
          ruleDefinitions: config.ruleDefinitions.map(withEditorException),
        }
      : config,
  ),
  {
    // C23: публичное и авторское чтение пока в одном слайсе.
    // Удалить при появлении второго слайса-потребителя.
    files: ['./src/widgets/story-reader{,/**}'],
    rules: { 'fsd/insignificant-slice': 'off' },
  },
  {
    // C25: до появления второго слайса-потребителя формы.
    files: ['./src/widgets/story-creation-form{,/**}'],
    rules: { 'fsd/insignificant-slice': 'off' },
  },
  {
    // C27: до появления второго слайса-потребителя черновика.
    files: ['./src/features/continuation-draft{,/**}'],
    rules: { 'fsd/insignificant-slice': 'off' },
  },
  {
    // C28: до появления второго слайса-потребителя выдачи каталога.
    files: ['./src/features/browse-catalog{,/**}'],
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
