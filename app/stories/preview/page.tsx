import { notFound } from 'next/navigation';
import { Suspense } from 'react';

import { ReaderLayout } from '@/_app/layouts';
import { PreviewReaderPage } from '@/_pages/create-story';
import { localizedMetadata } from '@/_app/layouts/index.server';
import { commonCopy, Text } from '@/shared/lib/i18n';

export const generateMetadata = localizedMetadata('preview');

export default function Page() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return (
    <ReaderLayout preview>
      <Suspense
        fallback={
          <p role="status">
            <Text catalog={commonCopy} id="loading" />
          </p>
        }
      >
        <PreviewReaderPage />
      </Suspense>
    </ReaderLayout>
  );
}
