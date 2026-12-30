import { createHash } from 'node:crypto';
import {
  currentTagsSchema,
  suggestionsSchema,
  type SaveTags,
} from '@fanfy/api-contracts/authoring';
import type { Prisma } from '../generated/prisma/client.js';
import { AuthoringError } from '../authoring/authoring-error.js';
import { linkTags, resolveTags } from './classify.js';
import { searchKey, type DictionaryKind } from './matching.js';

type Tx = Prisma.TransactionClient;

export async function suggestions(
  tx: Tx,
  { kind, q, locale }: { kind: DictionaryKind; q: string; locale: string },
) {
  const key = searchKey(q);
  if (!key) return [];
  return suggestionsSchema.parse(
    await tx.$queryRaw`
    SELECT d.id, m.text AS name, coalesce(t.text,m.text) AS label
    FROM "DictionaryEntry" d
    JOIN "DictionaryName" m ON m."entryId"=d.id AND m.role='main'
    LEFT JOIN "DictionaryName" t ON t."entryId"=d.id AND t.locale=${locale}
    JOIN (
      SELECT "entryId", min(CASE WHEN "searchKey"=${key} THEN 0
        WHEN starts_with("searchKey",${key}) THEN 1 ELSE 2 END) AS rank
      FROM "DictionaryName" WHERE kind=${kind}::"DictionaryKind" AND strpos("searchKey",${key})>0
      GROUP BY "entryId"
    ) hits ON hits."entryId"=d.id
    WHERE d."mergedIntoId" IS NULL ORDER BY hits.rank,label,d.id LIMIT 20`,
  );
}

export async function currentTags(tx: Tx, storyIds: string[]) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(3102,1)`;
  const rows = await tx.storyClassification.findMany({
    where: { storyId: { in: storyIds } },
    include: {
      entries: {
        where: { kind: 'tag' },
        orderBy: { entryId: 'asc' },
        include: {
          entry: {
            include: {
              names: { where: { role: { in: ['main', 'translation'] } } },
            },
          },
        },
      },
      proposals: {
        where: { proposal: { kind: 'tag', status: 'pending' } },
        orderBy: { proposalId: 'asc' },
        include: { proposal: true },
      },
    },
  });
  return new Map(
    rows.map((row) => [
      row.storyId,
      currentTagsSchema.parse({
        revision: row.tagRevision,
        tags: [
          ...row.entries.map(({ entryId, entry }) => ({
            entryId,
            name: entry.names.find((n) => n.role === 'main')?.text,
            translations: Object.fromEntries(
              entry.names
                .filter((n) => n.locale)
                .map((n) => [n.locale, n.text]),
            ),
          })),
          ...row.proposals.map(({ proposal }) => ({
            pending: true,
            name: proposal.text,
          })),
        ],
      }),
    ]),
  );
}

// Сессия и блокировка аккаунта уже проверены в AuthoringService.
export async function saveTags(
  tx: Tx,
  accountId: string,
  storyId: string,
  body: SaveTags,
) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(3102,1)`;
  const [story] = await tx.$queryRaw<{ published: boolean }[]>`
    SELECT published FROM "Story" WHERE id=${storyId}::uuid AND "accountId"=${accountId}::uuid FOR UPDATE`;
  if (!story) throw new AuthoringError('RESOURCE_NOT_FOUND', 404);
  const { requestKey, expectedRevision, tags } = body;
  const fingerprint = createHash('sha256')
    .update(JSON.stringify(body))
    .digest('hex');
  const previous = await tx.tagSave.findUnique({
    where: { storyId_requestKey: { storyId, requestKey } },
  });
  if (previous) {
    if (previous.fingerprint !== fingerprint)
      throw new AuthoringError('IDEMPOTENCY_KEY_CONFLICT', 409);
    return (await currentTags(tx, [storyId])).get(storyId)!;
  }
  const changed = await tx.storyClassification.updateMany({
    where: { storyId, tagRevision: expectedRevision },
    data: { tagRevision: { increment: 1 } },
  });
  if (!changed.count) throw new AuthoringError('STORY_CONFLICT', 409);
  const ids = tags.flatMap((t) =>
    'entryId' in t ? [t.entryId.toLowerCase()] : [],
  );
  if (
    (await tx.dictionaryEntry.count({
      where: { kind: 'tag', mergedIntoId: null, id: { in: ids } },
    })) !== new Set(ids).size
  )
    throw new AuthoringError('VALIDATION_FAILED', 422);
  const next = await resolveTags(
    tx,
    tags.map((t) => ('text' in t ? t.text : '')),
    tags,
  );
  const old = new Set(
    (await tx.storyEntry.findMany({ where: { storyId, kind: 'tag' } })).map(
      (e) => e.entryId,
    ),
  );
  await tx.storyEntry.deleteMany({ where: { storyId, kind: 'tag' } });
  await tx.storyProposal.deleteMany({
    where: { storyId, proposal: { kind: 'tag' } },
  });
  await linkTags(tx, storyId, next.tags, next.proposals);
  if (story.published) {
    for (const id of [...new Set([...old, ...next.tags])].sort()) {
      const increment = Number(next.tags.has(id)) - Number(old.has(id));
      if (increment)
        await tx.dictionaryEntry.update({
          where: { id },
          data: { publicCount: { increment } },
        });
    }
  }
  await tx.tagSave.create({ data: { storyId, requestKey, fingerprint } });
  return (await currentTags(tx, [storyId])).get(storyId)!;
}
