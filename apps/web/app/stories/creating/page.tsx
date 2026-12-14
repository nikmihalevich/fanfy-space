import { Suspense } from 'react';
import { ReaderLayout } from '@/_app/layouts';
import { CreationReaderPage, CreationReaderLoading } from '@/_pages/reader';
import { localizedMetadata } from '@/_app/layouts/index.server';

export const generateMetadata = localizedMetadata('reader');
export default function Page() {
  return (
    <ReaderLayout>
      <Suspense fallback={<CreationReaderLoading />}>
        <CreationReaderPage />
      </Suspense>
    </ReaderLayout>
  );
}
