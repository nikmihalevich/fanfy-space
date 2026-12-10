import Link from 'next/link';
import { commonCopy, Text } from '@/shared/lib/i18n';
import { buttonVariants } from '@/shared/ui/button';
import { ReaderError } from './reader-feedback';

export function ReaderNotFoundPage() {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-8 sm:px-8 sm:py-12"
    >
      <Link
        href="/library/"
        className={buttonVariants({ variant: 'ghost', size: 'small' })}
      >
        <Text catalog={commonCopy} id="backLibrary" />
      </Link>
      <ReaderError unavailable />
    </main>
  );
}
