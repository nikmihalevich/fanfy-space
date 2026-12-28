import { z } from 'zod';

export const salesMode = z.enum(['off', 'testing', 'all']);
export const salesSettings = z.strictObject({
  mode: salesMode,
  revision: z.int().positive(),
});
export const salesAccess = z.strictObject({
  visible: z.boolean(),
  canOrder: z.boolean(),
});
export const orderId = z.uuid().toLowerCase();
const money = z.string().regex(/^(0|[1-9]\d*)$/);
export const salesOrder = z.strictObject({
  id: orderId,
  createdAt: z.iso.datetime(),
  status: z.enum(['pending', 'paid', 'cancelled', 'declined']),
  settledAt: z.iso.datetime().nullable(),
  title: z.string().nullable(),
  chapters: z.int().positive(),
  bonus: z.int().nonnegative(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  precision: z.int().min(0).max(4),
  price: money,
  discount: money,
  total: money,
});
export const supportOrder = salesOrder.extend({ accountId: z.uuid() });

const code = z.string().regex(/^[A-Z]{3}$/);
const currency = z.strictObject({
  code,
  precision: z.int().min(0).max(4),
  enabled: z.boolean(),
  preferred: z.boolean(),
  regions: z.array(z.string().regex(/^[A-Z]{2}$/)).max(250),
});
export const salesCurrencies = z
  .array(currency)
  .min(1)
  .max(200)
  .refine((rows) => {
    const regions = rows.flatMap((row) => row.regions);
    return (
      rows.filter((row) => row.preferred).length === 1 &&
      rows.every((row) => !row.preferred || row.enabled) &&
      new Set(rows.map((row) => row.code)).size === rows.length &&
      regions.length <= 676 &&
      new Set(regions).size === regions.length
    );
  });
const title = z
  .string()
  .trim()
  .max(80)
  .regex(/^[^\u0000]*$/u)
  .optional();
export const salesPackage = z.strictObject({
  chapters: z.int().min(1).max(1000000),
  titles: z.strictObject({ ru: title, en: title, es: title, pt: title }),
  status: z.enum(['hidden', 'visible', 'special', 'archived']),
  recommended: z.boolean(),
  prices: z.record(code, z.string().regex(/^[1-9]\d{0,17}$/)),
  image: z.string().max(204800).base64().nullable(),
});
const promoCode = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{3,40}$/)
  .toUpperCase();
const limit = z.int().min(1).max(1000000);
const offerFields = z.strictObject({
  code: promoCode.nullable(),
  kind: z.enum(['discount', 'bonus', 'percent', 'special', 'free']),
  value: limit,
  state: z.enum(['draft', 'live', 'paused', 'ended']),
  audience: z.enum(['all', 'first', 'repeat', 'inactive']),
  days: z.int().min(1).max(3650),
  starts: z.iso.datetime().nullable(),
  ends: z.iso.datetime().nullable(),
  packages: z.array(orderId).max(500),
  currencies: z.array(code).max(200),
  perAccount: limit.nullable(),
  maximum: limit.nullable(),
  combine: z.boolean(),
  titles: salesPackage.shape.titles,
  banner: salesPackage.shape.titles,
  tone: z.enum(['neutral', 'accent']),
  countdown: z.boolean(),
});
export const salesOffer = offerFields.refine(
  (o) =>
    !!o.titles.ru &&
    (!o.starts || !o.ends || Date.parse(o.starts) < Date.parse(o.ends)) &&
    (!o.countdown || !!o.ends) &&
    (o.kind !== 'discount' || o.value < 100) &&
    (o.kind !== 'percent' || o.value <= 100) &&
    (o.kind !== 'special' ||
      (!o.code && o.packages.length > 0 && o.value === 1)) &&
    (o.kind !== 'free' ||
      (o.code !== null && !o.packages.length && !o.currencies.length)) &&
    (!o.code || o.kind !== 'percent') &&
    (o.combine || (o.code !== null && o.kind === 'bonus')),
);
export type SalesOffer = z.infer<typeof salesOffer>;

export function conflictsWithPercent(
  offer: Pick<SalesOffer, 'kind' | 'value'>,
  text = '',
) {
  if (offer.kind !== 'discount' && offer.kind !== 'percent') return false;
  const amounts = text
    .normalize('NFKC')
    .matchAll(
      /(\d+(?:[.,]\d+)?)\s*(?:%|процент[а-я]*|percent\b|por ciento\b|por cento\b)/giu,
    );
  return Array.from(amounts).some(
    ([, amount]) => Number(amount?.replace(',', '.')) !== offer.value,
  );
}

// Старые записи остаются доступны для исправления и остановки.
export const writableOffer = salesOffer.refine(
  (o) =>
    o.state === 'paused' ||
    o.state === 'ended' ||
    ![...Object.values(o.titles), ...Object.values(o.banner)].some((text) =>
      conflictsWithPercent(o, text),
    ),
);
export const purchaseHistory = z.strictObject({
  accountId: orderId,
  balance: z.int().nonnegative(),
  privateStories: z.boolean(),
  items: z.array(
    salesOrder.extend({
      status: z.literal('paid'),
      test: z.boolean().optional(),
      offers: z
        .array(offerFields.pick({ kind: true, titles: true, code: true }))
        .optional(),
    }),
  ),
  nextCursor: orderId.nullable(),
});
export const quoteRequest = z.strictObject({
  currency: code,
  code: promoCode.optional(),
});
export const redeemRequest = z.strictObject({
  code: promoCode,
  revision: z.int().positive(),
  requestKey: orderId,
});
export const redeemResult = z.strictObject({
  chapters: limit,
  activationId: orderId,
});
export const quoteResult = z.strictObject({
  revision: z.int().positive(),
  currency: code,
  precision: currency.shape.precision,
  free: limit.nullable(),
  packages: z.array(
    z.strictObject({
      id: orderId,
      price: money,
      chapters: limit,
      bonus: z.int().nonnegative(),
      discount: money,
      total: money,
      codeStatus: z.enum([
        'applied',
        'unavailable',
        'incompatible',
        'betterDiscount',
        'betterBonus',
        'rounded',
      ]),
      offers: z.array(
        offerFields
          .pick({
            titles: true,
            banner: true,
            tone: true,
            countdown: true,
            ends: true,
            kind: true,
            value: true,
          })
          .extend({
            id: orderId,
            viaCode: z.literal(true).optional(),
            audience: offerFields.shape.audience.optional(),
            days: offerFields.shape.days.optional(),
          }),
      ),
    }),
  ),
});
export const salesCatalog = z.strictObject({
  orderCurrencies: z.array(code).optional(),
  simulation: z.boolean().optional(),
  offers: z.array(
    z.strictObject({
      id: orderId,
      rules: salesOffer,
      used: z.int(),
      reserved: z.int(),
    }),
  ),
  currencies: salesCurrencies,
  packages: z.array(salesPackage.extend({ id: z.uuid() })),
});
export type SalesCatalog = z.infer<typeof salesCatalog>;
export const storeResult = quoteResult.extend({
  simulation: z.boolean().optional(),
  currencies: z.array(code),
  account: z
    .strictObject({
      id: orderId,
      balance: z.int().nonnegative(),
      privateStories: z.boolean(),
    })
    .nullable(),
  packages: z.array(
    quoteResult.shape.packages.element.extend(
      salesPackage.pick({ titles: true, image: true, recommended: true }).shape,
    ),
  ),
});
export type StoreResult = z.infer<typeof storeResult>;
export const checkoutRequest = z.strictObject({
  action: z.literal('create'),
  requestKey: orderId,
  packageId: orderId,
  revision: z.int().positive(),
  currency: code,
  precision: currency.shape.precision,
  price: money.max(18),
  discount: money.max(18),
  chapters: limit,
  bonus: z.int().min(0).max(1000000),
  offers: z.array(orderId).max(3),
  code: promoCode.optional(),
  language: z.enum(['ru', 'en', 'es', 'pt']),
});
export const testPayment = z.discriminatedUnion('action', [
  checkoutRequest.extend({
    outcome: z.enum(['paid', 'cancelled', 'declined']).optional(),
  }),
  z.strictObject({
    action: z.literal('status'),
    requestKey: orderId.optional(),
    id: orderId.optional(),
  }),
  z.strictObject({
    action: z.literal('settle'),
    id: orderId,
    status: z.enum(['paid', 'cancelled', 'declined']),
  }),
]);
export const paymentResult = z.strictObject({ order: salesOrder.nullable() });
export type TestPayment = z.infer<typeof testPayment>;
export type OrderReceipt = z.infer<typeof salesOrder>;
