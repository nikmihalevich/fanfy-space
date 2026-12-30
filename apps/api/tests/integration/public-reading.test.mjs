import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { createApi } from '../../dist/bootstrap.js';
import {
  InfrastructureService,
  createQueue,
  infrastructureQueue,
  readLocalConfiguration,
} from '@fanfy/backend/infrastructure';
import {
  AuthoringService,
  FirstChapterProcessor,
  grantChapters,
  generationQueue,
} from '@fanfy/backend/authoring';
import { SessionService } from '@fanfy/backend/accounts';
import { emptyCreationInput } from '@fanfy/api-contracts/authoring';
import {
  publicCatalogSchema,
  publicStorySchema,
} from '@fanfy/api-contracts/reading';

if (
  process.env.FNF_SERVER_QA !== '1' ||
  new URL(readLocalConfiguration().databaseUrl).pathname !== '/fanfy_next_qa'
)
  throw new Error('Требуется одноразовая QA PostgreSQL.');
let app, db, authoring, infrastructure, origin, secret;
const books = [];
const unique = randomUUID();
before(async () => {
  const queue = createQueue(readLocalConfiguration().databaseUrl, {
    migrate: true,
  });
  try {
    await queue.start();
    await queue.createQueue(infrastructureQueue);
    await queue.createQueue(generationQueue, {
      retryLimit: 0,
      expireInSeconds: 60,
    });
  } finally {
    await queue.stop();
  }
  app = await createApi();
  await app.listen(0, '127.0.0.1');
  origin = await app.getUrl();
  infrastructure = app.get(InfrastructureService);
  db = infrastructure.database;
  authoring = app.get(AuthoringService);
  const account = await db.account.create({
    data: { canCreatePrivateStories: true },
  });
  ({ secret } = await db.$transaction((transaction) =>
    app.get(SessionService).issue(transaction, account.id),
  ));
  await db.$transaction((transaction) =>
    grantChapters(transaction, account.id, 'public-reading', 30),
  );
  await db.dictionaryEntry.create({
    data: {
      kind: 'fandom',
      slug: unique,
      names: {
        create: {
          role: 'main',
          text: `Публичный_${unique}`,
          exactKey: `публичный_${unique}`,
          searchKey: `публичный_${unique}`,
        },
      },
    },
  });
  let draft;
  for (let index = 0; index < 15; index++) {
    if (draft)
      draft = await authoring.newDraft(secret, {
        expectedRevision: draft.revision,
        saveKey: randomUUID(),
        language: 'ru',
      });
    const input = {
      ...emptyCreationInput('ru'),
      title: `Каталог ${unique} ${index}`,
      world: 'SECRET_WORLD_ONLY',
      characters: [
        { name: 'SECRET_PERSON', description: 'SECRET_DESCRIPTION' },
      ],
      fandom: index === 14 ? `PRIVATE_FANDOM_${unique}` : `Публичный_${unique}`,
      tags:
        index === 14
          ? [`PRIVATE_TAG_${unique}`]
          : index % 2
            ? ['Romance', 'Детектив']
            : ['Романтика'],
      publish: index !== 14,
    };
    draft = await authoring.saveDraft(secret, {
      expectedRevision: draft?.revision ?? 0,
      saveKey: randomUUID(),
      input,
    });
    const { operation } = await authoring.start(secret, randomUUID(), {
      kind: 'first_chapter',
      draftId: draft.id,
      expectedRevision: draft.revision,
    });
    await new FirstChapterProcessor(
      infrastructure,
      async () => `PUBLIC_TEXT_${index} <script>not executable</script>`,
    ).process(operation.id);
    const saved = await authoring.findOperation(secret, { id: operation.id });
    assert.equal(saved.status, 'succeeded');
    books.push(saved.result.storyId);
  }
  // Equal timestamps exercise the UUID tie-breaker, not incidental insertion order.
  await db.story.updateMany({
    where: { id: { in: books } },
    data: { createdAt: new Date('2026-12-01T00:00:00Z') },
  });
});
after(async () => {
  await app?.close();
});

async function catalog(params = '') {
  const response = await fetch(
    `${origin}/api/stories?search=${unique}${params}`,
  );
  assert.equal(response.status, 200);
  return publicCatalogSchema.parse(await response.json());
}
test('публичный каталог: анонимная пагинация, одинаковые даты, глобальные списки и отсутствие приватных полей', async () => {
  const first = await catalog();
  assert.equal(first.items.length, 12);
  assert.equal(first.total, 14);
  assert.ok(first.nextCursor);
  const last = await catalog(`&cursor=${encodeURIComponent(first.nextCursor)}`);
  assert.equal(last.items.length, 2);
  assert.equal(last.nextCursor, null);
  assert.match(first.facetsVersion, /^[a-f0-9]{64}$/);
  assert.equal(last.facetsVersion, first.facetsVersion);
  const compact = await (
    await fetch(
      `${origin}/api/stories?search=${unique}&cursor=${encodeURIComponent(first.nextCursor)}&facetsVersion=${first.facetsVersion}`,
    )
  ).json();
  assert.ok(!('facets' in compact));
  assert.deepEqual({ ...compact, facets: first.facets }, last);
  const translated = await catalog(
    `&locale=es&facetsVersion=${first.facetsVersion}`,
  );
  assert.notEqual(translated.facetsVersion, first.facetsVersion);
  const ids = [...first.items, ...last.items].map(({ id }) => id);
  assert.equal(new Set(ids).size, 14);
  assert.deepEqual(ids, books.slice(0, 14).sort().reverse());
  assert.equal(
    first.facets.fandoms.find(({ label }) => label === `Публичный_${unique}`)
      .count,
    14,
  );
  assert.ok(!JSON.stringify(first).includes('PRIVATE_'));
  assert.ok(!JSON.stringify(first).includes('SECRET_'));
  assert.deepEqual(
    Object.keys(first.items[0]).sort(),
    [
      'id',
      'title',
      'language',
      'fandom',
      'tags',
      'fandomSlug',
      'tagSlugs',
      'chapterCount',
      'excerpt',
    ].sort(),
  );
  const response = await fetch(`${origin}/api/stories?search=${unique}`, {
    headers: {
      cookie: `fnf_session=${secret}`,
      authorization: 'Bearer ignored',
    },
  });
  assert.deepEqual(await response.json(), first);
});
test('поиск только по публичным полям: регистр, пересечение тегов и буквальные спецсимволы', async () => {
  const both = await catalog('&tag=romance&tag=mystery&tag=mystery');
  assert.equal(both.total, 7);
  assert.equal((await catalog('&tag=Романтика')).total, 0);
  assert.equal(
    (await catalog(`&fandom=${both.items[0].fandomSlug}`)).total,
    14,
  );
  const localized = await catalog('&locale=es&language=ru&tag=mystery');
  assert.equal(localized.total, 7);
  assert.equal(
    localized.facets.tags.find((x) => x.value === 'mystery').label,
    'Misterio',
  );
  for (const item of localized.items) {
    assert.equal(item.tags[item.tagSlugs.indexOf('mystery')], 'Misterio');
    assert.equal(item.fandom, `Публичный_${unique}`);
  }
  for (const search of ['DETECTIVE   fiction', 'Mistério', 'Misterio']) {
    const data = await (
      await fetch(
        `${origin}/api/stories?fandom=${both.items[0].fandomSlug}&search=${encodeURIComponent(search)}`,
      )
    ).json();
    assert.equal(data.total, 7);
  }
  assert.equal((await catalog('&language=en')).total, 0);
  assert.equal((await catalog('&fandom=unknown')).total, 0);
  for (const search of [
    'SECRET_WORLD_ONLY',
    'SECRET_PERSON',
    'PUBLIC_TEXT_',
    '%',
  ]) {
    const response = await fetch(
      `${origin}/api/stories?search=${encodeURIComponent(search)}`,
    );
    const data = await response.json();
    assert.equal(data.total, 0);
  }
  const lower = await fetch(
    `${origin}/api/stories?search=${encodeURIComponent(`каталог ${unique}`)}`,
  );
  assert.equal((await lower.json()).total, 14);
  const underscore = await fetch(`${origin}/api/stories?search=_`);
  assert.ok(
    (await underscore.json()).items.every(
      (item) =>
        item.fandom.includes('_') ||
        item.title.includes('_') ||
        item.tags.some((tag) => tag.includes('_')),
    ),
  );
});
test('приватная и отсутствующая книга неразличимы, cookie владельца не меняет публичный ответ', async () => {
  for (const id of [books[14], randomUUID(), '1', 'invalid']) {
    for (const cookie of ['', `fnf_session=${secret}`]) {
      const response = await fetch(`${origin}/api/stories/${id}`, {
        headers: { cookie },
      });
      assert.equal(response.status, 404);
      assert.deepEqual(await response.json(), {
        error: { code: 'RESOURCE_NOT_FOUND' },
      });
    }
  }
  const response = await fetch(`${origin}/api/stories/${books[0]}`);
  assert.equal(response.status, 200);
  const body = publicStorySchema.parse(await response.json());
  assert.equal(
    body.chapters[0].text,
    'PUBLIC_TEXT_0 <script>not executable</script>',
  );
  assert.ok(!JSON.stringify(body).includes('SECRET_'));
  assert.equal(response.headers.get('cache-control'), 'no-store');
});
test('переписывание публичной главы: кандидат закрыт, отказ сохраняет текст, принятие меняет тот же публичный адрес', async () => {
  const id = books[0];
  const launch = async (text) => {
    const workspace = await authoring.continuation(secret, id);
    const draft = await authoring.saveContinuation(
      secret,
      id,
      {
        expectedRevision: workspace.rewrite?.draft?.revision ?? 0,
        saveKey: randomUUID(),
        input: { instructions: 'SECRET_REWRITE_WISHES' },
      },
      'rewrite',
    );
    const { operation } = await authoring.start(secret, randomUUID(), {
      kind: 'rewrite',
      storyId: id,
      expectedStoryRevision: workspace.storyRevision,
      baseChapterId: workspace.latestChapterId,
      draftId: draft.id,
      expectedRevision: draft.revision,
    });
    await new FirstChapterProcessor(infrastructure, async () => text).process(
      operation.id,
    );
    return (await authoring.continuation(secret, id)).rewrite.candidate;
  };
  const read = async () =>
    await (await fetch(`${origin}/api/stories/${id}`)).json();
  const original = await read();
  let candidate = await launch('SECRET_CANDIDATE_REJECTED');
  assert.deepEqual(await read(), {
    ...original,
    revision: original.revision + 1,
  });
  let workspace = await authoring.continuation(secret, id);
  await authoring.decideCandidate(secret, id, {
    candidateId: candidate.id,
    expectedStoryRevision: workspace.storyRevision,
    choice: 'keep_current',
  });
  assert.equal((await read()).chapters[0].text, original.chapters[0].text);
  candidate = await launch('PUBLIC_ACCEPTED_VARIANT');
  workspace = await authoring.continuation(secret, id);
  await authoring.decideCandidate(secret, id, {
    candidateId: candidate.id,
    expectedStoryRevision: workspace.storyRevision,
    choice: 'accept',
  });
  const accepted = await read();
  assert.equal(accepted.id, original.id);
  assert.equal(accepted.chapters.length, 1);
  assert.equal(accepted.chapters[0].id, original.chapters[0].id);
  assert.equal(accepted.chapters[0].text, 'PUBLIC_ACCEPTED_VARIANT');
  assert.equal(
    (await catalog()).items.find((item) => item.id === id)?.excerpt ??
      (
        await catalog(
          `&cursor=${encodeURIComponent((await catalog()).nextCursor)}`,
        )
      ).items.find((item) => item.id === id)?.excerpt,
    'PUBLIC_ACCEPTED_VARIANT',
  );
});
test('ошибочные параметры отклоняются, OpenAPI явно не требует сессии', async () => {
  for (const params of [
    'url=evil',
    'search=a&search=b',
    'cursor=bad',
    `search=${'x'.repeat(201)}`,
  ]) {
    const response = await fetch(`${origin}/api/stories?${params}`);
    assert.equal(response.status, 422);
  }
  const document = await (await fetch(`${origin}/openapi.json`)).json();
  assert.deepEqual(document.paths['/api/stories'].get.security, []);
  assert.deepEqual(document.paths['/api/stories/{storyId}'].get.security, []);
});
