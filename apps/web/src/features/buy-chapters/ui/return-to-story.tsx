import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { buyCopy } from '../config/messages';

export function ReturnToStory() {
  const t = useCopy(buyCopy);
  const [manual, setManual] = useState(false);
  const params = useSearchParams();
  if (params?.get('from') !== 'story') return null;
  return manual ? (
    <p role="status">{t('switchTab')}</p>
  ) : (
    <Button
      onClick={() => {
        // Авторская форма остаётся в исходной вкладке без доступа через opener.
        setManual(true);
        window.close();
      }}
    >
      {t('back')}
    </Button>
  );
}
