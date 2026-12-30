import { z } from 'zod';
import {
  purchaseHistory,
  storeResult,
  testPayment,
  paymentResult,
  salesAccess,
  salesOrder,
  supportOrder,
  orderId,
  quoteRequest,
  quoteResult,
  redeemRequest,
  redeemResult,
} from './sales.js';
export {
  purchaseHistory,
  testPayment,
  paymentResult,
  checkoutRequest,
  type TestPayment,
  type OrderReceipt,
  storeResult,
  type StoreResult,
  salesAccess,
  salesOrder,
  supportOrder,
  orderId,
  salesMode,
  salesOffer,
  conflictsWithPercent,
  type SalesOffer,
  quoteRequest,
  redeemRequest,
  quoteResult,
  redeemResult,
  salesCatalog,
  salesCurrencies,
  salesPackage,
  type SalesCatalog,
} from './sales.js';
export * from './limits.js';
import { studioCommand } from './studio.js';
export {
  aiAudience,
  bookBudget,
  studioCommand,
  testStory,
  type TestStory,
  testStep,
  missingChapters,
  modelInfo,
  limitsSchema,
  example,
  exampleTokens,
} from './studio.js';
export type {
  StudioCommand,
  StudioState,
  Provider,
  ModelInfo,
} from './studio.js';
import {
  revealRequest,
  revealResult,
  consoleQuery,
  consoleResult,
  consoleChange,
  consoleReceipt,
} from './console.js';
export {
  revealRequest,
  revealResult,
  consoleQuery,
  consoleResult,
  consoleChange,
  consoleReceipt,
  settingsSchema,
  operations,
  templateSchema,
} from './console.js';
export type {
  ConsoleQuery,
  ConsoleResult,
  ConsoleChange,
  ConsoleRow,
  Settings,
  Operation,
} from './console.js';

const id = z.uuid().toLowerCase();
const revision = z.int().positive();
const count = z.int().nonnegative();
const name = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((value) => !value.includes('\0'));
const labels = {
  name,
  translations: z.strictObject({
    ru: name.optional(),
    en: name.optional(),
    es: name.optional(),
    'pt-BR': name.optional(),
  }),
  aliases: z.array(name),
};
const item = { id, revision };
const target = { targetId: id, targetRevision: revision };
const pair = { ...item, ...target };
const effect = { sourceCount: count, targetCount: count, combinedCount: count };
export const previewSchema = z.strictObject(pair);
export const impactSchema = z.strictObject(effect);
const command = { ...item, requestKey: id };
export const adminCommandSchema = z.discriminatedUnion('action', [
  z.strictObject({ ...command, action: z.literal('approve'), ...labels }),
  z.strictObject({ ...command, action: z.literal('edit'), ...labels }),
  z.strictObject({
    ...command,
    action: z.literal('link'),
    ...target,
    addAlias: z.boolean().optional(),
  }),
  z.strictObject({ ...command, action: z.literal('reject') }),
  z.strictObject({
    ...command,
    action: z.literal('merge'),
    ...target,
    impact: impactSchema,
  }),
]);
export const receiptSchema = z.strictObject({ requestKey: id, revision });
export const adminDataSchema = z.strictObject({
  accountId: id,
  proposals: z.array(
    z.strictObject({
      ...item,
      text: z.string(),
      proposalKind: z.enum(['tag', 'fandom']).optional(),
      storyCount: count.optional(),
      status: z.enum(['pending', 'rejected']),
    }),
  ),
  entries: z.array(
    z.strictObject({
      ...item,
      ...labels,
      kind: z.enum(['tag', 'fandom']),
      slug: z.string(),
      publicCount: count,
    }),
  ),
});
export type AdminData = z.infer<typeof adminDataSchema>;
export const dictionaryPageQuery = z.strictObject({
  proposalKind: z.enum(['tag', 'fandom']).optional(),
  similar: z.boolean().optional(),
  section: z.enum(['pending', 'rejected', 'tag', 'fandom']),
  page: z.int().min(1).max(10000),
  search: z
    .string()
    .max(200)
    .regex(/^[^\0]*$/),
});
export const dictionaryPage = adminDataSchema.extend({
  more: z.boolean(),
  counts: z.strictObject({ tag: count, fandom: count }).optional(),
});
export type DictionaryPageQuery = z.infer<typeof dictionaryPageQuery>;
export type AdminCommand = z.infer<typeof adminCommandSchema>;
export type MergePreview = z.infer<typeof previewSchema>;
export type MergeImpact = z.infer<typeof impactSchema>;

export function adminOpenApiPaths(simulation = false) {
  const json = (schema: z.ZodType) => ({
    'application/json': {
      schema: z.toJSONSchema(schema, { target: 'openapi-3.0', io: 'input' }),
    },
  });
  const operation = (output: z.ZodType, input?: z.ZodType) => ({
    security: [{ sessionCookie: [] }],
    ...(input
      ? {
          parameters: [
            {
              name: 'X-CSRF-Token',
              in: 'header',
              required: true,
              schema: { type: 'string' },
            },
          ],
          requestBody: { required: true, content: json(input) },
        }
      : {}),
    responses: {
      200: { description: 'Успешно', content: json(output) },
      401: { description: 'Нужен вход' },
      403: { description: 'Доступ запрещён' },
      409: { description: 'Конфликт изменений' },
      422: { description: 'Некорректные данные' },
    },
  });
  const order = (schema: z.ZodType) => ({
    ...operation(schema),
    parameters: [
      {
        name: 'id',
        in: 'path',
        required: true,
        schema: z.toJSONSchema(orderId, { target: 'openapi-3.0', io: 'input' }),
      },
    ],
    responses: {
      ...operation(schema).responses,
      404: { description: 'Заказ не найден' },
    },
  });
  return {
    ...(simulation
      ? {
          '/api/sales/test-payment': {
            post: operation(paymentResult, testPayment),
          },
        }
      : {}),
    '/api/sales/store': {
      get: {
        ...operation(storeResult),
        security: [{}, { sessionCookie: [] }],
        parameters: [
          {
            name: 'preference',
            in: 'query',
            schema: { type: 'string', pattern: '^[A-Z]{2,3}$' },
          },
        ],
      },
    },
    '/api/sales/quote': { post: operation(quoteResult, quoteRequest) },
    '/api/sales/redeem': { post: operation(redeemResult, redeemRequest) },
    '/api/sales/access': {
      get: { ...operation(salesAccess), security: [{}, { sessionCookie: [] }] },
    },
    '/api/me/orders': {
      get: {
        ...operation(purchaseHistory),
        parameters: [
          {
            name: 'cursor',
            in: 'query',
            schema: { type: 'string', format: 'uuid' },
          },
        ],
      },
    },
    '/api/me/orders/{id}': { get: order(salesOrder) },
    '/api/admin/orders/{id}': { get: order(supportOrder) },
    '/api/admin/query': { post: operation(consoleResult, consoleQuery) },
    '/api/admin/reveal': { post: operation(revealResult, revealRequest) },
    '/api/admin/change': {
      post: operation(consoleReceipt, z.union([consoleChange, studioCommand])),
    },
    '/api/admin/dictionary': {
      get: operation(adminDataSchema),
      post: operation(receiptSchema, adminCommandSchema),
    },
    '/api/admin/dictionary/page': {
      post: operation(dictionaryPage, dictionaryPageQuery),
    },
    '/api/admin/dictionary/preview': {
      post: operation(impactSchema, previewSchema),
    },
  };
}
export * from './prompts.js';
export { calculate, eligible, type Offer } from './sales-pricing.js';
