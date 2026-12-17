import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { SiteFooter } from '@/widgets/site-footer';
import { readFirstChapterConfiguration } from '../config/dev-configuration';
import { FirstChapterPanel } from './first-chapter-panel';

export const metadata: Metadata = {
  title: 'Проверка первой главы',
  robots: { index: false, follow: false },
  alternates: { canonical: null },
  referrer: 'no-referrer',
};
export async function FirstChapterPage() {
  const configuration = readFirstChapterConfiguration();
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
        className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-10 [overflow-wrap:anywhere] sm:px-8"
      >
        <h1 className="text-3xl font-semibold">
          Первая глава: проверка серверного пути
        </h1>
        <FirstChapterPanel />
      </main>
      <SiteFooter />
    </div>
  );
}
