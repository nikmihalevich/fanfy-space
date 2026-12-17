import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import {
  InfrastructureService,
  createDatabase,
} from '@fanfy/backend/infrastructure';
import { AdminService } from '@fanfy/backend/admin';
import { SessionService } from '@fanfy/backend/accounts';
import { createApi } from '../apps/api/dist/bootstrap.js';
import { transferStories } from '../packages/backend/dist/dictionary/transfer.js';
import { checkCounters } from '../packages/backend/dist/dictionary/counters.js';
import { saveTags } from '../packages/backend/dist/dictionary/author-tags.js';
import { classifyNewStory } from '../packages/backend/dist/dictionary/classify.js';
import { catalogQa, backend } from './lib/catalog-qa.mjs';

function stats(values) {
  const sorted = values.toSorted((a, b) => a - b);
  return [0.5, 0.95].map(
    (p) => +sorted[Math.ceil(p * sorted.length) - 1].toFixed(1),
  );
}

async function fixtures(c, from, to) {
  await c.query(`BEGIN;
  CREATE TEMP TABLE tmp ON COMMIT DROP AS SELECT i,gen_random_uuid() aid,gen_random_uuid() oid,gen_random_uuid() sid,
  jsonb_build_object('title',(case when i%101=0 then 'Север' else 'История' end)||' '||i,'language',(array['ru','en','es','de'])[1+i%4],
  'fandom','Мир '||(i%251),'tags',array[case when i%3=0 then 'море' else 'лес' end,case when i%7=0 then 'тайна' else 'путь' end,'метка '||(i%997),'тема '||(i%79)],'world',repeat('x',780),'characters','[]'::jsonb,'publish',i%10<>0) inp
  FROM generate_series(${from},${to}) i;
  INSERT INTO "Account"(id) SELECT aid FROM tmp;
  INSERT INTO "GenerationOperation"(id,"accountId","requestKey","draftId","draftRevision",input,status,"completedAt") SELECT oid,aid,gen_random_uuid(),gen_random_uuid(),1,inp,'succeeded',now() FROM tmp;
  INSERT INTO "Story"(id,"accountId","operationId",input,published,"createdAt") SELECT sid,aid,oid,inp,i%10<>0,'2026-01-01'::timestamptz+i*interval '1 second' FROM tmp ORDER BY i;
  INSERT INTO "Chapter"(id,"storyId",number,text) SELECT gen_random_uuid(),sid,j,repeat(md5(sid::text),180) FROM tmp CROSS JOIN LATERAL generate_series(1,1+i%5) j;
  CREATE TEMP TABLE labels ON COMMIT DROP AS
  SELECT sid,'fandom'::"DictionaryKind" kind,inp->>'fandom' label FROM tmp
  UNION ALL SELECT sid,'tag',jsonb_array_elements_text(inp->'tags') FROM tmp;
  INSERT INTO "DictionaryEntry"(id,kind,slug)
  SELECT gen_random_uuid(),kind,replace(lower(label),' ','-') FROM (SELECT DISTINCT kind,label FROM labels) x ON CONFLICT DO NOTHING;
  INSERT INTO "DictionaryName"(id,"entryId",kind,role,text,"exactKey","searchKey")
  SELECT gen_random_uuid(),d.id,d.kind,'main',label,lower(label),lower(label) FROM (SELECT DISTINCT kind,label FROM labels) x JOIN "DictionaryEntry" d ON d.kind=x.kind AND d.slug=replace(lower(label),' ','-') ON CONFLICT DO NOTHING;
  COMMIT;`);
}

async function measure(c, url, n) {
  async function request(q) {
    const t = performance.now(),
      res = await fetch(url + q),
      buf = await res.arrayBuffer(),
      ms = performance.now() - t;
    assert.equal(res.status, 200);
    return { ms, data: JSON.parse(Buffer.from(buf)), bytes: buf.byteLength };
  }
  const first = await request('');
  assert.equal(first.data.total, n * 0.9);
  const deep = (
    await c.query(
      `SELECT "createdAt",id FROM "Story" WHERE published ORDER BY "createdAt" DESC,id DESC OFFSET ${n * 0.8 - 1} LIMIT 1`,
    )
  ).rows[0];
  const more = 'cursor=' + first.data.nextCursor;
  const cases = {
    home: '',
    more,
    compact: more + '&facetsVersion=' + first.data.facetsVersion,
    deep: 'cursor=' + deep.createdAt.toISOString() + '_' + deep.id,
    filter: 'language=ru&tag=море&tag=тайна',
    fandom: 'fandom=мир-7',
    title: 'search=СЕВЕР',
    tag: 'search=тайна',
    world: 'search=мир%207',
    miss: 'search=нетсовпадений',
  };
  const samples = {},
    pages = {};
  for (const [k, q] of Object.entries(cases)) {
    samples[k] = [];
    pages[k] = await request(q);
    assert.equal(pages[k].data.total > 0, k !== 'miss');
  }
  assert.equal(pages.compact.data.facets, undefined);
  assert.deepEqual(
    { ...pages.compact.data, facets: first.data.facets },
    pages.more.data,
  );
  console.log(
    n,
    'bytes',
    first.bytes,
    Buffer.byteLength(JSON.stringify(first.data.facets)),
    pages.more.bytes,
    pages.compact.bytes,
    'tags',
    first.data.facets.tags.length,
  );
  for (let r = 0; r < 20; r++)
    for (const [k, q] of Object.entries(cases))
      samples[k].push((await request(q)).ms);
  console.log(
    'median,p95',
    JSON.stringify(
      Object.fromEntries(
        Object.entries(samples).map(([k, x]) => [k, stats(x)]),
      ),
    ),
  );
  const times = [];
  for (let i = 0; i < 10; i++)
    times.push(
      ...(
        await Promise.all(['', cases.title, more, cases.filter].map(request))
      ).map((x) => x.ms),
    );
  console.log('4 concurrent', stats(times));
  for (const k of ['home', 'miss', 'filter', 'deep']) {
    const sql = [];
    const orig = pg.Client.prototype.query;
    try {
      pg.Client.prototype.query = function (a, ...rest) {
        const text = a.text ?? a;
        if (
          typeof text === 'string' &&
          /FROM "(Story|DictionaryEntry|LanguageCount)"/.test(text)
        )
          sql.push([text, a.values ?? rest[0]]);
        return orig.call(this, a, ...rest);
      };
      await request(cases[k]);
    } finally {
      pg.Client.prototype.query = orig;
    }
    assert.ok(sql.length >= 3);
    for (const [text, values] of sql) {
      const costs = [];
      let plan;
      for (let i = 0; i < 3; i++) {
        const result = (
          await c.query(
            'EXPLAIN (ANALYZE,BUFFERS,TIMING OFF,FORMAT JSON) ' + text,
            values,
          )
        ).rows[0]['QUERY PLAN'][0];
        costs.push(result['Execution Time']);
        plan = result.Plan;
      }
      function walk(p) {
        return [
          p['Node Type'] +
            ':' +
            p['Actual Rows'] +
            'x' +
            p['Actual Loops'] +
            (p['Sort Method'] ?? ''),
          ...(p.Plans ?? []).flatMap(walk),
        ];
      }
      console.log(
        k,
        stats(costs)[0],
        walk(plan).join(' '),
        'temp',
        plan['Temp Written Blocks'],
      );
    }
  }
}

async function transfer(db, mode, rollback = false) {
  const t = performance.now();
  const report = await db.$transaction(
    async (tx) => {
      if (mode === 'report') await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const result = await transferStories(tx, mode);
      if (rollback) throw new Error('forced rollback');
      return result;
    },
    {
      isolationLevel: mode === 'report' ? 'RepeatableRead' : 'ReadCommitted',
      timeout: 120000,
    },
  );
  console.log(mode, Math.round(performance.now() - t), JSON.stringify(report));
  return report;
}

async function writes(db) {
  const rows = await db.story.findMany({
    where: { published: true, classification: null },
    orderBy: { createdAt: 'asc' },
  });
  const insert = [],
    edit = [];
  for (const { id, input, accountId } of rows) {
    const t = performance.now();
    await db.$transaction((tx) => classifyNewStory(tx, id, input));
    const mid = performance.now();
    await db.$transaction((tx) =>
      saveTags(tx, accountId, id, {
        requestKey: randomUUID(),
        expectedRevision: 1,
        tags: [{ propose: true, text: 'Переход' }],
      }),
    );
    insert.push(mid - t);
    edit.push(performance.now() - mid);
  }
  console.log('writes', rows.length, stats(insert), stats(edit));
  return rows[0];
}

await catalogQa(async () => {
  const c = new pg.Client({ connectionString: process.env.FNF_DATABASE_URL });
  await c.connect();
  let app = await createApi();
  try {
    await app.listen(0, '127.0.0.1');
    const db = app.get(InfrastructureService).database;
    const snapshot = () =>
      c.query(`SELECT (SELECT md5(string_agg(md5(s::text),'' ORDER BY id)) FROM "Story" s) books,
      (SELECT md5(string_agg(md5(c::text),'' ORDER BY id)) FROM "Chapter" c) chapters`);
    let prev = 0;
    for (const n of [1000, 10000, 30000]) {
      await fixtures(c, prev + 1, n);
      const original = (await snapshot()).rows;
      if (n === 30000) {
        // Только синтетическая QA: повторяем полный переход до любых авторских изменений.
        await c.query(
          'TRUNCATE "StoryEntry","StoryClassification","LanguageCount" CASCADE; UPDATE "DictionaryEntry" SET "publicCount"=0',
        );
        await assert.rejects(transfer(db, 'apply', true), /forced rollback/);
        assert.equal(await db.storyClassification.count(), 0);
        assert.equal(await db.storyEntry.count(), 0);
        assert.equal(
          await db.dictionaryEntry.count({ where: { publicCount: { gt: 0 } } }),
          0,
        );
      }
      const report = await transfer(db, 'report');
      assert.equal(report.stories, n === 30000 ? n : n - prev);
      assert.deepEqual(await transfer(db, 'apply'), report);
      assert.equal(await db.storyEntry.count(), n * 5);
      assert.deepEqual((await snapshot()).rows, original);
      assert.deepEqual(await db.$transaction(checkCounters), []);
      await c.query('ANALYZE');
      await measure(c, (await app.getUrl()) + '/api/stories?', n);
      prev = n;
    }
    await fixtures(c, 30001, 30023);
    const { id, accountId } = await writes(db);
    backend('admin/role-command', 'grant', accountId);
    const { secret } = await db.$transaction((tx) =>
      app.get(SessionService).issue(tx, accountId),
    );
    const proposal = await db.tagProposal.findFirstOrThrow({
      where: { text: 'Переход' },
    });
    const requestKey = randomUUID();
    await app.get(AdminService).change(secret, {
      action: 'approve',
      id: proposal.id,
      revision: proposal.revision,
      requestKey,
      name: proposal.text,
      aliases: [],
      translations: {},
    });
    const before = (await snapshot()).rows;
    const oldUrl = await app.getUrl();
    await app.close();
    await assert.rejects(fetch(oldUrl + '/api/stories'), /fetch failed/);
    const maintenance = createDatabase(process.env.FNF_DATABASE_URL);
    try {
      assert.equal((await transfer(maintenance, 'apply')).stories, 2);
      assert.deepEqual((await snapshot()).rows, before);
      await fixtures(c, 30024, 30024);
      const latest = (await snapshot()).rows;
      assert.equal((await transfer(maintenance, 'apply')).stories, 1);
      assert.equal((await transfer(maintenance, 'apply')).stories, 0);
      assert.deepEqual((await snapshot()).rows, latest);
      assert.deepEqual(await maintenance.$transaction(checkCounters), []);
      assert.equal(await maintenance.storyClassification.count(), 30024);
      assert.equal(await maintenance.tagSave.count(), 21);
      assert.equal(
        await maintenance.adminAction.count({ where: { requestKey } }),
        1,
      );
      assert.equal(
        await maintenance.storyEntry.count({
          where: { storyId: id, kind: 'tag' },
        }),
        1,
      );
    } finally {
      await maintenance.$disconnect();
    }
    app = await createApi();
    await app.listen(0, '127.0.0.1');
    const page = await (
      await fetch((await app.getUrl()) + '/api/stories?search=Переход')
    ).json();
    assert.equal(page.total, 21);
    console.log('rollback and catch-up OK');
  } finally {
    await c.end();
    await app.close();
  }
});
