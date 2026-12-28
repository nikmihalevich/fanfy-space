import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import {
  createDatabase,
  InfrastructureService,
  readLocalConfiguration,
} from '@fanfy/backend/infrastructure';
import { randomUUID } from 'node:crypto';
import { issueDevLogin, exchangeDevLogin } from '@fanfy/backend/dev-login';
import { SessionService } from '@fanfy/backend/accounts';
import { SalesService } from '@fanfy/backend/sales';
import { salesOffer } from '@fanfy/api-contracts/admin';
import { createApi } from '../apps/api/dist/bootstrap.js';
import { backend, catalogQa, connectQa } from './lib/catalog-qa.mjs';

const consoleReview = ['console', 'console-login'].includes(process.argv[2]);
const state = consoleReview
  ? '.runtime/sales-review-3121'
  : '.runtime/sales-review-3119';
const preview =
  process.argv[2] === 'preview' || process.argv[2] === 'preview-login';
const origin = consoleReview
  ? 'http://127.0.0.1:3121'
  : preview
    ? 'http://127.0.0.1:3120'
    : 'http://127.0.0.1:3119';
const profiles = ['buyer', 'repeat', 'pending', 'check'];
const translations = ([ru, en, es, pt]) => ({ ru, en, es, pt });

async function prepareOrder(app, profile, chapters, unit = 'RUB') {
  const db = app.get(InfrastructureService).database;
  const link = await issueDevLogin(db, origin, profile);
  const { secret } = await exchangeDevLogin(
    db,
    app.get(SessionService),
    link.split('#')[1],
  );
  const sales = app.get(SalesService);
  const { revision, currency, precision, packages } = await sales.quote(
    secret,
    { currency: unit },
  );
  const pack = packages.find((p) => p.chapters === chapters);
  const { order } = await sales.payment(secret, {
    action: 'create',
    requestKey: randomUUID(),
    language: 'ru',
    revision,
    currency,
    precision,
    packageId: pack.id,
    chapters,
    bonus: pack.bonus,
    price: pack.price,
    discount: pack.discount,
    offers: pack.offers.map((o) => o.id),
  });
  if (profile === 'repeat')
    await sales.payment(secret, {
      action: 'settle',
      id: order.id,
      status: 'paid',
    });
  const { accountId } = await db.devLoginIdentity.findUniqueOrThrow({
    where: { id: profile },
  });
  await db.session.updateMany({
    where: { accountId },
    data: { revokedAt: new Date() },
  });
}

async function seed(db) {
  for (const id of profiles)
    await db.devLoginIdentity.create({ data: { id, account: { create: {} } } });
  const packs = [
    [
      'prologue',
      ['Пролог', 'Prologue', 'Prólogo', 'Prólogo'],
      [9900, 149, 129],
    ],
    ['story', ['Рассказ', 'Short story', 'Cuento', 'Conto'], [34900, 499, 449]],
    ['novel', ['Роман', 'Novel', 'Novela', 'Romance'], [59900, 799, 749]],
    ['saga', ['Сага', 'Saga', 'Saga', 'Saga'], [99900, 1299, 1199]],
  ];
  for (const { id, position } of await db.salesPackage.findMany()) {
    const [file, titles, prices] = packs[position];
    await db.salesPackage.update({
      where: { id },
      data: {
        status: 'visible',
        recommended: file === 'novel',
        titles: translations(titles),
        image: readFileSync(
          new URL(`./fixtures/sales/${file}.webp`, import.meta.url),
        ),
        prices: {
          create: ['RUB', 'USD', 'EUR'].map((currency, i) => ({
            currency,
            amount: prices[i],
          })),
        },
      },
    });
  }
  for (const [kind, code, value, names] of [
    [
      'discount',
      null,
      15,
      [
        'Скидка 15% на первую покупку',
        '15% off your first purchase',
        '15 % de descuento en tu primera compra',
        '15% de desconto na primeira compra',
      ],
    ],
    [
      'discount',
      'FAN25',
      25,
      ['Скидка 25%', '25% off', '25 % de descuento', '25% de desconto'],
    ],
    [
      'bonus',
      'MORE',
      5,
      [
        'Ещё 5 глав',
        '5 extra chapters',
        '5 capítulos extra',
        '5 capítulos extras',
      ],
    ],
    [
      'free',
      'GIFT',
      3,
      [
        'Три главы в подарок',
        '3 free chapters',
        '3 capítulos gratis',
        '3 capítulos grátis',
      ],
    ],
  ]) {
    const titles = translations(names);
    const rules = salesOffer.parse({
      state: 'live',
      code,
      kind,
      value,
      titles,
      banner: code ? {} : titles,
      tone: 'accent',
      countdown: !code,
      starts: null,
      ends: code ? null : new Date(Date.now() + 7 * 86400000).toISOString(),
      packages: [],
      currencies: [],
      combine: true,
      days: 90,
      audience: code ? 'all' : 'first',
      maximum: null,
      perAccount: 1,
    });
    await db.salesOffer.create({ data: { code, rules, revision: 1 } });
  }
  await db.salesSettings.updateMany({ data: { mode: 'all' } });
}

Object.assign(process.env, {
  FNF_AUTH_WEB_ORIGIN: origin,
  FNF_DEV_FIRST_CHAPTER: '1',
});
if (['login', 'preview-login', 'console-login'].includes(process.argv[2])) {
  const profile = process.argv[3] ?? (consoleReview ? 'local' : 'buyer');
  if (!profiles.includes(profile) && !(consoleReview && profile === 'local'))
    throw new Error('Неизвестный профиль');
  connectQa(readFileSync(state, 'utf8'));
  const db = createDatabase(readLocalConfiguration().databaseUrl);
  try {
    console.log(await issueDevLogin(db, origin, profile));
  } finally {
    await db.$disconnect();
  }
} else if (!process.argv[2] || preview || consoleReview) {
  mkdirSync('.runtime', { recursive: true });
  async function serve(project) {
    process.env.FNF_DEV_LOGIN = '1';
    const app = await createApi();
    const children = [];
    const stop = Promise.withResolvers();
    process.once('SIGINT', stop.resolve);
    process.once('SIGTERM', stop.resolve);
    let ownsState = false;
    try {
      await app.listen(0, '127.0.0.1');
      if (!preview) {
        await seed(app.get(InfrastructureService).database);
        await prepareOrder(app, 'repeat', 5);
        await prepareOrder(app, 'pending', 40);
        if (consoleReview) {
          const db = app.get(InfrastructureService).database;
          await issueDevLogin(db, origin);
          const { accountId } = await db.devLoginIdentity.findUniqueOrThrow({
            where: { id: 'local' },
          });
          backend('admin/role-command', 'grant', accountId);
          backend('admin/role-command', 'owner', accountId);
          await prepareOrder(app, 'repeat', 20, 'EUR');
          await prepareOrder(app, 'repeat', 40, 'USD');
        }
        writeFileSync(state, project, { flag: 'wx' });
        ownsState = true;
        children.push(
          spawn(process.execPath, ['apps/worker/dist/main.js'], {
            stdio: 'inherit',
          }),
        );
      }
      const api = await app.getUrl();
      children.push(
        spawn(
          process.execPath,
          [
            createRequire(import.meta.url).resolve('next/dist/bin/next'),
            'dev',
            '--hostname',
            '127.0.0.1',
            '--port',
            new URL(origin).port,
          ],
          {
            cwd: 'apps/web',
            stdio: 'inherit',
            env: {
              ...process.env,
              NODE_ENV: 'development',
              FNF_SALES_REVIEW: consoleReview
                ? 'console'
                : preview
                  ? 'preview'
                  : '1',
              FNF_DEV_API_ORIGIN: api,
              FNF_AUTHORING_API_ORIGIN: api,
              FNF_PUBLIC_API_ORIGIN: api,
              NEXT_TELEMETRY_DISABLED: '1',
            },
          },
        ),
      );
      await Promise.race([
        stop.promise,
        ...children.map(async (child) => {
          await once(child, 'exit');
          throw new Error('Процесс стенда остановлен');
        }),
      ]);
    } finally {
      if (ownsState) rmSync(state, { force: true });
      for (const child of children) child.kill();
      await app.close();
    }
  }
  if (preview) {
    // Основной стенд владеет одноразовой базой и worker до своей остановки.
    const project = readFileSync(state, 'utf8');
    connectQa(project);
    await serve(project);
  } else await catalogQa(serve);
} else throw new Error('Неизвестная команда');
