import { ConflictException } from '@nestjs/common';
import type { ConsoleChange } from '@fanfy/api-contracts/admin';
import { lock as lockAi } from '../ai/calls.js';
import type { Account, Prisma } from '../generated/prisma/client.js';

type Tx = Prisma.TransactionClient;

// Под той же блокировкой, что и модерация, пересчитываем только затронутые
// метки и языки. Приватные книги и снятые модератором не восстанавливаем.
async function visibility(tx: Tx, id: string, restore: boolean) {
  await tx.$executeRaw`
    WITH changed AS (
      UPDATE "Story" SET published=${restore}, "hiddenByDeletion"=${!restore},revision=revision+1
      WHERE "accountId"=${id}::uuid AND "withdrawnAt" IS NULL
        AND (CASE WHEN ${restore} THEN "hiddenByDeletion" ELSE published END)
      RETURNING id,input->>'language' AS language
    ), visible AS (
      SELECT * FROM changed s WHERE EXISTS (SELECT FROM "Chapter" WHERE "storyId"=s.id AND number=1)
    ), entries AS (
      UPDATE "DictionaryEntry" d SET "publicCount"="publicCount"+delta
      FROM (SELECT e."entryId",count(*)::int * ${restore ? 1 : -1} AS delta
        FROM visible v JOIN "StoryEntry" e ON e."storyId"=v.id GROUP BY 1) changes
      WHERE d.id=changes."entryId"
    )
    INSERT INTO "LanguageCount" (language,"publicCount")
    SELECT language,count(*)::int FROM visible GROUP BY language
    ON CONFLICT (language) DO UPDATE SET "publicCount"="LanguageCount"."publicCount"+excluded."publicCount"*${restore ? 1 : -1}`;
}

export async function restoreAccount(tx: Tx, user: Account) {
  if (!user.deletedAt) throw new ConflictException();
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(3102,1)`;
  await visibility(tx, user.id, true);
  await tx.account.update({
    where: { id: user.id },
    data: { deletedAt: null, blockedAt: user.priorBlock, priorBlock: null },
  });
  return user.priorBlock ? 'Удалён → заблокирован' : 'Удалён → активен';
}

async function eraseContent(tx: Tx, id: string, keepBooks: boolean) {
  const where = { accountId: id };
  await tx.creationDraft.deleteMany({ where });
  await tx.aiConsent.deleteMany({ where });
  await tx.continuationDraft.deleteMany({ where });
  await tx.rewriteDraft.deleteMany({ where });
  await tx.chapterCandidate.deleteMany({ where });
  await tx.generationOperation.updateMany({
    where,
    data: {
      redacted: true,
      input: {},
      targetStoryId: null,
      resultChapterId: null,
    },
  });
  if (keepBooks) {
    // Сохраняем текущую видимость, в том числе после обратимого удаления.
    await tx.$executeRaw`UPDATE "Story" SET "hiddenByDeletion"=false,
      input=jsonb_build_object('title',input->'title','language',input->'language','fandom',input->'fandom','tags',input->'tags')
      WHERE "accountId"=${id}::uuid`;
    return;
  }
  const links = { classification: { story: where } };
  await tx.tagSave.deleteMany({ where: links });
  await tx.storyEntry.deleteMany({ where: links });
  await tx.storyProposal.deleteMany({ where: links });
  await tx.storyClassification.deleteMany({ where: { story: where } });
  await tx.chapter.deleteMany({ where: { story: where } });
  await tx.story.deleteMany({ where });
}

export async function removeAccount(
  tx: Tx,
  user: Account,
  c: Extract<ConsoleChange, { keepBooks: boolean }>,
) {
  const purge = c.action === 'purge';
  if (user.reservedChapters || (!purge && user.deletedAt))
    throw new ConflictException();
  const { id } = user;
  const where = { accountId: id };
  // Как при сохранении первой главы: сначала AI, затем словарь.
  await lockAi(tx);
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(3102,1)`;
  const now = new Date();
  await tx.account.update({
    where: { id },
    data: {
      deletedAt: user.deletedAt ?? now,
      blockedAt: user.blockedAt ?? now,
      priorBlock: purge ? null : user.blockedAt,
      ...(purge
        ? {
            purgedAt: now,
            availableChapters: 0,
            canCreatePrivateStories: false,
          }
        : {}),
    },
  });
  await tx.devLoginTicket.deleteMany({ where });
  await tx.$executeRaw`UPDATE "AiCall" SET status='cancelled',ended=now(),error='Книга недоступна.' WHERE status='queued' AND "storyId" IN (SELECT id FROM "Story" WHERE "accountId"=${id}::uuid)`;
  if (purge)
    await tx.aiMemory.deleteMany({ where: { chapter: { story: where } } });
  if (!c.keepBooks) await visibility(tx, id, false);
  if (!purge)
    return c.keepBooks
      ? 'Удалён · видимость сохранена'
      : 'Удалён · книги скрыты';
  if (user.availableChapters)
    await tx.chapterLedger.create({
      data: {
        accountId: id,
        kind: 'adjust',
        availableDelta: -user.availableChapters,
        reservedDelta: 0,
        grantKey: `admin:${c.requestKey}`,
      },
    });
  await tx.session.deleteMany({ where });
  await tx.authIdentity.deleteMany({ where });
  await tx.devLoginIdentity.deleteMany({ where });
  await tx.accountAccess.deleteMany({ where });
  await eraseContent(tx, id, c.keepBooks);
  return `Удалён навсегда · книги ${c.keepBooks ? 'сохранены' : 'удалены'} · ${user.availableChapters} → 0`;
}
