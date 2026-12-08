import Link from 'next/link';

import { Text } from '@/shared/lib/i18n';
import { buttonVariants } from '@/shared/ui/button';
import { notFoundCopy } from '../config/messages';

export function NotFoundPage() {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto flex min-h-dvh max-w-3xl flex-col items-start justify-center gap-6 px-5 py-12"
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
  );
}
