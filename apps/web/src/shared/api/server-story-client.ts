import { ApiError } from './stories';
import { catalogView, storyView } from './stories';
import { publicReadingOrigin } from './public-reading-configuration';
import {
  catalogSearchParams,
  parseCatalogResponse,
  publicStoryIdSchema,
  publicStorySchema,
} from '@fanfy/api-contracts/reading';
import type { CatalogQuery } from '@fanfy/api-contracts/reading';

async function request(
  path: string,
  options?: { method: 'HEAD'; headers: { cookie: string } },
) {
  const origin = publicReadingOrigin();
  if (!origin) throw new ApiError(503);
  const response = await fetch(`${origin}${path}`, {
    ...options,
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new ApiError(response.status);
  return response;
}
export async function readPublicStory(
  id: string,
  locale?: CatalogQuery['locale'],
) {
  const parsed = publicStoryIdSchema.safeParse(id);
  if (!parsed.success) throw new ApiError(404);
  const response = await request(
    `/api/stories/${parsed.data}${locale ? `?locale=${locale}` : ''}`,
  );
  const story = publicStorySchema.parse(await response.json());
  if (story.id !== parsed.data) throw new ApiError(503);
  return storyView(story);
}
export async function readCatalogResponse(query: Partial<CatalogQuery>) {
  const params = catalogSearchParams(query);
  const response = await request(
    `/api/stories${params.size ? `?${params}` : ''}`,
  );
  return parseCatalogResponse(await response.json(), query.facetsVersion);
}
export async function readPublicCatalog(query: Partial<CatalogQuery> = {}) {
  // SSR не располагает копией из памяти браузера.
  const page = await readCatalogResponse({
    ...query,
    facetsVersion: undefined,
  });
  if (!('facets' in page)) throw new ApiError(503);
  return catalogView(page, query.locale);
}
export async function canReadStory(id: string, session: string): Promise<void> {
  const parsed = publicStoryIdSchema.safeParse(id);
  if (!parsed.success) throw new ApiError(404);
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(session)) throw new ApiError(400);
  // HEAD проверяет доступ владельца без чтения и сериализации приватного ответа.
  await request(`/api/me/stories/${parsed.data}`, {
    method: 'HEAD',
    headers: { cookie: `fnf_session=${session}` },
  });
}
