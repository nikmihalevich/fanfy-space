import 'server-only';
import {
  publicStoryIdSchema,
  readCatalogQuery,
} from '@fanfy/api-contracts/reading';
import { ApiError } from '@/shared/api';
import {
  readCatalogResponse,
  readPublicStory,
} from '@/shared/api/index.server';
import { responseHeaders, unavailableApi } from './unavailable-api';

export async function publicReading(
  request: Request,
  context: { params: Promise<{ parts: string[] }> },
) {
  const respond = (body: unknown, status = 200) =>
    new Response(request.method === 'HEAD' ? null : JSON.stringify(body), {
      status,
      headers: { ...responseHeaders, 'Content-Type': 'application/json' },
    });
  const { parts } = await context.params;
  const catalog = parts.length === 1 && parts[0] === 'stories';
  const story =
    parts.length === 2 &&
    parts[0] === 'stories' &&
    publicStoryIdSchema.safeParse(parts[1]).success;
  if ((!catalog && !story) || !['GET', 'HEAD'].includes(request.method))
    return unavailableApi(request, context);
  try {
    const params = new URL(request.url).searchParams;
    const query = readCatalogQuery(params);
    if (!query.success || (story && params.size > Number(params.has('locale'))))
      return respond({ error: { code: 'INVALID_REQUEST' } }, 422);
    if (catalog) return respond(await readCatalogResponse(query.data));
    const value = await readPublicStory(parts[1], query.data.locale);
    // Браузер получает минимальный transport, не дополнительные поля view-модели.
    const metadata = (item: {
      id: string | number;
      title: string;
      language: string;
      fandom: string;
      tags: string[];
      tagSlugs?: string[];
      fandomSlug?: string;
    }) => ({
      id: item.id,
      title: item.title,
      language: item.language,
      fandom: item.fandom,
      tags: item.tags,
      tagSlugs: item.tagSlugs,
      fandomSlug: item.fandomSlug,
    });
    const body = {
      ...metadata(value),
      revision: value.revision,
      chapters: value.chapters.map((chapter, index) => ({
        id: chapter.id,
        number: index + 1,
        text: chapter.body,
      })),
    };
    return respond(body);
  } catch (error) {
    const status =
      error instanceof ApiError && error.status === 404 ? 404 : 503;
    return respond(
      {
        error: {
          code: status === 404 ? 'RESOURCE_NOT_FOUND' : 'SERVICE_UNAVAILABLE',
        },
      },
      status,
    );
  }
}
