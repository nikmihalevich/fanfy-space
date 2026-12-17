import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { emptyCreationInput } from '@fanfy/api-contracts/authoring';
import {
  createDatabase,
  readLocalConfiguration,
} from '@fanfy/backend/infrastructure';
import {
  dictionaryName,
  populateDictionary,
} from '../../dist/dictionary/populate.js';
import { transferStories } from '../../dist/dictionary/transfer.js';

const { databaseUrl } = readLocalConfiguration();
if (
  process.env.FNF_SERVER_QA !== '1' ||
  new URL(databaseUrl).pathname !== '/fanfy_next_qa'
)
  throw new Error('Требуется одноразовая QA PostgreSQL.');
const db = createDatabase(databaseUrl);
after(() => db.$disconnect());

async function legacyStory(fandom, tags, published = true) {
  const input = {
    ...emptyCreationInput('ru'),
    title: 'Архив',
    world: 'Замысел',
    fandom,
    tags,
    publish: published,
  };
  return db.$transaction(async (tx) => {
    const { id: accountId } = await tx.account.create({
      data: { canCreatePrivateStories: true },
    });
    const { id: operationId } = await tx.generationOperation.create({
      data: {
        accountId,
        requestKey: randomUUID(),
        draftId: randomUUID(),
        draftRevision: 1,
        input,
        status: 'succeeded',
        completedAt: new Date(),
      },
    });
    return tx.story.create({
      data: {
        accountId,
        operationId,
        input,
        published,
        chapters: {
          create: { number: 1, text: `Первая глава ${randomUUID()}` },
        },
      },
    });
  });
}

const snapshot = () =>
  db.story.findMany({
    orderBy: { id: 'asc' },
    include: { operation: true, chapters: { orderBy: { number: 'asc' } } },
  });
const apply = () => db.$transaction((tx) => transferStories(tx, 'apply'));
const entry = (kind, slug) =>
  db.dictionaryEntry.findUniqueOrThrow({
    where: { kind_slug: { kind, slug } },
  });

test('перенос старых книг: отчёт, приватность, откат, одновременный запуск и дозагрузка', async (t) => {
  const known = await legacyStory(' ГП ', [
    'Time Travel',
    'Путешествия во времени',
    'Иная метка',
  ]);
  const first = await legacyStory('Лунный архив', [
    '  ИНАЯ  метка ',
    'Иная метка',
  ]);
  await legacyStory('лунный  АРХИВ', []);
  await legacyStory('Лунный-архив', []);
  const hidden = await legacyStory(
    'Секретная вселенная',
    ['Секретная метка', 'Viajes en el tiempo'],
    false,
  );
  const ambiguous = await legacyStory('Остров', []);
  await legacyStory('', []);
  const before = await snapshot();
  assert.deepEqual(await db.$transaction(populateDictionary), {
    entries: 200,
    names: 816,
  });
  const potter = await entry('fandom', 'harry-potter');
  const other = await entry('fandom', 'hobbit');
  const time = await entry('tag', 'time-travel');
  await db.dictionaryName.createMany({
    data: [potter, other].map(({ id }) =>
      dictionaryName(id, 'fandom', 'Остров', 'alias'),
    ),
  });
  await db.dictionaryName.deleteMany({
    where: { entryId: other.id, locale: 'ru' },
  });
  assert.deepEqual(await db.$transaction(populateDictionary), {
    entries: 0,
    names: 0,
  });
  assert.equal(
    await db.dictionaryName.count({
      where: { entryId: other.id, locale: 'ru' },
    }),
    0,
  );

  const report = await db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      return transferStories(tx, 'report');
    },
    { isolationLevel: 'RepeatableRead' },
  );
  t.diagnostic(JSON.stringify(report));
  assert.deepEqual(report, {
    stories: 7,
    fandom: { matched: 1, unknown: 4, ambiguous: 1, empty: 1 },
    tag: { matched: 3, unknown: 4, ambiguous: 0, empty: 0 },
    privateUnknown: 2,
    newFandoms: 2,
    newProposals: 1,
  });
  assert.equal(await db.storyClassification.count(), 0);
  await assert.rejects(
    db.$transaction(async (tx) => {
      assert.deepEqual(await transferStories(tx, 'apply'), report);
      throw new Error('Откат QA');
    }),
    /Откат QA/,
  );
  assert.equal(await db.storyClassification.count(), 0);
  assert.equal(await db.dictionaryEntry.count(), 200);
  assert.equal(await db.tagProposal.count(), 0);
  assert.equal(await db.languageCount.count(), 0);
  assert.deepEqual(await snapshot(), before);

  const runs = await Promise.all([apply(), apply()]);
  assert.deepEqual(runs.map((run) => run.stories).sort(), [0, 7]);
  assert.deepEqual(await snapshot(), before);
  assert.equal(await db.dictionaryEntry.count(), 202);
  assert.equal(
    await db.dictionaryName.count({
      where: { text: { startsWith: 'Секретная' } },
    }),
    0,
  );
  assert.equal(
    await db.storyEntry.count({ where: { storyId: ambiguous.id } }),
    0,
  );
  assert.deepEqual(
    await db.storyEntry.findMany({ where: { storyId: hidden.id } }),
    [{ storyId: hidden.id, entryId: time.id, kind: 'tag' }],
  );
  assert.equal(await db.storyEntry.count({ where: { storyId: known.id } }), 2);
  assert.equal((await entry('tag', 'time-travel')).publicCount, 1);
  assert.equal((await entry('fandom', 'лунный-архив')).publicCount, 2);
  assert.equal((await entry('fandom', 'лунный-архив-2')).publicCount, 1);
  assert.equal(
    (await db.languageCount.findUniqueOrThrow({ where: { language: 'ru' } }))
      .publicCount,
    6,
  );
  const proposals = await db.tagProposal.findMany({
    include: { stories: true },
  });
  assert.equal(proposals.length, 1);
  assert.equal(proposals[0].exactKey, 'иная метка');
  assert.equal(proposals[0].status, 'pending');
  assert.deepEqual(
    proposals[0].stories.map((row) => row.storyId).sort(),
    [first.id, known.id].sort(),
  );

  await db.storyProposal.deleteMany({ where: { storyId: first.id } });
  await legacyStory('Лунный архив', ['Иная метка']);
  assert.equal((await apply()).stories, 1);
  assert.equal((await apply()).stories, 0);
  assert.equal(
    await db.storyProposal.count({ where: { storyId: first.id } }),
    0,
  );
  assert.equal(await db.storyProposal.count(), 2);
  assert.equal((await entry('fandom', 'лунный-архив')).publicCount, 3);
  await assert.rejects(
    db.storyEntry.create({
      data: { storyId: known.id, kind: 'fandom', entryId: other.id },
    }),
  );
  await assert.rejects(
    db.storyEntry.create({
      data: { storyId: known.id, kind: 'tag', entryId: other.id },
    }),
  );
  await assert.rejects(
    db.dictionaryEntry.update({
      where: { id: time.id },
      data: { slug: 'changed' },
    }),
  );
  await assert.rejects(
    db.dictionaryEntry.update({
      where: { id: time.id },
      data: { publicCount: -1 },
    }),
  );
});
