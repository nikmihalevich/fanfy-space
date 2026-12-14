import type { Chapter } from '@/shared/api';

export function selectChapter(chapters: Chapter[], requested: string | null) {
  const found = chapters.findIndex(
    (chapter) => String(chapter.id) === requested,
  );
  const index = Math.max(0, found);
  return {
    index,
    chapter: chapters[index],
    missing: Boolean(requested && found === -1 && chapters.length),
  };
}
