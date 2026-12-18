import { useSearchParams } from 'next/navigation';
import type { ReaderNavigation, ReadingStory } from '@/widgets/story-reader';

export function useStoryNavigation(
  storyId: ReadingStory['id'],
): ReaderNavigation {
  const params = useSearchParams();
  return {
    requestedChapterId: params.get('chapter'),
    getChapterHref: (id) =>
      `/stories/${storyId}/?chapter=${id}#chapter-heading`,
  };
}
