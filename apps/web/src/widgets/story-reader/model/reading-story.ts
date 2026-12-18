export type ReaderNavigation = {
  requestedChapterId: string | null;
  getChapterHref: (id: ReadingChapter['id']) => string;
};

export type ReadingChapter = {
  id: string | number;
  title: string;
  body: string;
  revision?: number;
};
export type ReadingStory = {
  id: string | number;
  title: string;
  language: string;
  fandom: string;
  world: string;
  characters: { name: string; description: string }[];
  tags: string[];
  tagSlugs?: string[];
  chapters: ReadingChapter[];
};
