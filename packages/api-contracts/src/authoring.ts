import { z } from 'zod';

export const storyLanguages = ['ru', 'en', 'es', 'pt-BR'] as const;
export const storyLanguageSchema = z.enum(storyLanguages);
const recipient = z.strictObject({ provider: z.string(), model: z.string() });
export const recipientsSchema = z.strictObject({
  text: recipient,
  memory: recipient,
  continuation: recipient.optional(),
  rewrite: recipient.optional(),
});
export const consentChange = z.strictObject({
  subject: z.uuid(),
  revision: z.int().nonnegative(),
  recipients: recipientsSchema.nullable(),
  granted: z.boolean(),
});
export const consentView = consentChange.extend({
  required: z.boolean(),
  processing: z.boolean().optional(),
  memoryFailed: z.boolean().optional(),
});
const selection = z.strictObject({ entryId: z.uuid() });
const tagChoice = z.union([
  selection,
  z.strictObject({ propose: z.literal(true) }),
]);
export const suggestionQuerySchema = z.strictObject({
  kind: z.enum(['tag', 'fandom']),
  q: z
    .string()
    .max(200)
    .refine((q) => !q.includes('\0')),
  locale: storyLanguageSchema,
});
export const suggestionsSchema = z
  .array(z.strictObject({ id: z.uuid(), name: z.string(), label: z.string() }))
  .max(20);
export const currentTagsSchema = z.strictObject({
  revision: z.int().positive(),
  tags: z.array(
    z.union([
      selection.extend({
        name: z.string(),
        translations: z.record(z.string(), z.string()),
      }),
      z.strictObject({ pending: z.literal(true), name: z.string() }),
    ]),
  ),
});
export const saveTagsSchema = z.strictObject({
  expectedRevision: z.int().positive(),
  requestKey: z.uuid(),
  tags: z
    .array(
      z.union([
        selection,
        z.strictObject({
          propose: z.literal(true),
          text: z
            .string()
            .trim()
            .min(1)
            .max(50)
            .refine((t) => !t.includes('\0')),
        }),
      ]),
    )
    .max(20),
});
export type CurrentTags = z.infer<typeof currentTagsSchema>;
export type SaveTags = z.infer<typeof saveTagsSchema>;
export const creationInputSchema = z
  .strictObject({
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
    classification: z
      .strictObject({
        fandom: selection.nullable(),
        tags: z.array(tagChoice.nullable()).max(20),
      })
      .optional(),
    publish: z.boolean(),
  })
  .refine(
    ({ classification, tags }) =>
      (!classification || classification.tags.length === tags.length) &&
      tags.every((tag, i) => !classification?.tags[i] || !!tag.trim()),
    { message: 'Проверьте выбранные метки.' },
  );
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
export const storySnapshotSchema = creationInputSchema.refine(
  (input) => Boolean(input.title.trim() && input.world.trim()),
  { message: 'Заполните название, мир и завязку.' },
);
export const readyCreationInputSchema = storySnapshotSchema.refine(
  (input) =>
    !!input.fandom.trim() && !input.classification?.tags.includes(null),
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
export const continuationInputSchema = z.strictObject({
  instructions: z.string().max(10_000),
});
export const saveContinuationDraftSchema = z.strictObject({
  expectedRevision: z.int().nonnegative(),
  saveKey: z.uuid(),
  input: continuationInputSchema,
});
export const startContinuationSchema = z.strictObject({
  kind: z.literal('continuation'),
  storyId: z.uuid(),
  draftId: z.uuid(),
  expectedRevision: z.int().positive(),
  expectedStoryRevision: z.int().positive(),
  baseChapterId: z.uuid(),
});
export const startRewriteSchema = startContinuationSchema.extend({
  kind: z.literal('rewrite'),
});
export const startGenerationSchema = z.discriminatedUnion('kind', [
  startFirstChapterSchema,
  startContinuationSchema,
  startRewriteSchema,
]);
export const continuationSnapshotSchema = z.strictObject({
  storyInput: storySnapshotSchema,
  instructions: z.string().max(10_000),
  baseChapterId: z.uuid(),
  expectedStoryRevision: z.int().positive(),
  nextChapterNumber: z.int().min(2),
});
export const rewriteSnapshotSchema = z.strictObject({
  storyInput: storySnapshotSchema,
  instructions: z.string().max(10_000),
  baseChapterId: z.uuid(),
  baseText: z.string().min(1),
  expectedStoryRevision: z.int().positive(),
  chapterNumber: z.int().positive(),
});
export const continuationDraftSchema = z.strictObject({
  id: z.uuid(),
  revision: z.int().positive(),
  saveKey: z.uuid(),
  input: continuationInputSchema,
  operationId: z.uuid().nullable(),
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
const aiReasons = [
  'AI_TRUNCATED',
  'AI_EMPTY',
  'AI_REFUSED',
  'AI_CONTEXT',
  'AI_CONSENT',
  'AI_MODEL',
  'AI_PAUSED',
  'AI_PREPARATION',
  'AI_UNKNOWN',
] as const;
export type AiReason = (typeof aiReasons)[number];
export const operationSchema = z.strictObject({
  aiReason: z.enum(aiReasons).optional(),
  id: z.uuid(),
  requestKey: z.uuid(),
  draftId: z.uuid(),
  kind: z
    .enum(['first_chapter', 'continuation', 'rewrite'])
    .default('first_chapter'),
  targetStoryId: z.uuid().nullable().default(null),
  baseChapterId: z.uuid().nullable().default(null),
  chapterNumber: z.int().positive().nullable().default(null),
  status: z.enum(['queued', 'running', 'succeeded', 'failed']),
  createdAt: z.iso.datetime(),
  result: z
    .strictObject({
      storyId: z.uuid(),
      chapterId: z.uuid().optional(),
      candidateId: z.uuid().optional(),
    })
    .nullable(),
  failure: z
    .enum(['GENERATION_FAILED', 'WORKER_INTERRUPTED', 'ACCOUNT_BLOCKED'])
    .nullable(),
});
export const workspaceSchema = z.strictObject({
  aiRequired: z.boolean().optional(),
  aiRestricted: z.boolean().optional(),
  accountId: z.uuid(),
  canCreatePrivateStories: z.boolean(),
  balance: balanceSchema,
  draft: draftSchema.nullable(),
  operation: operationSchema.nullable(),
});
export const savedStorySchema = z.strictObject({
  aiConsent: consentView.optional(),
  aiRestricted: z.boolean().optional(),
  currentTags: currentTagsSchema.optional(),
  id: z.uuid(),
  input: creationInputSchema,
  published: z.boolean(),
  chapter: z.strictObject({ id: z.uuid(), text: z.string().min(1) }),
  revision: z.int().positive().default(1),
  chapters: z
    .array(
      z.strictObject({
        id: z.uuid(),
        number: z.int().positive(),
        text: z.string().min(1),
        operationId: z.uuid().nullable().default(null),
      }),
    )
    .default([]),
});
export const candidateChoiceSchema = z.enum(['accept', 'keep_current']);
export const candidateSchema = z.strictObject({
  id: z.uuid(),
  chapterId: z.uuid(),
  originalText: z.string().min(1),
  text: z.string().min(1),
  choice: candidateChoiceSchema.nullable(),
});
export const candidateDecisionSchema = z.strictObject({
  candidateId: z.uuid(),
  expectedStoryRevision: z.int().positive(),
  choice: candidateChoiceSchema,
});
export const rewriteStateSchema = z.strictObject({
  draft: continuationDraftSchema.nullable(),
  operation: operationSchema.nullable(),
  candidate: candidateSchema.nullable(),
});
export const continuationWorkspaceSchema = z.strictObject({
  accountId: z.uuid(),
  storyId: z.uuid(),
  storyRevision: z.int().positive(),
  latestChapterId: z.uuid(),
  nextChapterNumber: z.int().min(2),
  balance: balanceSchema,
  draft: continuationDraftSchema.nullable(),
  operation: operationSchema.nullable(),
  rewrite: rewriteStateSchema.nullable().optional(),
});
export type ChapterCandidate = z.infer<typeof candidateSchema>;
export type CandidateDecision = z.infer<typeof candidateDecisionSchema>;
export type StartRewrite = z.infer<typeof startRewriteSchema>;
export type ContinuationWorkspace = z.infer<typeof continuationWorkspaceSchema>;
export type ContinuationDraft = z.infer<typeof continuationDraftSchema>;
export type StartContinuation = z.infer<typeof startContinuationSchema>;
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
  continuation: operationSchema.nullable().default(null),
  rewrite: operationSchema.nullable().default(null),
  pendingCandidate: z
    .strictObject({ id: z.uuid(), chapterId: z.uuid() })
    .nullable()
    .default(null),
  chapterCount: z.int().positive().default(1),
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
      'STORY_CONFLICT',
      'CANDIDATE_PENDING',
      'CANDIDATE_DECISION_CONFLICT',
      'IDEMPOTENCY_KEY_CONFLICT',
      'GENERATION_ACTIVE',
      'INSUFFICIENT_BALANCE',
      'VALIDATION_FAILED',
      'ACTION_FORBIDDEN',
      ...aiReasons,
      'AI_RESTRICTED',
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
    '/api/me/ai-consent': {
      get: {
        ...operation('getAiConsent', consentView),
        parameters: [
          {
            in: 'query',
            name: 'id',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ],
      },
      put: operation('changeAiConsent', consentView, consentChange),
    },
    '/api/me/chapter-balance': {
      get: operation('getChapterBalance', balanceSchema),
    },
    '/api/dictionary/suggestions': {
      get: {
        ...operation('dictionarySuggestions', suggestionsSchema),
        parameters: Object.entries(suggestionQuerySchema.shape).map(
          ([name, value]) => ({
            name,
            in: 'query',
            required: true,
            schema: value.toJSONSchema({ target: 'openapi-3.0' }),
          }),
        ),
      },
    },
    '/api/me/stories/{storyId}/tags': {
      put: {
        ...operation('saveStoryTags', currentTagsSchema, saveTagsSchema),
        parameters: [
          ...mutationParameters,
          {
            in: 'path',
            name: 'storyId',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ],
      },
    },
    '/api/me/creation-draft': {
      put: operation('saveCreationDraft', draftSchema, saveDraftSchema),
    },
    '/api/me/creation-draft/new': {
      post: operation('newCreationDraft', draftSchema, newDraftSchema),
    },
    '/api/me/stories/{storyId}/continuation': {
      get: {
        ...operation('getContinuationWorkspace', continuationWorkspaceSchema),
        parameters: [
          {
            in: 'path',
            name: 'storyId',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ],
      },
      put: {
        ...operation(
          'saveContinuationDraft',
          continuationDraftSchema,
          saveContinuationDraftSchema,
        ),
        parameters: [
          ...mutationParameters,
          {
            in: 'path',
            name: 'storyId',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ],
      },
    },
    '/api/me/stories/{storyId}/rewrite': {
      put: {
        ...operation(
          'saveRewriteDraft',
          continuationDraftSchema,
          saveContinuationDraftSchema,
        ),
        parameters: [
          ...mutationParameters,
          {
            in: 'path',
            name: 'storyId',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ],
      },
    },
    '/api/me/stories/{storyId}/rewrite/decision': {
      put: {
        ...operation(
          'decideChapterCandidate',
          candidateSchema,
          candidateDecisionSchema,
        ),
        parameters: [
          ...mutationParameters,
          {
            in: 'path',
            name: 'storyId',
            required: true,
            schema: { type: 'string', format: 'uuid' },
          },
        ],
      },
    },
    '/api/generation-operations': {
      post: {
        ...operation('startGeneration', operationSchema, startGenerationSchema),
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
