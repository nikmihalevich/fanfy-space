import { HomeLayout } from '@/_app/layouts';
import { localizedMetadata } from '@/_app/layouts/index.server';
import { BuyChaptersPage } from '@/_pages/buy-chapters';
export const generateMetadata = localizedMetadata('buy');
export default function Page() {
  return (
    <HomeLayout>
      <BuyChaptersPage />
    </HomeLayout>
  );
}
