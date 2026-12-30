import { z } from 'zod';
import { operationSchema } from './authoring.js';
import {
  salesMode,
  supportOrder,
  writableOffer,
  salesSettings,
  salesCatalog,
  salesCurrencies,
  salesPackage,
} from './sales.js';
import { aiAudience, studioState } from './studio.js';
import { notice } from './limits.js';
import { configuration, prompt, scenario } from './prompts.js';

const uuid = z.uuid().toLowerCase();
const address = z
  .string()
  .max(320)
  .regex(/^[^\s@]+@[^\s@]+$/);
export const revealRequest = z.strictObject({ id: uuid });
export const revealResult = z.strictObject({
  id: uuid,
  actor: uuid,
  email: address,
});
const person = z.strictObject({
  role: z.enum(['user', 'admin', 'owner']),
  status: z.enum(['active', 'blocked', 'deleted', 'purged']),
  mask: z
    .string()
    .max(324)
    .regex(/^[^@\s]{0,2}••••@[^@\s]+$/u)
    .nullable(),
  email: address.optional(),
});
export const operations = ['first_chapter', 'continuation', 'rewrite'] as const;
const operation = z.enum(operations);
const failureReason = z.union([
  operationSchema.shape.aiReason.unwrap(),
  operationSchema.shape.failure.unwrap(),
]);
export type Operation = z.infer<typeof operation>;
const identifier = z.string().regex(/^[a-z][a-z0-9._-]{0,47}$/);
const cost = z.int().min(0).max(1_000_000_000);
const tokens = z.int().min(1).max(1_000_000);
export const settingsSchema = z
  .strictObject({
    providers: z
      .array(
        z.strictObject({
          id: identifier,
          enabled: z.boolean(),
          environment: z.string().regex(/^FNF_AI_[A-Z_]{1,40}$/),
          monthlyCents: cost,
        }),
      )
      .max(12),
    models: z
      .array(
        z.strictObject({
          id: identifier,
          provider: identifier,
          enabled: z.boolean(),
          context: tokens,
          inputCents: cost,
          outputCents: cost,
        }),
      )
      .max(32),
    routes: z
      .array(
        z.strictObject({
          operation,
          order: z.array(identifier).min(1).max(8),
          temperature: z.number().min(0).max(2),
          maxTokens: tokens,
          chapters: z.int().min(1).max(1000),
        }),
      )
      .max(3),
  })
  .refine(({ providers, models, routes }) => {
    const unique = (values: string[]) => new Set(values).size === values.length;
    return (
      unique(providers.map((p) => p.id)) &&
      unique(models.map((m) => m.id)) &&
      unique(routes.map((r) => r.operation)) &&
      models.every((m) =>
        providers.some((p) => p.id === m.provider && (!m.enabled || p.enabled)),
      ) &&
      routes.every(
        (r) =>
          unique(r.order) &&
          r.order.every((id) =>
            models.some(
              (m) => m.id === id && m.enabled && m.context > r.maxTokens,
            ),
          ),
      )
    );
  });
export type Settings = z.infer<typeof settingsSchema>;
export const templateSchema = z
  .string()
  .trim()
  .min(1)
  .max(4000)
  .refine(
    (v) =>
      v.includes('{{task}}') &&
      !/[{}\0]/.test(
        v.replaceAll('{{task}}', '').replaceAll('{{context}}', ''),
      ),
  );
const text = z
  .string()
  .trim()
  .max(120)
  .regex(/^[^\0]*$/);
const eventType = z.enum([
  'registration',
  'signIn',
  'bookCreated',
  'generationStarted',
  'generationFinished',
  'ledger',
  'audit',
]);
export const consoleQuery = z
  .strictObject({
    section: z.enum([
      'home',
      'sales',
      'orders',
      'revenue',
      'users',
      'books',
      'generations',
      'ledger',
      'sessions',
      'activity',
      'audit',
      'models',
      'providers',
      'scenarios',
      'management',
      'prompts',
      'testing',
      'monitor',
      'search',
      'dictionary',
    ]),
    id: uuid.optional(),
    detail: uuid.optional(),
    aiModel: uuid.optional(),
    aiStory: uuid.optional(),
    aiTests: z.array(uuid).min(1).max(2).optional(),
    historyPage: z.int().min(0).max(1000000).optional(),
    storyPage: z.int().min(0).max(1000000).optional(),
    favorites: z.boolean().optional(),
    provider: z.enum(['openrouter', 'polza']).optional(),
    source: z.enum(['author', 'service', 'sandbox']).optional(),
    promptVersion: z
      .string()
      .regex(/^[1-9]\d{0,8}$/)
      .optional(),
    errorType: text.optional(),
    currency: z.enum(['USD', 'RUB']).optional(),
    unit: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    orderStatus: supportOrder.shape.status.optional(),
    low: z
      .string()
      .regex(/^\d{1,7}(\.\d{1,12})?$/)
      .optional(),
    high: z
      .string()
      .regex(/^\d{1,7}(\.\d{1,12})?$/)
      .optional(),
    account: uuid.optional(),
    book: uuid.optional(),
    q: text.optional(),
    email: z
      .string()
      .trim()
      .pipe(z.email({ pattern: z.regexes.html5Email }).max(254))
      .optional(),
    fragment: z
      .string()
      .trim()
      .min(3)
      .max(254)
      .regex(/^[^\s\0]+$/)
      .optional(),
    role: z.enum(['user', 'admin', 'owner']).optional(),
    privacy: z.enum(['yes', 'no']).optional(),
    minBalance: z.int().min(0).max(2147483647).optional(),
    maxBalance: z.int().min(0).max(2147483647).optional(),
    kind: text.optional(),
    status: z
      .enum([
        'active',
        'blocked',
        'deleted',
        'public',
        'private',
        'withdrawn',
        'queued',
        'running',
        'failed',
        'succeeded',
        'late',
        'working',
        'errors',
        'unknown',
        'cancelled',
      ])
      .optional(),
    from: z.iso.date().optional(),
    until: z.iso.date().optional(),
    completedFrom: z.iso.datetime({ precision: 3 }).optional(),
    failureReason: failureReason.optional(),
    completedUntil: z.iso.datetime({ precision: 3 }).optional(),
    page: z.int().min(1).max(10000).default(1),
    size: z.union([z.literal(10), z.literal(25), z.literal(50)]).default(10),
    days: z
      .union([z.literal(1), z.literal(7), z.literal(14), z.literal(30)])
      .default(7),
    sort: z.enum(['recent', 'oldest', 'id']).default('recent'),
    operation: operation.default('first_chapter'),
  })
  .refine(
    (q) =>
      (q.section === 'orders' || (!q.unit && !q.orderStatus)) &&
      (!q.failureReason ||
        (q.section === 'generations' && !!q.completedFrom)) &&
      ((!q.completedFrom && !q.completedUntil) ||
        (q.section === 'generations' &&
          !!q.completedFrom &&
          !!q.completedUntil &&
          !q.completedFrom.startsWith('0000') &&
          q.completedFrom < q.completedUntil)) &&
      (!['orders', 'revenue'].includes(q.section) ||
        (!q.from?.startsWith('0000') &&
          !q.until?.startsWith('0000') &&
          (!q.from || !q.until || q.from < q.until))) &&
      (q.section !== 'revenue' ||
        (!q.from && !q.until) ||
        (!!q.from &&
          !!q.until &&
          q.from < q.until &&
          Date.parse(q.until) - Date.parse(q.from) <= 366 * 86400000)) &&
      (q.section === 'monitor' ? q.days !== 14 : q.days !== 1) &&
      (q.section !== 'activity' ||
        (!!q.account &&
          !q.book &&
          !q.detail &&
          (!q.kind || eventType.safeParse(q.kind).success) &&
          q.sort !== 'id')) &&
      (q.section === 'users' ||
        [q.email, q.role, q.privacy, q.minBalance, q.maxBalance].every(
          (v) => v === undefined,
        )) &&
      (!q.fragment || (q.section === 'users' && !q.email && !q.q)) &&
      !(q.email && q.q) &&
      (q.section !== 'users' ||
        !q.q ||
        /^[\da-f]{8}(?:-(?:[\da-f]{4}-){3}[\da-f]{12})?$/i.test(q.q)) &&
      (!(q.low || q.high) || !!q.currency) &&
      (q.minBalance === undefined ||
        q.maxBalance === undefined ||
        q.minBalance <= q.maxBalance),
  );
export type ConsoleQuery = z.infer<typeof consoleQuery>;
const base = {
  requestKey: uuid,
  revision: z.int().min(0).max(2147483646),
  reason: text.optional().transform((value) => value || undefined),
};
export const consoleChange = z.discriminatedUnion('action', [
  z.strictObject({
    ...base,
    action: z.literal('saveOffer'),
    offerId: z.uuid().nullable(),
    rules: writableOffer,
  }),
  z.strictObject({ ...base, action: z.literal('salesMode'), mode: salesMode }),
  z.strictObject({
    ...base,
    action: z.literal('savePrices'),
    rows: z
      .array(
        z.strictObject({
          packageId: z.uuid().nullable(),
          prices: salesPackage.shape.prices,
          details: salesPackage
            .omit({ prices: true })
            .partial({ image: true })
            .optional(),
        }),
      )
      .min(1)
      .max(500),
  }),
  z.strictObject({
    ...base,
    action: z.literal('deleteCurrency'),
    code: z.string().regex(/^[A-Z]{3}$/),
  }),
  z.strictObject({
    ...base,
    action: z.literal('saveCurrencies'),
    currencies: salesCurrencies,
  }),
  z.strictObject({
    ...base,
    action: z.literal('savePackage'),
    packageId: z.uuid().nullable(),
    position: z.int().nonnegative(),
    item: salesPackage,
  }),
  z.strictObject({
    ...base,
    id: uuid,
    action: z.literal('archive'),
    keepBooks: z.boolean(),
  }),
  z.strictObject({
    ...base,
    id: uuid,
    action: z.literal('purge'),
    keepBooks: z.boolean(),
    confirmation: z.literal('УДАЛИТЬ'),
  }),
  z.strictObject({
    ...base,
    id: uuid,
    action: z.literal('adjust'),
    delta: z
      .int()
      .min(-2147483647)
      .max(2147483647)
      .refine((n) => n !== 0),
  }),
  z.strictObject({
    ...base,
    id: uuid,
    action: z.enum([
      'block',
      'unblock',
      'restore',
      'revokeSessions',
      'promote',
      'demote',
      'grantReveal',
      'grantAi',
      'revokeAi',
      'grantSales',
      'revokeSales',
      'revokeReveal',
      'allow',
      'deny',
      'withdraw',
    ]),
  }),
  z.strictObject({
    ...base,
    action: z.literal('configure'),
    settings: settingsSchema,
  }),
  z.strictObject({
    ...base,
    action: z.literal('draft'),
    operation,
    template: templateSchema,
  }),
  z.strictObject({
    ...base,
    action: z.enum(['publish', 'rollback']),
    operation,
    source: z.int().min(1).max(2147483647),
  }),
  z.strictObject({
    ...base,
    action: z.literal('preview'),
    operation,
    source: z.int().min(1).max(2147483647),
    model: identifier,
    task: text.min(1),
    context: text,
  }),
]);
export type ConsoleChange = z.infer<typeof consoleChange>;
export const consoleReceipt = z.strictObject({
  skippedModels: z.int().positive().max(10000).optional(),
  issue: z.string().optional(),
  requestKey: uuid,
  preview: z.string().optional(),
});
const row = z.strictObject({
  model: z.string().nullish(),
  provider: z.string().nullish(),
  source: z.string().optional(),
  aiModel: uuid.nullish(),
  promptVersion: z.string().nullish(),
  input: z.int().nullish(),
  output: z.int().nullish(),
  chapterNumber: z.int().nullish(),
  charge: z.string().nullish(),
  linked: uuid.nullish(),
  sent: z.string().nullish(),
  received: z.string().nullish(),
  ended: z.string().nullish(),
  cost: z.string().nullish(),
  ceiling: z.string().nullish(),
  currency: z.string().nullish(),
  event: eventType.optional(),
  id: uuid,
  createdAt: z.string(),
  status: z.string().optional(),
  kind: z.string().optional(),
  accountId: uuid.nullish(),
  bookId: uuid.nullish(),
  operationId: uuid.nullish(),
  targetId: uuid.optional(),
  title: z.string().nullish(),
  classification: z.string().nullish(),
  chapters: z.int().optional(),
  revision: z.int().optional(),
  admin: z.boolean().optional(),
  owner: z.boolean().optional(),
  blockedAt: z.string().nullish(),
  deletedAt: z.string().nullish(),
  bookCount: z.int().optional(),
  lastLogin: z.string().nullable().optional(),
  generationCount: z.int().optional(),
  canReveal: z.boolean().optional(),
  aiTester: z.boolean().optional(),
  salesTester: z.boolean().optional(),
  paidPrivacy: z.boolean().optional(),
  manualPrivacy: z.boolean().optional(),
  audience: aiAudience.optional(),
  accountTarget: z.boolean().optional(),
  publicBooks: z.int().optional(),
  hiddenBooks: z.int().optional(),
  available: z.int().optional(),
  reserved: z.int().optional(),
  privacy: z.boolean().optional(),
  expiresAt: z.string().optional(),
  seconds: z.number().nullish(),
  late: z.boolean().optional(),
  error: z.string().nullish(),
  reason: z.string().nullish(),
  difference: z.string().nullish(),
});
export type ConsoleRow = z.infer<typeof row>;
const metrics = z.strictObject({
  users: z.int(),
  books: z.int(),
  chapters: z.int(),
  generations: z.int(),
  failed: z.int(),
});
const resultSchema = z.strictObject({
  sales: salesSettings.optional(),
  catalog: salesCatalog.optional(),
  orders: z
    .array(
      supportOrder.extend({
        test: z.boolean(),
        packageId: uuid,
        offers: z.array(
          z.strictObject({
            id: uuid,
            title: z.string(),
            code: z.string().nullable(),
          }),
        ),
        credit: z
          .strictObject({
            id: uuid,
            createdAt: z.iso.datetime(),
            availableDelta: z.int(),
          })
          .nullable(),
      }),
    )
    .optional(),
  revenue: z
    .strictObject({
      from: z.iso.date(),
      until: z.iso.date(),
      totals: z.array(
        z.strictObject({
          test: z.boolean(),
          currency: z.string(),
          precision: z.int(),
          amount: z.string().regex(/^\d+$/),
          orders: z.int(),
          chapters: z.int(),
          bonus: z.int(),
          newBuyers: z.int(),
          returning: z.int(),
          day: z.iso.date().nullable(),
          packageId: uuid.nullable(),
          title: z.string().nullable(),
        }),
      ),
      offers: z.array(
        z.strictObject({
          id: uuid,
          title: z.string(),
          code: z.string().nullable(),
          uses: z.int(),
          test: z.boolean().nullable(),
          currency: z.string().nullable(),
          precision: z.int().nullable(),
          amount: z.string().regex(/^\d+$/),
          free: z.int(),
        }),
      ),
    })
    .optional(),
  summary: z
    .array(
      z.strictObject({
        currency: z.string().nullish(),
        spent: z.string().nullish(),
        total: z.int(),
        success: z.int(),
        errors: z.int(),
      }),
    )
    .optional(),
  settingsSnapshot: z
    .strictObject({
      scenario,
      config: configuration,
      prompt: prompt.optional(),
      revision: z.int().optional(),
      memoryId: uuid.nullish(),
      contextSize: z.int().nullish(),
      single: z.string(),
      monthly: z.string(),
      input: z.string().nullable(),
      output: z.string().nullable(),
      totals: z.array(
        z.strictObject({ currency: z.string(), amount: z.string() }),
      ),
      related: z.array(
        z.strictObject({
          id: uuid,
          input: z.string().nullable(),
          output: z.string().nullable(),
          currency: z.string(),
          actual: z.string().nullable(),
          ceiling: z.string(),
          status: z.string(),
        }),
      ),
    })
    .optional(),
  studio: studioState.optional(),
  aiWarnings: z.array(z.string()).optional(),
  recommendations: z.array(notice).optional(),
  aiStatus: z.array(z.string()).optional(),
  recentActivity: z.array(row).max(3).optional(),
  worker: z
    .strictObject({
      last: z.string().nullable(),
      state: z.enum(['online', 'stale', 'disabled', 'unknown']),
      ai: z.enum(['ready', 'partial', 'error']).optional(),
      warning: z.boolean(),
    })
    .optional(),
  monitor: z
    .strictObject({
      recent: z.strictObject({ total: z.int(), failed: z.int() }),
      causes: z.array(
        z.strictObject({ reason: failureReason, count: z.int().positive() }),
      ),
      failures: z
        .array(
          z.strictObject({
            id: uuid,
            completedAt: z.iso.datetime(),
            kind: operation,
            reason: failureReason,
          }),
        )
        .max(5),
      p95: z.number().nullable(),
      previous: z.strictObject({
        total: z.int(),
        failed: z.int(),
        seconds: z.number(),
        p95: z.number().nullable(),
      }),
      dbMs: z.number(),
      queue: z.boolean(),
      queued: z.int(),
      running: z.int(),
      expired: z.int(),
      late: z.int(),
      buckets: z
        .array(
          z.strictObject({
            start: z.string(),
            end: z.string(),
            total: z.int(),
            failed: z.int(),
            seconds: z.number(),
            minutes: z.int(),
          }),
        )
        .max(30),
    })
    .optional(),
  actor: uuid,
  actorOwner: z.boolean().optional(),
  actorCanReveal: z.boolean().optional(),
  people: z.record(uuid, person).optional(),
  pending: z.int(),
  environment: z.enum(['local', 'stage']),
  version: z.string(),
  rows: z.array(row),
  more: z.boolean(),
  subject: row.optional(),
  selected: row.optional(),
  overview: z
    .strictObject({
      from: z.iso.date(),
      until: z.iso.date(),
      previous: metrics,
      current: metrics,
      days: z.array(metrics.extend({ date: z.iso.date() })),
      late: z.int(),
      recent: z.strictObject({
        users: z.array(row),
        books: z.array(row),
        generations: z.array(row),
      }),
    })
    .optional(),
  ai: z
    .strictObject({
      revision: z.int(),
      settings: settingsSchema,
      active: z.int().optional(),
      versions: z.array(
        z.strictObject({
          revision: z.int(),
          createdAt: z.string(),
          template: templateSchema.optional(),
          source: z.int().optional(),
          settings: settingsSchema.optional(),
        }),
      ),
    })
    .optional(),
});
export const consoleResult = resultSchema.refine(
  (result) =>
    (!result.revenue || result.actorOwner) &&
    Object.values(result.people ?? {}).every(
      (p) =>
        (!p.email || (result.actorOwner && p.mask)) &&
        (p.status !== 'purged' || !p.mask),
    ),
);
export type ConsoleResult = z.infer<typeof consoleResult>;
