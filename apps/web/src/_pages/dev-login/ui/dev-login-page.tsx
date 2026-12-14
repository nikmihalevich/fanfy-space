import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { SiteFooter } from '@/widgets/site-footer';
import { readDevWebConfiguration } from '../config/dev-configuration';
import { DevLoginPanel } from './dev-login-panel';

export const metadata: Metadata = {
  title: 'Локальный вход',
  robots: { index: false, follow: false },
  alternates: { canonical: null },
  referrer: 'no-referrer',
};

export async function DevLoginPage() {
  const configuration = readDevWebConfiguration();
  if (
    !configuration ||
    (await headers()).get('host') !== new URL(configuration.webOrigin).host
  )
    notFound();
  return (
    <div className="flex min-h-dvh flex-col">
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-xl flex-1 space-y-6 px-4 py-12 sm:px-8"
      >
        <h1 className="text-3xl font-semibold">Локальный вход</h1>
        <p className="text-muted-foreground">
          Только для разработки. Ссылка действует 5 минут и открывает обычную
          сессию постоянного тестового аккаунта на 7 суток.
        </p>
        <DevLoginPanel />
      </main>
      <SiteFooter />
    </div>
  );
}
