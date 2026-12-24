import { z } from 'zod';
import { limitStats } from './limits.js';
import { requestMessages } from './prompts.js';
import {
  scenario,
  configuration,
  experiment,
  dataset,
  notebook,
  prompt,
} from './prompts.js';

const provider = z.enum(['openrouter', 'polza']);
export type Provider = z.infer<typeof provider>;
const money = z
  .string()
  .regex(/^((0|[1-9]\d{0,5})(\.\d{1,12})?|1000000(\.0{1,12})?)$/);
const limit = money.regex(/[1-9]/);
export const bookBudget = z.union([z.literal('0'), limit]);
const slots = z.int().min(1).max(32);
const testChapter = z.strictObject({
  id: z.uuid(),
  text: z.string(),
  memory: dataset.shape.memory
    .refine(
      (value) =>
        Object.values(value).filter(Boolean).join('\n').length <= 40000,
    )
    .optional(),
});
export const testStory = z.strictObject({
  revision: z.uuid().optional(),
  id: z.uuid(),
  data: dataset,
  chapters: z.array(testChapter),
  candidate: testChapter.optional(),
});
export type TestStory = z.infer<typeof testStory>;
export function missingChapters(book: TestStory, s: string) {
  const prior =
    s === 'continuation' ? book.chapters : book.chapters.slice(0, -1);
  return prior.length - 1 - prior.findLastIndex((c) => !!c.memory);
}
export function testStep(book: TestStory, s: string, instructions = '') {
  const last = book.chapters.at(-1),
    prior = s === 'continuation' ? book.chapters : book.chapters.slice(0, -1);
  const checkpoint = prior.findLastIndex((c) => !!c.memory);
  return {
    ...book.data,
    previous: (s === 'memory' ? prior.slice(checkpoint + 1) : prior)
      .slice(-30)
      .map((v) => v.text),
    chapter_number: prior.length + 1,
    original_chapter: s === 'rewrite' ? (last?.text ?? '') : '',
    new_chapter: s === 'memory' ? (last?.text ?? '') : '',
    memory: prior[checkpoint]?.memory ?? {},
    instructions,
  };
}
const routing = {
  reserveMode: z.enum(['standard', 'strict']).optional(),
  strategy: z.enum(['economy', 'balanced', 'speed']).optional(),
  markup: z.int().min(0).max(100).optional(),
};
export const limitsSchema = z.strictObject({
  ...routing,
  monthly: limit,
  single: limit,
  sandbox: limit,
  parallel: slots,
  background: slots,
});
export const aiAudience = z.enum(['owners', 'selected', 'all']);
export const studioCommand = z.strictObject({
  action: z.literal('studio'),
  requestKey: z.uuid(),
  revision: z.int().nonnegative(),
  command: z.discriminatedUnion('type', [
    z.strictObject({
      type: z.literal('settle'),
      id: z.uuid(),
      actual: money,
    }),
    z.strictObject({ type: z.literal('activate'), bookLimit: bookBudget }),
    z.strictObject({ type: z.literal('audience'), audience: aiAudience }),
    z.strictObject({
      type: z.literal('connect'),
      provider,
      key: z.string().regex(/^[!-~]{12,512}$/),
    }),
    z.strictObject({ type: z.enum(['sync', 'check']), provider }),
    z.strictObject({
      type: z.literal('disconnect'),
      provider,
      confirmed: z.literal(true),
    }),
    z.strictObject({
      type: z.literal('limits'),
      provider,
      limits: limitsSchema,
    }),
    z.strictObject({
      type: z.literal('pause'),
      provider: provider.optional(),
      paused: z.boolean(),
    }),
    z.strictObject({
      type: z.literal('choose'),
      model: z.uuid(),
      chosen: z.boolean(),
    }),
    z.strictObject({
      type: z.literal('run'),
      retryOf: z.uuid().optional(),
      model: z.uuid(),
      test: experiment.optional(),
      cycle: z.boolean().optional(),
      book: z.uuid().optional(),
      step: z
        .strictObject({
          scenario,
          config: configuration,
          prompt,
          instructions: dataset.shape.instructions,
          revision: z.uuid(),
        })
        .optional(),
      last: z.uuid().optional(),
    }),
    z.strictObject({
      type: z.literal('testDecision'),
      revision: z.uuid(),
      id: z.uuid(),
      choice: z.enum(['accept', 'reject', 'remove']),
    }),
    z.strictObject({ type: z.literal('draft'), scenario, prompt }),
    z.strictObject({
      type: z.literal('publish'),
      scenario,
      prompt,
      comment: z.string().max(500),
    }),
    z.strictObject({
      type: z.literal('configureScenario'),
      scenario,
      config: configuration,
      activate: z.boolean(),
    }),
    z.strictObject({
      type: z.literal('sample'),
      id: z.uuid(),
      name: z.string().trim().min(1).max(100),
      data: dataset,
    }),
    z.strictObject({ type: z.literal('removeSample'), id: z.uuid() }),
    z.strictObject({
      type: z.literal('history'),
      id: z.uuid(),
      action: z.enum(['favorite', 'unfavorite', 'delete']),
    }),
  ]),
});
export type StudioCommand = z.infer<typeof studioCommand>;
const text = z.string();
const nullable = text.nullable();
const count = z.int().nonnegative();
export const modelInfo = z.strictObject({
  route: z.string().min(1).max(128).optional(),
  tariffVersion: z.literal(2).optional(),
  name: text,
  developer: text,
  description: text,
  context: count,
  max: count,
  input: nullable,
  output: nullable,
  features: z.array(text),
  blocked: nullable,
});
export type ModelInfo = z.infer<typeof modelInfo>;
export const studioState = z.strictObject({
  analytics: z.array(limitStats).optional(),
  audience: aiAudience.optional(),
  bookLimit: text.optional(),
  bookProvider: provider.optional(),
  stories: z.array(testStory).optional(),
  storyIndex: z
    .array(
      z.strictObject({
        id: z.uuid(),
        title: text,
        revision: z.uuid(),
        candidate: z.boolean(),
        count: count,
      }),
    )
    .optional(),
  moreStories: z.boolean().optional(),
  moreTests: z.boolean().optional(),
  readyRoutes: count.optional(),
  memoryIssue: z.string().optional(),
  verifiedRoutes: count.optional(),
  historical: z.boolean().optional(),
  books: z.array(notebook).optional(),
  samples: z
    .array(z.strictObject({ id: z.uuid(), name: text, data: dataset }))
    .optional(),
  revision: count,
  paused: z.boolean(),
  encrypted: z.boolean(),
  tested: z.boolean(),
  providers: z.array(
    z.strictObject({
      id: provider,
      suffix: nullable,
      paused: z.boolean(),
      removing: z.boolean(),
      issue: nullable,
      balance: nullable,
      synced: nullable,
      ...routing,
      monthly: text,
      single: text,
      sandbox: text,
      parallel: slots,
      background: slots,
      spent: text,
      held: text,
      unknown: text,
      used: text,
      testUsed: text,
      percent: count,
    }),
  ),
  models: z.array(
    modelInfo.extend({
      id: z.uuid(),
      provider,
      remote: text,
      chosen: z.boolean(),
      available: z.boolean(),
      scenarios: z.array(text),
      stats: z
        .strictObject({
          calls: count,
          ms: count.nullable(),
          average: nullable,
          errors: count,
        })
        .nullable(),
    }),
  ),
  calls: z.array(
    z.strictObject({
      id: z.uuid(),
      modelId: z.uuid(),
      provider,
      status: text,
      error: nullable,
      createdAt: text,
      ms: count.nullable(),
      input: count.nullable(),
      output: count.nullable(),
      actual: nullable,
      ceiling: text,
      result: nullable,
      test: experiment.optional(),
      scenario: scenario.optional(),
      favorite: z.boolean().optional(),
      messages: requestMessages.optional(),
      tariff: modelInfo.optional(),
      finish: nullable.optional(),
      testBook: z.uuid().optional(),
      retryOf: z.uuid().optional(),
    }),
  ),
});
export type StudioState = z.infer<typeof studioState>;
export const example =
  'Придумай в трёх предложениях начало истории о маяке, который каждую ночь меняет остров. Главная героиня — картограф Лея.';
export const exampleTokens = 256;
