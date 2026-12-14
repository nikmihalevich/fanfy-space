import Link from 'next/link';

import { SiteFooter } from '@/widgets/site-footer';
import { Text } from '@/shared/lib/i18n';
import { buttonVariants } from '@/shared/ui/button';
import { notFoundCopy } from '../config/messages';

export function NotFoundPage() {
  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-start justify-center gap-6 px-5 py-12"
      >
        <h1 className="text-3xl font-bold">
          <Text catalog={notFoundCopy} id="title" />
        </h1>
        <p className="text-muted-foreground">
          <Text catalog={notFoundCopy} id="hint" />
        </p>
        <Link href="/" className={buttonVariants()}>
          <Text catalog={notFoundCopy} id="home" />
        </Link>
      </main>
      <SiteFooter />
    </div>
  );
}
