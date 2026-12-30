import {
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { AdminCommand, MergePreview } from '@fanfy/api-contracts/admin';
import type { Prisma } from '../generated/prisma/client.js';
import {
  exactKey,
  fandomSlug,
  type DictionaryKind,
} from '../dictionary/matching.js';
import { dictionaryName } from '../dictionary/populate.js';

type Tx = Prisma.TransactionClient;
const increment = { increment: 1 };

async function entry(
  tx: Tx,
  id: string,
  revision: number,
  kind?: DictionaryKind,
) {
  const row = await tx.dictionaryEntry.findFirst({
    where: { id, revision, kind, mergedIntoId: null },
    include: { names: true },
  });
  if (!row) throw new ConflictException();
  return row;
}

export async function inspectMerge(tx: Tx, pair: MergePreview) {
  if (pair.id === pair.targetId) throw new UnprocessableEntityException();
  const source = await entry(tx, pair.id, pair.revision);
  const target = await entry(
    tx,
    pair.targetId,
    pair.targetRevision,
    source.kind,
  );
  const [row] = await tx.$queryRaw<{ total: number }[]>`
    SELECT count(DISTINCT e."storyId")::int AS total FROM "StoryEntry" e
    JOIN "Story" s ON e."storyId"=s.id WHERE s.published
    AND e."entryId" IN (${source.id}::uuid,${target.id}::uuid)
    AND EXISTS (SELECT FROM "Chapter" c WHERE c."storyId"=s.id AND c.number=1)`;
  const impact = {
    sourceCount: source.publicCount,
    targetCount: target.publicCount,
    combinedCount: row!.total,
  };
  return { source, target, impact };
}

async function merge(tx: Tx, c: Extract<AdminCommand, { action: 'merge' }>) {
  const { source, target, impact } = await inspectMerge(tx, c);
  if (JSON.stringify(impact) !== JSON.stringify(c.impact))
    throw new ConflictException();
  // При совпадении локалей оставляем целевой перевод, остальные подписи доступны в поиске.
  const locales = new Set(target.names.map((n) => n.locale));
  const keys = new Set(target.names.map((n) => n.exactKey));
  for (const n of source.names) {
    if (n.locale && !locales.has(n.locale)) {
      await tx.dictionaryName.create({
        data: dictionaryName(
          target.id,
          target.kind,
          n.text,
          'translation',
          n.locale,
        ),
      });
    } else if (!keys.has(n.exactKey)) {
      await tx.dictionaryName.create({
        data: dictionaryName(target.id, target.kind, n.text, 'alias'),
      });
    }
    keys.add(n.exactKey);
  }
  if (source.kind === 'tag') {
    await tx.$executeRaw`UPDATE "StoryClassification" SET "tagRevision"="tagRevision"+1
      WHERE "storyId" IN (SELECT "storyId" FROM "StoryEntry" WHERE "entryId"=${source.id}::uuid)`;
  }
  await tx.tagProposal.updateMany({
    where: { entryId: source.id },
    data: { entryId: target.id, revision: increment },
  });
  await tx.$executeRaw`WITH moved AS (
    DELETE FROM "StoryEntry" WHERE "entryId"=${source.id}::uuid RETURNING "storyId",kind
  ) INSERT INTO "StoryEntry" ("storyId","entryId",kind)
    SELECT "storyId",${target.id}::uuid,kind FROM moved ON CONFLICT DO NOTHING`;
  await tx.dictionaryEntry.updateMany({
    where: { mergedIntoId: source.id },
    data: { mergedIntoId: target.id, revision: increment },
  });
  await tx.dictionaryEntry.update({
    where: { id: source.id },
    data: { mergedIntoId: target.id, revision: increment, publicCount: 0 },
  });
  await tx.dictionaryEntry.update({
    where: { id: target.id },
    data: { revision: increment, publicCount: impact.combinedCount },
  });
}

async function saveNames(
  tx: Tx,
  c: Extract<AdminCommand, { action: 'approve' | 'edit' }>,
  proposalKind?: DictionaryKind,
) {
  const existing =
    c.action === 'edit' ? await entry(tx, c.id, c.revision) : null;
  const kind = existing?.kind ?? proposalKind;
  if (!kind) throw new ConflictException();
  const key = exactKey(c.name);
  if (
    kind === 'fandom' &&
    existing &&
    !existing.names.some((n) => n.role === 'main' && n.text === c.name)
  )
    throw new UnprocessableEntityException();
  if (
    kind === 'tag' &&
    [c.name, ...Object.values(c.translations), ...c.aliases].some(
      (text) => text.length > 50,
    )
  )
    throw new UnprocessableEntityException();
  if (new Set(c.aliases.map(exactKey)).size !== c.aliases.length)
    throw new UnprocessableEntityException();
  if (
    !existing?.names.some((n) => n.role === 'main' && n.exactKey === key) &&
    (await tx.dictionaryName.findFirst({
      where: {
        kind,
        exactKey: key,
        entryId: { not: existing?.id },
        entry: { mergedIntoId: null },
      },
    }))
  )
    throw new ConflictException();
  let id = existing?.id;
  if (id) {
    await tx.dictionaryEntry.update({
      where: { id },
      data: { revision: increment },
    });
    await tx.dictionaryName.deleteMany({ where: { entryId: id } });
  } else {
    const base = fandomSlug(key);
    let slug = base;
    for (
      let i = 2;
      await tx.dictionaryEntry.findUnique({
        where: { kind_slug: { kind, slug } },
      });
      i++
    )
      slug = `${base}-${i}`;
    id = (await tx.dictionaryEntry.create({ data: { kind, slug } })).id;
  }
  const entryId = id;
  await tx.dictionaryName.createMany({
    data: [
      dictionaryName(entryId, kind, c.name, 'main'),
      ...Object.entries(c.translations).map(([locale, text]) =>
        dictionaryName(entryId, kind, text, 'translation', locale),
      ),
      ...c.aliases.map((text) => dictionaryName(entryId, kind, text, 'alias')),
    ],
  });
  return entryId;
}

export async function applyCommand(tx: Tx, c: AdminCommand) {
  if (c.action === 'merge') return merge(tx, c);
  if (c.action === 'edit') {
    await saveNames(tx, c);
    return;
  }
  const proposal = await tx.tagProposal.findUnique({
    where: { id: c.id, revision: c.revision },
  });
  if (
    !proposal ||
    proposal.status === 'approved' ||
    (proposal.status === 'rejected' && c.action === 'reject')
  )
    throw new ConflictException();
  const entryId =
    c.action === 'approve'
      ? await saveNames(tx, c, proposal.kind)
      : c.action === 'link'
        ? (await entry(tx, c.targetId, c.targetRevision, proposal.kind)).id
        : null;
  if (entryId && c.action === 'link' && c.addAlias) {
    if (proposal.kind !== 'fandom') throw new UnprocessableEntityException();
    const names = await tx.dictionaryName.findMany({
      where: {
        kind: 'fandom',
        exactKey: proposal.exactKey,
        entry: { mergedIntoId: null },
      },
    });
    if (names.some((n) => n.entryId !== entryId)) throw new ConflictException();
    if (!names.length) {
      await tx.dictionaryName.create({
        data: dictionaryName(entryId, 'fandom', proposal.text, 'alias'),
      });
      await tx.dictionaryEntry.update({
        where: { id: entryId },
        data: { revision: increment },
      });
    }
  }
  await tx.tagProposal.update({
    where: { id: c.id },
    data: {
      entryId,
      status: entryId ? 'approved' : 'rejected',
      revision: increment,
    },
  });
  if (proposal.kind === 'tag')
    await tx.$executeRaw`UPDATE "StoryClassification" SET "tagRevision"="tagRevision"+1
    WHERE "storyId" IN (SELECT "storyId" FROM "StoryProposal" WHERE "proposalId"=${c.id}::uuid)`;
  if (!entryId) return;
  // Учитываем только ещё существующие связи и только впервые добавленные книги.
  await tx.$executeRaw`WITH linked AS (
    INSERT INTO "StoryEntry" ("storyId","entryId",kind)
      SELECT "storyId",${entryId}::uuid,${proposal.kind}::"DictionaryKind" FROM "StoryProposal" WHERE "proposalId"=${c.id}::uuid
      ON CONFLICT DO NOTHING RETURNING "storyId"
  ) UPDATE "DictionaryEntry" SET "publicCount"="publicCount"+(
    SELECT count(*)::int FROM linked JOIN "Story" s ON s.id=linked."storyId"
    WHERE s.published AND EXISTS (SELECT FROM "Chapter" c WHERE c."storyId"=s.id AND c.number=1)
  ) WHERE id=${entryId}::uuid`;
  await tx.storyProposal.deleteMany({ where: { proposalId: c.id } });
}
