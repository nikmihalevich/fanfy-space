import { HomeLayout } from '@/_app/layouts';
import { localizedMetadata } from '@/_app/layouts/index.server';
import { PurchasesPage } from '@/_pages/purchases';
export const generateMetadata = localizedMetadata('purchases');
export default function Page() {
  return (
    <HomeLayout>
      <PurchasesPage />
    </HomeLayout>
  );
}
