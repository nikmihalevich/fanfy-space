import type {
  ChapterCandidate,
  GenerationOperation,
  SavedStory,
} from '@fanfy/api-contracts/authoring';

type Chapter = SavedStory['chapters'][number];

export function resolveReaderChapters(
  story: Pick<SavedStory, 'chapters' | 'chapter'>,
  candidateId: string | undefined,
  settled: ChapterCandidate | null,
): Chapter[] {
  const chapters = story.chapters.length
    ? story.chapters
    : [{ ...story.chapter, number: 1, operationId: null }];
  if (settled?.choice !== 'accept' || settled.id !== candidateId)
    return chapters;
  return chapters.map((chapter) =>
    settled.chapterId === chapter.id
      ? { ...chapter, text: settled.text }
      : chapter,
  );
}

export function resolveChapterPosition(
  chapters: Chapter[],
  requested: string | null,
  operation: Pick<GenerationOperation, 'id' | 'result'> | null,
) {
  const latest = chapters.at(-1)!;
  const historicalResult = chapters.find(
    (chapter) => chapter.operationId === requested,
  );
  const waiting = requested === operation?.id;
  const resultId = operation?.result?.chapterId;
  // Старая ссылка на операцию остаётся рабочей и после следующих запусков.
  const requestedChapterId =
    requested && historicalResult
      ? historicalResult.id
      : waiting && resultId
        ? resultId
        : requested;
  const onLatest =
    requested === latest.id ||
    (!requested && chapters.length === 1) ||
    (waiting && resultId === latest.id) ||
    historicalResult?.id === latest.id;
  return { latest, waiting, onLatest, requestedChapterId };
}
