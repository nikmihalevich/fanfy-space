import { HomeLayout } from '@/_app/layouts';
import { HomePage } from '@/_pages/home';
import { isStageBuild } from '@/shared/config';
import { localizedMetadata } from '@/_app/layouts/index.server';
import { publicCatalog } from '@/_app/seo/index.server';

export const generateMetadata = localizedMetadata('home');

export default async function Page() {
  const preview = isStageBuild();
  const stories = await publicCatalog();
  return (
    <HomeLayout preview={preview}>
      <HomePage preview={preview} initialStories={stories} />
    </HomeLayout>
  );
}
