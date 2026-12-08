import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { Suspense } from 'react';

import { commonCopy, Text } from '@/shared/lib/i18n';
import { buttonVariants } from '@/shared/ui/button';

import { ReaderLoading } from './reader-feedback';
import { ReaderView } from './reader-view';

export async function ReaderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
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
        <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
        <Text catalog={commonCopy} id="backLibrary" />
      </Link>
      <Suspense fallback={<ReaderLoading />}>
        <ReaderView key={id} id={id} />
      </Suspense>
    </main>
  );
}
