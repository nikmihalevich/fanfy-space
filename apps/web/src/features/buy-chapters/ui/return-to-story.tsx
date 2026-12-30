import { useRouter, useSearchParams } from 'next/navigation';
import { useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { buyCopy } from '../config/messages';

export function ReturnToStory() {
  const t = useCopy(buyCopy);
  const router = useRouter();
  const params = useSearchParams();
  if (params?.get('from') !== 'story') return null;
  return <Button onClick={() => router.back()}>{t('back')}</Button>;
}
