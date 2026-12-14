import { z } from 'zod';

export const storyLanguages = ['ru', 'en', 'es', 'pt-BR'] as const;
export const storyLanguageSchema = z.enum(storyLanguages);
export const creationInputSchema = z.strictObject({
  title: z.string().max(200),
  language: storyLanguageSchema,
  fandom: z.string().max(200),
  world: z.string().max(10_000),
  characters: z
    .array(
      z.strictObject({
        name: z.string().max(100),
        description: z.string().max(2_000),
      }),
    )
    .max(20),
  tags: z.array(z.string().max(50)).max(20),
  publish: z.boolean(),
});
export type CreationInput = z.infer<typeof creationInputSchema>;
export function emptyCreationInput(
  language: CreationInput['language'],
): CreationInput {
  return {
    title: '',
    language,
    fandom: '',
    world: '',
    characters: [],
    tags: [],
    publish: true,
  };
}
export const readyCreationInputSchema = creationInputSchema.refine(
  (input) => Boolean(input.title.trim() && input.world.trim()),
  { message: 'Заполните название, мир и завязку.' },
);
export const saveDraftSchema = z.strictObject({
  expectedRevision: z.int().nonnegative(),
  saveKey: z.uuid(),
  input: creationInputSchema,
});
export const newDraftSchema = z.strictObject({
  expectedRevision: z.int().positive(),
  saveKey: z.uuid(),
  language: storyLanguageSchema,
});
export const startFirstChapterSchema = z.strictObject({
  kind: z.literal('first_chapter'),
  draftId: z.uuid(),
  expectedRevision: z.int().positive(),
});
export const draftSchema = z.strictObject({
  id: z.uuid(),
  revision: z.int().positive(),
  saveKey: z.uuid(),
  input: creationInputSchema,
  operationId: z.uuid().nullable(),
});
export const balanceSchema = z.strictObject({
  availableChapters: z.int().nonnegative(),
  reservedChapters: z.int().nonnegative(),
});
export const operationSchema = z.strictObject({
  id: z.uuid(),
  requestKey: z.uuid(),
  draftId: z.uuid(),
  status: z.enum(['queued', 'running', 'succeeded', 'failed']),
  createdAt: z.iso.datetime(),
  result: z.strictObject({ storyId: z.uuid() }).nullable(),
  failure: z
    .enum(['GENERATION_FAILED', 'WORKER_INTERRUPTED', 'ACCOUNT_BLOCKED'])
    .nullable(),
});
export const workspaceSchema = z.strictObject({
  accountId: z.uuid(),
  canCreatePrivateStories: z.boolean(),
  balance: balanceSchema,
  draft: draftSchema.nullable(),
  operation: operationSchema.nullable(),
});
export const savedStorySchema = z.strictObject({
  id: z.uuid(),
  input: creationInputSchema,
  published: z.boolean(),
  chapter: z.strictObject({ id: z.uuid(), text: z.string().min(1) }),
});
export type CreationDraft = z.infer<typeof draftSchema>;
export type GenerationOperation = z.infer<typeof operationSchema>;
export type CreationWorkspace = z.infer<typeof workspaceSchema>;
export type SavedStory = z.infer<typeof savedStorySchema>;

export const ownedStorySummarySchema = z.strictObject({
  id: z.uuid(),
  title: z.string().max(200),
  language: storyLanguageSchema,
  fandom: z.string().max(200),
  world: z.string().max(10_000),
  tags: z.array(z.string().max(50)).max(20),
  published: z.boolean(),
  createdAt: z.iso.datetime(),
});
export const ownedStoriesSchema = z.strictObject({
  accountId: z.uuid(),
  items: z.array(ownedStorySummarySchema).max(12),
  nextCursor: z.uuid().nullable(),
  pendingCreation: z
    .strictObject({ title: z.string().max(200), operation: operationSchema })
    .nullable(),
});
export type OwnedStorySummary = z.infer<typeof ownedStorySummarySchema>;
export type OwnedStories = z.infer<typeof ownedStoriesSchema>;

export const authoringErrorSchema = z.strictObject({
  error: z.strictObject({
    code: z.enum([
      'AUTHENTICATION_REQUIRED',
      'ACCOUNT_BLOCKED',
      'CSRF_REJECTED',
      'INVALID_REQUEST',
      'SERVICE_UNAVAILABLE',
      'RESOURCE_NOT_FOUND',
      'DRAFT_CONFLICT',
      'DRAFT_LOCKED',
      'DRAFT_COMPLETED',
      'IDEMPOTENCY_KEY_CONFLICT',
      'GENERATION_ACTIVE',
      'INSUFFICIENT_BALANCE',
      'VALIDATION_FAILED',
      'ACTION_FORBIDDEN',
    ]),
  }),
});

export function authoringOpenApiPaths() {
  const json = (schema: z.ZodType) => ({
    'application/json': {
      schema: z.toJSONSchema(schema, { target: 'openapi-3.0' }),
    },
  });
  const mutationParameters = [
    {
      in: 'header',
      name: 'Origin',
      required: true,
      schema: { type: 'string' },
    },
    {
      in: 'header',
      name: 'X-CSRF-Token',
      required: true,
      schema: { type: 'string' },
    },
  ];
  const operation = (
    operationId: string,
    response: z.ZodType,
    request?: z.ZodType,
  ) => ({
    operationId,
    security: [{ sessionCookie: [] }],
    ...(request
      ? { requestBody: { required: true, content: json(request) } }
      : {}),
    ...(request ? { parameters: mutationParameters } : {}),
    responses: {
      '200': { description: 'Успех', content: json(response) },
      '400': {
        description: 'Некорректный запрос',
        content: json(authoringErrorSchema),
      },
      '401': {
        description: 'Требуется вход',
        content: json(authoringErrorSchema),
      },
      '403': {
        description: 'Нет доступа или неверный CSRF/Origin',
        content: json(authoringErrorSchema),
      },
      '404': {
        description: 'Ресурс отсутствует или недоступен',
        content: json(authoringErrorSchema),
      },
      '409': {
        description: 'Конфликт ревизии, действия, слота или баланса',
        content: json(authoringErrorSchema),
      },
      '413': {
        description: 'Запрос слишком большой',
        content: json(authoringErrorSchema),
      },
      '422': {
        description: 'Некорректный ввод',
        content: json(authoringErrorSchema),
      },
      '503': {
        description: 'Временная недоступность; исход записи нужно сверить',
        content: json(authoringErrorSchema),
      },
    },
  });
  return {
    '/api/me/stories': {
      get: {
        ...operation('listOwnSavedStories', ownedStoriesSchema),
        parameters: [
          {
            in: 'query',
            name: 'cursor',
            required: false,
            schema: { type: 'string', format: 'uuid' },
            description:
              '12 книг, новые сначала; курсор из предыдущей страницы.',
          },
        ],
      },
    },
    '/api/me/creation-workspace': {
      get: operation('getCreationWorkspace', workspaceSchema),
    },
    '/api/me/chapter-balance': {
      get: operation('getChapterBalance', balanceSchema),
    },
    '/api/me/creation-draft': {
      put: operation('saveCreationDraft', draftSchema, saveDraftSchema),
    },
    '/api/me/creation-draft/new': {
      post: operation('newCreationDraft', draftSchema, newDraftSchema),
    },
    '/api/generation-operations': {
      post: {
        ...operation(
          'startFirstChapter',
          operationSchema,
          startFirstChapterSchema,
        ),
        parameters: [
          ...mutationParameters,
          {
            in: 'header',
            name: 'Idempotency-Key',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ],
        responses: {
          ...operation('startFirstChapter', operationSchema).responses,
          '202': {
            description: 'Операция принята после commit',
            content: json(operationSchema),
          },
        },
      },
    },
    '/api/generation-operations/{operationId}': {
      get: {
        ...operation('getOwnGenerationOperation', operationSchema),
        parameters: [
          {
            in: 'path',
            name: 'operationId',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ],
      },
    },
    '/api/me/generation-operations': {
      get: {
        ...operation('findOwnGenerationOperation', operationSchema.nullable()),
        parameters: [
          {
            in: 'query',
            name: 'requestKey',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ],
      },
    },
    '/api/me/stories/{storyId}': {
      get: {
        ...operation('getOwnSavedStory', savedStorySchema),
        parameters: [
          {
            in: 'path',
            name: 'storyId',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ],
      },
    },
  };
}
