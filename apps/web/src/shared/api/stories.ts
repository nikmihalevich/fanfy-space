import {
  parseCatalogResponse,
  publicStoryIdSchema,
  publicStorySchema,
  catalogSearchParams,
} from '@fanfy/api-contracts/reading';
import type {
  CatalogQuery,
  PublicCatalog,
  PublicStory,
} from '@fanfy/api-contracts/reading';

export type StoryMetadata = {
  id: number | string;
  revision: number;
  title: string;
  language: string;
  fandom: string;
  fandomSlug?: string;
  tagSlugs?: string[];
  world: string;
  characters: { name: string; description: string }[];
  tags: string[];
  favorite: boolean;
};

export type Chapter = {
  id: number | string;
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

async function request(path: string, signal?: AbortSignal): Promise<unknown> {
  // Стенду нужен Basic Auth. Серверный мост не передаёт учётные данные в публичный API.
  const response = await fetch(`/api/${path}`, {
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

export type CatalogPage = Omit<PublicCatalog, 'items'> & {
  facetsLocale?: CatalogQuery['locale'];
  items: StorySummary[];
};

// Читалка используется и в локальном демо; публичный transport не получает его авторские поля.
const publicViewDefaults = {
  revision: 1,
  world: '',
  characters: [],
  favorite: false,
};
export function catalogView(
  value: PublicCatalog,
  locale: CatalogQuery['locale'] = 'ru',
): CatalogPage {
  return {
    ...value,
    facetsLocale: locale,
    items: value.items.map((item) => ({ ...publicViewDefaults, ...item })),
  };
}
export function storyView(value: PublicStory): Story {
  return {
    ...publicViewDefaults,
    ...value,
    chapters: value.chapters.map(({ id, text }) => ({
      id,
      revision: value.revision,
      title: '',
      body: text,
    })),
  };
}
export async function listCatalog(
  query: Partial<Omit<CatalogQuery, 'facetsVersion'>> = {},
  signal?: AbortSignal,
  previous?: CatalogPage,
): Promise<CatalogPage> {
  const locale = query.locale ?? previous?.facetsLocale;
  const facetsVersion =
    previous?.facets && previous.facetsLocale === locale
      ? previous.facetsVersion
      : undefined;
  const params = catalogSearchParams({ ...query, locale, facetsVersion });
  const value = await request(
    `stories/${params.size ? `?${params}` : ''}`,
    signal,
  );
  const page = parseCatalogResponse(value, facetsVersion);
  if ('facets' in page) return catalogView(page, locale);
  if (!previous) throw new Error('Invalid catalog response');
  return catalogView({ ...page, facets: previous.facets }, locale);
}

export async function getStory(
  id: string,
  signal?: AbortSignal,
  locale?: CatalogQuery['locale'],
): Promise<Story> {
  const parsedId = publicStoryIdSchema.safeParse(id);
  if (!parsedId.success) throw new ApiError(404);
  const value = await request(
    `stories/${parsedId.data}/${locale && locale !== 'ru' ? `?locale=${locale}` : ''}`,
    signal,
  );
  const parsed = publicStorySchema.safeParse(value);
  if (!parsed.success || parsed.data.id !== parsedId.data) {
    throw new Error('Invalid story response');
  }
  return storyView(parsed.data);
}
