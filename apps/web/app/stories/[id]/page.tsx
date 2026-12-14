import { ReaderLayout } from '@/_app/layouts';
import { ReaderPage } from '@/_pages/reader';

export { readerMetadata as generateMetadata } from '@/_app/seo/index.server';

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <ReaderLayout>
      <ReaderPage params={params} />
    </ReaderLayout>
  );
}
