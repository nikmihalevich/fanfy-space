import { HomeLayout } from '@/_app/layouts';
import { HomePage } from '@/_pages/home';
import { isStageBuild } from '@/shared/config';

export default function Page() {
  const preview = isStageBuild();
  return (
    <HomeLayout preview={preview}>
      <HomePage preview={preview} />
    </HomeLayout>
  );
}
