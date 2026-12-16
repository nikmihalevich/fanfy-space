import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, watch, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { emptyCreationInput } from '@fanfy/api-contracts/authoring';
import { InfrastructureService } from '@fanfy/backend/infrastructure';
import { issueDevLogin, exchangeDevLogin } from '@fanfy/backend/dev-login';
import { SessionService } from '@fanfy/backend/accounts';
import { AdminService } from '@fanfy/backend/admin';
import {
  AuthoringService,
  FirstChapterProcessor,
  grantChapters,
} from '@fanfy/backend/authoring';
import { createApi } from '../apps/api/dist/bootstrap.js';
import { catalogQa, connectQa, backend } from './lib/catalog-qa.mjs';

const state = '.runtime/catalog-review-project';
const webOrigin = 'http://127.0.0.1:3107';
const books = [
  'Письма с маяка',
  'A City in My Pocket',
  'Tres días hasta el invierno',
  'O mapa das estradas perdidas',
  'Вторая луна',
  'Ключ от башни',
  'Портрет незнакомки',
  'Поезд в полночь',
  'Сад на крыше',
  'Хранитель снов',
  'Серебряная нить',
  'Двенадцатая пристань',
  'Библиотека приливов',
  'Тайна пустой комнаты',
  'Остров без имени',
  'Личный дневник',
];
async function seed(app) {
  const infra = app.get(InfrastructureService);
  const db = infra.database;
  const link = await issueDevLogin(db, webOrigin);
  const { accountId } = await db.devLoginIdentity.findUniqueOrThrow({
    where: { id: 'local' },
  });
  backend('admin/role-command', 'grant', accountId);
  await db.account.update({
    where: { id: accountId },
    data: { canCreatePrivateStories: true },
  });
  await db.$transaction((tx) =>
    grantChapters(tx, accountId, 'review', books.length + 100),
  );
  const { secret } = await exchangeDevLogin(
    db,
    app.get(SessionService),
    link.split('#')[1],
  );
  const author = app.get(AuthoringService);
  let draft;
  for (const [i, title] of books.entries()) {
    const language = ['ru', 'en', 'es', 'pt-BR'][i] ?? 'ru';
    const text =
      {
        en: 'The city fitted in my pocket until the morning its bells began to ring. By noon I could hear the voices of the people in the square.',
        es: 'Faltaban tres días para el invierno cuando la nieve empezó a caer dentro de la biblioteca. Solo un libro seguía abierto.',
        'pt-BR':
          'Naquela manhã apareceu uma estrada nova no mapa. Ela começava na porta de casa e terminava no meio do oceano.',
      }[language] ??
      `На обороте карты проступили слова: «${title}». Вчера их там точно не было.\n\nЗа окном уже светало. До отплытия оставался час, и теперь нужно было решить, кому доверить находку.`;
    if (draft)
      draft = await author.newDraft(secret, {
        expectedRevision: draft.revision,
        saveKey: randomUUID(),
        language,
      });
    const tags = [
      i % 2 ? 'Романтика' : 'Детектив',
      i % 3 ? 'Драма' : 'Приключения',
      [
        'Магия приливов',
        'Письма из будущего',
        'Забытые города',
        'Морские легенды',
        'Тайная карта',
      ][i % 5],
    ];
    draft = await author.saveDraft(secret, {
      expectedRevision: draft?.revision ?? 0,
      saveKey: randomUUID(),
      input: {
        ...emptyCreationInput(language),
        title,
        world: `Старинная карта ведёт к месту «${title}».`,
        fandom: ['Гарри Поттер', 'Ведьмак', 'Город туманов', 'Город в тумане'][
          i % 4
        ],
        tags,
        classification: {
          fandom: null,
          tags: tags.map(() => ({ propose: true })),
        },
        publish: i !== 15,
      },
    });
    const { operation } = await author.start(secret, randomUUID(), {
      kind: 'first_chapter',
      draftId: draft.id,
      expectedRevision: draft.revision,
    });
    await new FirstChapterProcessor(infra, async () => text).process(
      operation.id,
    );
  }
  await author.newDraft(secret, {
    expectedRevision: draft.revision,
    saveKey: randomUUID(),
    language: 'ru',
  });
  const { id, revision } = await db.tagProposal.findFirstOrThrow({
    where: { text: 'Тайная карта' },
  });
  await app.get(AdminService).change(secret, {
    action: 'reject',
    id,
    revision,
    requestKey: randomUUID(),
  });
  await db.session.updateMany({
    where: { accountId },
    data: { revokedAt: new Date() },
  });
}

async function review() {
  Object.assign(process.env, {
    FNF_DEV_LOGIN: '1',
    FNF_DEV_FIRST_CHAPTER: '1',
    FNF_AUTH_WEB_ORIGIN: webOrigin,
  });
  const app = await createApi();
  const children = [];
  let watcher;
  const stop = Promise.withResolvers();
  process.once('SIGINT', stop.resolve);
  process.once('SIGTERM', stop.resolve);
  try {
    await app.listen(0, '127.0.0.1');
    await seed(app);
    const api = await app.getUrl();
    children.push(
      spawn(process.execPath, ['apps/worker/dist/main.js'], {
        stdio: 'inherit',
      }),
    );
    children.push(
      spawn(
        process.execPath,
        [
          createRequire(import.meta.url).resolve('next/dist/bin/next'),
          'dev',
          '--hostname',
          '127.0.0.1',
          '--port',
          new URL(webOrigin).port,
        ],
        {
          cwd: 'apps/web',
          stdio: 'inherit',
          env: {
            ...process.env,
            NODE_ENV: 'development',
            FNF_CATALOG_REVIEW: '1',
            FNF_DEV_API_ORIGIN: api,
            FNF_AUTHORING_API_ORIGIN: api,
            FNF_PUBLIC_API_ORIGIN: api,
            NEXT_TELEMETRY_DISABLED: '1',
          },
        },
      ),
    );
    watcher = watch('.runtime', (_, name) => {
      if (`.runtime/${name}` === state) stop.resolve();
    });
    console.log(webOrigin, 'Вход: npm run catalog:login');
    await Promise.race([
      stop.promise,
      ...children.map(async (child) => {
        await once(child, 'exit');
        throw new Error('Процесс стенда остановлен');
      }),
    ]);
  } finally {
    watcher?.close();
    for (const child of children) child.kill();
    await app.close();
  }
}

const action = process.argv[2];
if (action === 'login') {
  connectQa(readFileSync(state, 'utf8'));
  Object.assign(process.env, {
    FNF_DEV_LOGIN: '1',
    FNF_AUTH_WEB_ORIGIN: webOrigin,
  });
  backend('dev-login/issue-link');
} else if (action === 'stop') {
  rmSync(state);
} else if (!action) {
  mkdirSync('.runtime', { recursive: true });
  await catalogQa(async (project) => {
    writeFileSync(state, project, { flag: 'wx' });
    try {
      await review();
    } finally {
      rmSync(state, { force: true });
    }
  });
} else throw new Error('Неизвестная команда');
