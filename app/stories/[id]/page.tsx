import { ReaderLayout } from '@/_app/layouts';
import { ReaderPage } from '@/_pages/reader';

import { localizedMetadata } from '@/_app/layouts/index.server';

export const generateMetadata = localizedMetadata('reader');

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <ReaderLayout>
      <ReaderPage params={params} />
    </ReaderLayout>
  );
}
