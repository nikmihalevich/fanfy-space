import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { LocaleProvider } from '@/shared/lib/i18n';
import { SiteFooter } from './site-footer';

beforeEach(() => {
  vi.stubEnv('FNF_APP_VERSION', '2.3.4');
  vi.stubEnv('FNF_COMMIT_SHA', 'a'.repeat(40));
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('FNF_STAGE_DEMOS', '0');
});
afterEach(() => vi.unstubAllEnvs());

test('обычный production показывает версию и commit без закрытой витрины', () => {
  render(<SiteFooter />);
  const footer = screen.getByRole('contentinfo');
  expect(
    within(footer).getByText('Fanfy Space', { exact: true }),
  ).toBeVisible();
  expect(footer).toHaveTextContent('Версия 2.3.4');
  expect(footer).toHaveTextContent('Сборка aaaaaaa');
  expect(within(footer).getByTitle('a'.repeat(40))).toHaveTextContent(
    'aaaaaaa',
  );
  expect(within(footer).queryByRole('link', { name: /UI kit/ })).toBeNull();
  expect(
    within(footer).getByRole('link', { name: 'Библиотека' }),
  ).toHaveAttribute('href', '/library');
});

test('dev показывает dev-версию и доступную витрину', () => {
  vi.stubEnv('NODE_ENV', 'development');
  render(<SiteFooter />);
  expect(screen.getByRole('contentinfo')).toHaveTextContent('Версия 2.3.4-dev');
  expect(screen.getByRole('link', { name: 'Витрина UI kit' })).toHaveAttribute(
    'href',
    '/ui-kit',
  );
});

test('локальный dev не выдаётся за опубликованный commit', () => {
  vi.stubEnv('NODE_ENV', 'development');
  render(<SiteFooter />);
  expect(screen.getByRole('contentinfo')).toHaveTextContent(
    'Версия 2.3.4-dev · Локальная разработка',
  );
  expect(screen.queryByText('aaaaaaa')).toBeNull();
});

test('неизвестная production-сборка обозначена явно без вывода произвольной строки', () => {
  vi.stubEnv('FNF_COMMIT_SHA', '<private>');
  render(<SiteFooter />);
  expect(screen.getByRole('contentinfo')).toHaveTextContent(
    'Сборка не определена',
  );
  expect(screen.queryByText('<private>')).toBeNull();
});

test.each([
  ['en', 'Version 2.3.4', 'Build aaaaaaa', 'Favourite worlds. Your stories.'],
  [
    'es',
    'Versión 2.3.4',
    'Compilación aaaaaaa',
    'Tus mundos favoritos. Tus historias.',
  ],
  [
    'pt-BR',
    'Versão 2.3.4',
    'Compilação aaaaaaa',
    'Seus mundos favoritos. Suas histórias.',
  ],
] as const)('футер переводится на %s', (locale, version, build, hint) => {
  render(
    <LocaleProvider initialLocale={locale}>
      <SiteFooter />
    </LocaleProvider>,
  );
  const footer = screen.getByRole('contentinfo');
  expect(footer).toHaveTextContent(version);
  expect(footer).toHaveTextContent(build);
  expect(footer).toHaveTextContent(hint);
});
