import { localizedMetadata } from '@/_app/layouts/index.server';
import { publicCatalog } from '@/_app/seo/index.server';
import { LibraryPage } from '@/_pages/library';

export const generateMetadata = localizedMetadata('library');

export default async function Page() {
  return <LibraryPage initialStories={await publicCatalog()} />;
}
