import { LibraryLayout } from '@/_app/layouts';
import { AdminPage } from '@/_pages/admin';

export const metadata = {
  title: 'Справочники',
  robots: { index: false, follow: false },
};

export default function Page() {
  return (
    <LibraryLayout>
      <AdminPage />
    </LibraryLayout>
  );
}
