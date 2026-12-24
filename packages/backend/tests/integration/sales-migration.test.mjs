import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Client } from 'pg';
import { readLocalConfiguration } from '@fanfy/backend/infrastructure';

test('миграция продаж сохраняет баланс, приватность, роли и группу ИИ', async () => {
  const { databaseUrl } = readLocalConfiguration();
  assert.equal(process.env.FNF_SERVER_QA, '1');
  assert.equal(new URL(databaseUrl).pathname, '/fanfy_next_qa');
  const sql = await readFile(
    new URL(
      '../../prisma/migrations/202612240001_sales_access/migration.sql',
      import.meta.url,
    ),
    'utf8',
  );
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query('CREATE SCHEMA qa_sales_upgrade');
    await client.query('SET search_path TO qa_sales_upgrade');
    await client.query(`
      CREATE TABLE "Account" (LIKE public."Account" INCLUDING ALL);
      CREATE TABLE "AccountAccess" (LIKE public."AccountAccess" INCLUDING ALL);
      ALTER TABLE "AccountAccess" DROP COLUMN "salesTester";
    `);
    const id = randomUUID();
    await client.query(
      'INSERT INTO "Account" (id,"availableChapters","reservedChapters","canCreatePrivateStories") VALUES ($1,7,1,true)',
      [id],
    );
    await client.query(
      `INSERT INTO "AccountAccess" ("accountId",role,"aiTester") VALUES ($1,'admin',true)`,
      [id],
    );
    const snapshot = async () =>
      (
        await client.query(
          `SELECT a.*, x.role, x."aiTester" FROM "Account" a JOIN "AccountAccess" x ON x."accountId"=a.id`,
        )
      ).rows;
    const before = await snapshot();
    assert.equal(before.length, 1);
    await client.query(sql);
    assert.deepEqual(await snapshot(), before);
    const { rows } = await client.query(
      `SELECT mode, revision, "salesTester" FROM "SalesSettings", "AccountAccess"`,
    );
    assert.deepEqual(rows, [{ mode: 'off', revision: 1, salesTester: false }]);
    const legacy = randomUUID();
    await client.query(
      `INSERT INTO "SalesOrder"(id,"accountId","requestKey","packageId",chapters,currency,"precision",price)
      VALUES ($1,$2,gen_random_uuid(),gen_random_uuid(),10,'USD',2,500)`,
      [legacy, id],
    );
    const order = async () =>
      (await client.query('SELECT * FROM "SalesOrder" WHERE id=$1', [legacy]))
        .rows;
    const original = await order();
    await client.query(
      await readFile(
        new URL(
          '../../prisma/migrations/202612240002_sales_catalog/migration.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    );
    await client.query(
      await readFile(
        new URL(
          '../../prisma/migrations/202612240003_sales_offers/migration.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    );
    assert.deepEqual(await order(), original);
    await client.query(
      await readFile(
        new URL(
          '../../prisma/migrations/202612240004_sales_checkout/migration.sql',
          import.meta.url,
        ),
        'utf8',
      ),
    );
    assert.deepEqual(await order(), [{ ...original[0], testRequest: null }]);
    assert.deepEqual(await snapshot(), before);
    assert.equal(
      (await client.query(`SELECT FROM "SalesPackage" WHERE status='hidden'`))
        .rowCount,
      4,
    );
    assert.equal((await client.query('SELECT FROM "SalesPrice"')).rowCount, 0);
    await assert.rejects(
      client.query(
        `INSERT INTO "SalesOrder"(id,"accountId","requestKey","packageId",chapters,currency,"precision",price)
      VALUES (gen_random_uuid(),$1,gen_random_uuid(),gen_random_uuid(),10,'USD',2,500)`,
        [id],
      ),
      { code: '23503' },
    );
  } finally {
    await client.end();
  }
});
