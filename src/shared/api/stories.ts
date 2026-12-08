import { APP_BASE_PATH } from '../config';

export type StoryMetadata = {
  id: number;
  revision: number;
  title: string;
  language: string;
  fandom: string;
  world: string;
  characters: { name: string; description: string }[];
  tags: string[];
  favorite: boolean;
};

export type Chapter = {
  id: number;
  revision: number;
  title: string;
  body: string;
};

export type Story = StoryMetadata & { chapters: Chapter[] };
export type StorySummary = StoryMetadata & {
  chapterCount: number;
  excerpt: string;
};
export type OwnedStorySummary = StorySummary & {
  publicationStatus: 'draft' | 'published';
};

export class ApiError extends Error {
  constructor(public readonly status: number) {
    super(`Request failed (${status})`);
    this.name = 'ApiError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isNonNegativeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0;
}

function isIdentifier(value: unknown): value is number {
  return isNonNegativeInteger(value) && value > 0;
}

export function isMetadata(value: unknown): value is StoryMetadata {
  return (
    isRecord(value) &&
    isIdentifier(value.id) &&
    isNonNegativeInteger(value.revision) &&
    ['title', 'language', 'fandom', 'world'].every(
      (key) => typeof value[key] === 'string',
    ) &&
    typeof value.favorite === 'boolean' &&
    Array.isArray(value.tags) &&
    value.tags.every((tag: unknown) => typeof tag === 'string') &&
    Array.isArray(value.characters) &&
    value.characters.every(
      (character: unknown) =>
        isRecord(character) &&
        typeof character.name === 'string' &&
        typeof character.description === 'string',
    )
  );
}

function isSummary(value: unknown): value is StorySummary {
  return (
    isMetadata(value) &&
    'chapterCount' in value &&
    isNonNegativeInteger(value.chapterCount) &&
    'excerpt' in value &&
    typeof value.excerpt === 'string'
  );
}

export function isStory(value: unknown): value is Story {
  return (
    isMetadata(value) &&
    'chapters' in value &&
    Array.isArray(value.chapters) &&
    value.chapters.every(
      (chapter: unknown) =>
        isRecord(chapter) &&
        isIdentifier(chapter.id) &&
        isNonNegativeInteger(chapter.revision) &&
        typeof chapter.title === 'string' &&
        typeof chapter.body === 'string',
    )
  );
}

async function request(path: string, signal?: AbortSignal): Promise<unknown> {
  // Публичное чтение не создаёт capability владельца и не требует localStorage.
  const response = await fetch(`${APP_BASE_PATH}/api/${path}/`, {
    cache: 'no-store',
    credentials: 'same-origin',
    redirect: 'error',
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(15_000)])
      : AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new ApiError(response.status);
  return response.json();
}

export async function listStories(
  signal?: AbortSignal,
): Promise<StorySummary[]> {
  const value = await request('stories/summaries', signal);
  if (!Array.isArray(value) || !value.every(isSummary)) {
    throw new Error('Invalid catalog response');
  }
  return value;
}

export async function listMyStories(
  signal?: AbortSignal,
): Promise<OwnedStorySummary[]> {
  const value = await request('account/stories/summaries', signal);
  if (
    !Array.isArray(value) ||
    !value.every(
      (item: unknown): item is OwnedStorySummary =>
        isSummary(item) &&
        'publicationStatus' in item &&
        (item.publicationStatus === 'draft' ||
          item.publicationStatus === 'published'),
    )
  ) {
    throw new Error('Invalid owned stories response');
  }
  return value;
}

export async function getStory(
  id: string,
  signal?: AbortSignal,
): Promise<Story> {
  if (!/^[1-9]\d{0,17}$/.test(id)) throw new ApiError(404);
  const value = await request(`stories/${id}`, signal);
  if (!isStory(value) || String(value.id) !== id) {
    throw new Error('Invalid story response');
  }
  return value;
}
