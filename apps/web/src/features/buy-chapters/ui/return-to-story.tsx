import { useRouter, useSearchParams } from 'next/navigation';
import { z } from 'zod';
import { useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { buyCopy } from '../config/messages';

function storyRoute(params: ReturnType<typeof useSearchParams>) {
  if (params?.get('from') !== 'story') return null;
  if (params.get('target') === 'new') return '/stories/new/';
  const book = z.uuid().safeParse(params.get('book'));
  const chapter = z.uuid().safeParse(params.get('chapter'));
  return book.success && chapter.success
    ? `/stories/${book.data}/?chapter=${chapter.data}`
    : null;
}

export function ReturnToStory() {
  const t = useCopy(buyCopy);
  const router = useRouter();
  const route = storyRoute(useSearchParams());
  if (!route) return null;
  return (
    <Button
      onClick={() => {
        // Возврат по истории сохраняет прокрутку только у исходной записи.
        const navigation = window.navigation;
        const index = navigation?.currentEntry?.index ?? -1;
        const previous =
          index > 0 ? navigation.entries()[index - 1] : undefined;
        if (previous?.url === new URL(route, location.origin).href)
          router.back();
        else router.replace(route);
      }}
    >
      {t('back')}
    </Button>
  );
}
