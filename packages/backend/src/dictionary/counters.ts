import { Prisma } from '../generated/prisma/client.js';

type Transaction = Prisma.TransactionClient;
const actual = Prisma.sql`
  WITH books AS (
    SELECT s.id,s.input->>'language' AS language FROM "Story" s
    WHERE s.published AND EXISTS (SELECT FROM "Chapter" c WHERE c."storyId"=s.id AND c.number=1)
  ), entries AS (
    SELECT e."entryId",count(DISTINCT b.id)::int AS n
    FROM books b JOIN "StoryEntry" e ON e."storyId"=b.id GROUP BY 1
  ), languages AS (
    SELECT language,count(*)::int AS n FROM books GROUP BY 1
  )`;

export async function checkCounters(tx: Transaction) {
  const rows = await tx.$queryRaw<
    { kind: string; key: string; stored: number; expected: number }[]
  >(Prisma.sql`
    ${actual}
    SELECT d.kind::text AS kind,d.id::text AS key,d."publicCount" AS stored,coalesce(e.n,0) AS expected
    FROM "DictionaryEntry" d LEFT JOIN entries e ON d.id=e."entryId"
    WHERE d."publicCount"<>coalesce(e.n,0)
    UNION ALL
    SELECT 'language',language,coalesce(l."publicCount",0),coalesce(a.n,0)
    FROM "LanguageCount" l FULL JOIN languages a USING(language)
    WHERE coalesce(l."publicCount",0)<>coalesce(a.n,0)
    ORDER BY 1,2`);
  return rows;
}

export async function rebuildCounters(tx: Transaction) {
  // Только обслуживание: дождаться завершения записей до нового снимка ReadCommitted.
  await tx.$executeRaw`LOCK TABLE "Story","StoryEntry","DictionaryEntry","LanguageCount" IN SHARE ROW EXCLUSIVE MODE`;
  await tx.$executeRaw(Prisma.sql`
    ${actual}, updated AS (
      UPDATE "DictionaryEntry" d SET "publicCount"=coalesce(e.n,0)
      FROM "DictionaryEntry" source LEFT JOIN entries e ON source.id=e."entryId"
      WHERE d.id=source.id AND d."publicCount"<>coalesce(e.n,0)
    )
    INSERT INTO "LanguageCount" (language,"publicCount")
    SELECT language,coalesce(n,0) FROM languages FULL JOIN "LanguageCount" USING(language)
    ON CONFLICT (language) DO UPDATE SET "publicCount"=excluded."publicCount"`);
  if ((await checkCounters(tx)).length)
    throw new Error('Счётчики не совпали после восстановления');
}
