import { z } from 'zod';

export const publicStoryIdSchema = z.uuid().transform((id) => id.toLowerCase());
export const catalogCursorSchema = z
  .string()
  .regex(
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z_[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  )
  .refine((value) => {
    const date = value.slice(0, 24);
    const timestamp = Date.parse(date);
    return (
      Number.isFinite(timestamp) && new Date(timestamp).toISOString() === date
    );
  });
export const readingLocaleSchema = z.enum(['ru', 'en', 'es', 'pt-BR']);
const facetsVersion = z.string().regex(/^[a-f0-9]{64}$/);
export const catalogQuerySchema = z.strictObject({
  facetsVersion: facetsVersion.optional(),
  locale: readingLocaleSchema.optional(),
  search: z.string().trim().max(200).default(''),
  fandom: z.string().max(512).default(''),
  language: z.string().max(200).default(''),
  tags: z.array(z.string().min(1).max(256)).max(20).default([]),
  cursor: catalogCursorSchema.optional(),
});
export type CatalogQuery = z.infer<typeof catalogQuerySchema>;

const publicMetadata = {
  id: z.uuid(),
  title: z.string(),
  language: z.string(),
  fandom: z.string(),
  tags: z.array(z.string()),
  fandomSlug: z.string(),
  tagSlugs: z.array(z.string()),
};
export const publicSummarySchema = z.strictObject({
  ...publicMetadata,
  chapterCount: z.number().int().positive(),
  excerpt: z.string().max(180),
});
const facetSchema = z.strictObject({
  value: z.string(),
  label: z.string(),
  main: z.string().optional(),
  translations: z.partialRecord(readingLocaleSchema, z.string()).optional(),
  terms: z.array(z.string()).optional(),
  redirects: z.array(z.string()).optional(),
  count: z.number().int().positive(),
});
export const catalogFacetsSchema = z.strictObject({
  fandoms: z.array(facetSchema),
  tags: z.array(facetSchema),
  languages: z.array(z.string()),
});
export const publicCatalogSchema = z.strictObject({
  facetsVersion: facetsVersion.optional(),
  items: z.array(publicSummarySchema).max(12),
  total: z.number().int().nonnegative(),
  nextCursor: catalogCursorSchema.nullable(),
  facets: catalogFacetsSchema,
});
export const catalogResponseSchema = z.union([
  publicCatalogSchema,
  publicCatalogSchema.omit({ facets: true }).extend({ facetsVersion }),
]);

export function parseCatalogResponse(value: unknown, sentVersion?: string) {
  const parsed = catalogResponseSchema.safeParse(value);
  if (
    !parsed.success ||
    (!('facets' in parsed.data) && parsed.data.facetsVersion !== sentVersion)
  )
    throw new Error('Invalid catalog response');
  return parsed.data;
}
export const publicStorySchema = z.strictObject({
  ...publicMetadata,
  revision: z.number().int().positive(),
  chapters: z
    .array(
      z.strictObject({
        id: z.uuid(),
        number: z.number().int().positive(),
        text: z.string(),
      }),
    )
    .min(1),
});
export type PublicSummary = z.infer<typeof publicSummarySchema>;
export type PublicCatalog = z.infer<typeof publicCatalogSchema>;
export type PublicStory = z.infer<typeof publicStorySchema>;
export type CatalogFacets = z.infer<typeof catalogFacetsSchema>;

export function localizedFacets(
  facets: CatalogFacets,
  locale: z.infer<typeof readingLocaleSchema>,
) {
  const translate = (option: CatalogFacets['tags'][number]) => ({
    ...option,
    label: option.translations?.[locale] ?? option.main ?? option.label,
  });
  return {
    ...facets,
    fandoms: facets.fandoms.map(translate),
    tags: facets.tags.map(translate),
  };
}

export function readCatalogQuery(params: URLSearchParams) {
  const keys = [
    'search',
    'fandom',
    'language',
    'tag',
    'cursor',
    'locale',
    'facetsVersion',
  ];
  if (
    [...params.keys()].some((key) => !keys.includes(key)) ||
    keys
      .filter((key) => key !== 'tag')
      .some((key) => params.getAll(key).length > 1)
  )
    return catalogQuerySchema.safeParse(null);
  return catalogQuerySchema.safeParse({
    ...(params.has('facetsVersion')
      ? { facetsVersion: params.get('facetsVersion') }
      : {}),
    locale: params.get('locale') ?? undefined,
    search: params.get('search') ?? '',
    fandom: params.get('fandom') ?? '',
    language: params.get('language') ?? '',
    tags: [...new Set(params.getAll('tag'))],
    ...(params.has('cursor') ? { cursor: params.get('cursor') } : {}),
  });
}

export function catalogSearchParams(query: Partial<CatalogQuery>) {
  const params = new URLSearchParams();
  for (const key of [
    'search',
    'fandom',
    'language',
    'cursor',
    'facetsVersion',
    'locale',
  ] as const) {
    if (query[key]) params.set(key, query[key]);
  }
  for (const tag of new Set(query.tags ?? [])) params.append('tag', tag);
  return params;
}

export function readingOpenApiPaths() {
  const json = (schema: z.ZodType) => ({
    'application/json': {
      schema: z.toJSONSchema(schema, { target: 'openapi-3.0' }),
    },
  });
  const response = (schema: z.ZodType) => ({
    '200': {
      description: 'Публичные данные без сессии',
      content: json(schema),
    },
    '422': { description: 'Некорректный запрос' },
    '503': { description: 'Временная недоступность' },
  });
  return {
    '/api/stories': {
      get: {
        operationId: 'listPublicStories',
        security: [],
        parameters: [
          ...(
            [
              'search',
              'fandom',
              'language',
              'cursor',
              'locale',
              'facetsVersion',
            ] as const
          ).map((name) => ({
            in: 'query',
            name,
            schema: z.toJSONSchema(catalogQuerySchema.shape[name], {
              target: 'openapi-3.0',
            }),
          })),
          {
            in: 'query',
            name: 'tag',
            style: 'form',
            explode: true,
            schema: z.toJSONSchema(catalogQuerySchema.shape.tags, {
              target: 'openapi-3.0',
            }),
          },
        ],
        responses: response(catalogResponseSchema),
      },
    },
    '/api/stories/{storyId}': {
      get: {
        operationId: 'getPublicStory',
        security: [],
        parameters: [
          {
            in: 'query',
            name: 'locale',
            schema: z.toJSONSchema(readingLocaleSchema, {
              target: 'openapi-3.0',
            }),
          },
          {
            in: 'path',
            name: 'storyId',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ],
        responses: {
          ...response(publicStorySchema),
          '404': { description: 'Книга отсутствует или недоступна' },
        },
      },
    },
  };
}
