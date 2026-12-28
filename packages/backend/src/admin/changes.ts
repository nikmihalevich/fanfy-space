import {
  ConflictException,
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { ConsoleChange } from '@fanfy/api-contracts/admin';
import { hashSecret } from '../accounts/session-secrets.js';
import type { Prisma } from '../generated/prisma/client.js';
import { changeAi } from './settings.js';
import { changeCatalog } from '../sales/catalog.js';
import { setAccess } from './change-role.js';
import { removeAccount, restoreAccount } from './account-removal.js';

type Tx = Prisma.TransactionClient;
type Actor = { id: string; owner: boolean };
async function withdraw(tx: Tx, id: string, revision: number, actor: Actor) {
  // Общий порядок с авторским сохранением: владелец, классификация, книга.
  await tx.$queryRaw`SELECT a.id FROM "Account" a JOIN "Story" s ON a.id=s."accountId" WHERE s.id=${id}::uuid FOR SHARE OF a`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(3102,1)`;
  const [story] = await tx.$queryRaw<{ language: string; accountId: string }[]>`
 SELECT input->>'language' language,"accountId" FROM "Story" WHERE id=${id}::uuid AND revision=${revision} AND published
 AND EXISTS(SELECT FROM "Chapter" WHERE "storyId"=${id}::uuid AND number=1) FOR UPDATE`;
  if (!story) throw new ConflictException();
  if (
    actor.id !== story.accountId &&
    (await roleOf(tx, story.accountId)) === 'owner'
  )
    throw new ForbiddenException();
  await tx.story.update({
    where: { id },
    data: {
      withdrawnAt: new Date(),
      published: false,
      revision: { increment: 1 },
    },
  });
  await tx.$executeRaw`UPDATE "DictionaryEntry" SET "publicCount"="publicCount"-1 WHERE id IN (SELECT "entryId" FROM "StoryEntry" WHERE "storyId"=${id}::uuid)`;
  await tx.languageCount.update({
    where: { language: story.language },
    data: { publicCount: { decrement: 1 } },
  });
  return 'public → withdrawn';
}
async function roleOf(tx: Tx, accountId: string) {
  return (
    (await tx.accountAccess.findUnique({ where: { accountId } }))?.role ??
    'user'
  );
}
async function accountChange(
  tx: Tx,
  actor: Actor,
  c: Extract<ConsoleChange, { id: string }>,
) {
  const { id, action } = c;
  await tx.$queryRaw`SELECT id FROM "Account" WHERE id=${id}::uuid FOR UPDATE`;
  const role = await roleOf(tx, id);
  const self = actor.id === id;
  const roleChange = action === 'promote' || action === 'demote';
  const removal =
    action === 'archive' || action === 'purge' || action === 'restore';
  if (
    (self && !['adjust', 'allow', 'deny', 'revokeSessions'].includes(action)) ||
    (role === 'owner' && !self) ||
    (role === 'admin' &&
      !actor.owner &&
      ['block', 'unblock'].includes(action)) ||
    (role !== 'user' && removal) ||
    (roleChange && !actor.owner)
  )
    throw new ForbiddenException();
  const user = await tx.account.findUnique({ where: { id } });
  if (!user || user.adminRevision !== c.revision) throw new ConflictException();
  if (user.purgedAt) throw new ConflictException();
  if (c.action === 'restore') return restoreAccount(tx, user);
  if (c.action === 'purge' || c.action === 'archive')
    return removeAccount(tx, user, c);
  if (user.deletedAt) throw new ConflictException();
  if (
    action === 'grantAi' ||
    action === 'revokeAi' ||
    action === 'grantSales' ||
    action === 'revokeSales'
  ) {
    if (!actor.owner) throw new ForbiddenException();
    const field =
      action === 'grantAi' || action === 'revokeAi'
        ? 'aiTester'
        : 'salesTester';
    const enabled = action === 'grantAi' || action === 'grantSales';
    const where = { accountId: id };
    const current = await tx.accountAccess.findUnique({ where });
    if ((enabled && user.blockedAt) || !!current?.[field] === enabled)
      throw new ConflictException();
    await tx.accountAccess.upsert({
      where,
      create: { ...where, [field]: enabled },
      update: { [field]: enabled },
    });
    await tx.account.update({
      where: { id },
      data: { adminRevision: { increment: 1 } },
    });
    return `${!enabled} → ${enabled}`;
  }
  if (action === 'grantReveal' || action === 'revokeReveal') {
    if (!actor.owner || role !== 'admin') throw new ForbiddenException();
    const canReveal = action === 'grantReveal';
    if (canReveal && user.blockedAt) throw new ConflictException();
    const { count } = await tx.accountAccess.updateMany({
      where: { accountId: id, role: 'admin', canReveal: !canReveal },
      data: { canReveal },
    });
    if (!count) throw new ConflictException();
    await tx.account.update({
      where: { id },
      data: { adminRevision: { increment: 1 } },
    });
    return `${!canReveal} → ${canReveal}`;
  }
  if (roleChange) {
    if (
      action === 'promote'
        ? role !== 'user' || user.blockedAt
        : role !== 'admin'
    )
      throw new ConflictException();
    const next = action === 'promote' ? 'admin' : 'user';
    await setAccess(tx, id, next);
    return action === 'promote'
      ? 'Пользователь → Администратор'
      : 'Администратор → Пользователь';
  }
  const where = { id };
  if (c.action === 'adjust') {
    const before = user.availableChapters,
      after = before + c.delta;
    if (after < 0 || after + user.reservedChapters > 2147483647)
      throw new UnprocessableEntityException();
    await tx.account.update({ where, data: { availableChapters: after } });
    await tx.chapterLedger.create({
      data: {
        accountId: id,
        kind: 'adjust',
        availableDelta: c.delta,
        reservedDelta: 0,
        grantKey: `admin:${c.requestKey}`,
      },
    });
    return `${before} → ${after}`;
  }
  if (action === 'revokeSessions') {
    const { count } = await tx.session.updateMany({
      where: { accountId: id, revokedAt: null, expiresAt: { gt: new Date() } },
      data: { revokedAt: new Date() },
    });
    await tx.account.update({
      where,
      data: { adminRevision: { increment: 1 } },
    });
    return `${count} → 0`;
  }
  const access = action === 'allow' || action === 'deny';
  const before = access ? user.canCreatePrivateStories : !!user.blockedAt;
  const after = action === 'allow' || action === 'block';
  if (before === after) throw new ConflictException();
  await tx.account.update({
    where,
    data: access
      ? { canCreatePrivateStories: after }
      : { blockedAt: after ? new Date() : null },
  });
  return `${before} → ${after}`;
}

export async function applyChange(tx: Tx, actor: Actor, c: ConsoleChange) {
  const actorId = actor.id;
  const { action, requestKey, revision } = c;
  const fingerprint = hashSecret(JSON.stringify(c));
  const previous = await tx.adminAction.findUnique({ where: { requestKey } });
  if (previous) {
    if (previous.actorId !== actorId || previous.fingerprint !== fingerprint)
      throw new ConflictException();
    return {
      requestKey,
      preview:
        c.action === 'preview'
          ? await changeAi(tx, actorId, c, true)
          : undefined,
    };
  }
  let difference: string, preview: string | undefined;
  let targetId: string;
  if ('id' in c) {
    targetId = c.id;
    difference =
      c.action === 'withdraw'
        ? await withdraw(tx, c.id, revision, actor)
        : await accountChange(tx, actor, c);
  } else if (
    c.action === 'savePackage' ||
    c.action === 'savePrices' ||
    c.action === 'deleteCurrency' ||
    c.action === 'saveCurrencies' ||
    c.action === 'saveOffer'
  ) {
    if (!actor.owner) throw new ForbiddenException();
    ({ targetId, difference } = await changeCatalog(tx, c));
  } else if (c.action === 'salesMode') {
    if (!actor.owner) throw new ForbiddenException();
    const current = await tx.salesSettings.findFirstOrThrow();
    if (current.revision !== revision || current.mode === c.mode)
      throw new ConflictException();
    targetId = current.id;
    await tx.salesSettings.update({
      where: { id: targetId, revision },
      data: { mode: c.mode, revision: { increment: 1 } },
    });
    difference = `${current.mode} → ${c.mode}`;
  } else {
    preview = await changeAi(tx, actorId, c);
    const scope = 'operation' in c ? c.operation : 'models';
    const number = c.action === 'preview' ? c.source : revision + 1;
    const target = await tx.aiRevision.findUniqueOrThrow({
      where: { scope_revision: { scope, revision: number } },
      select: { id: true },
    });
    targetId = target.id;
    difference = `${'operation' in c ? c.operation : 'models'}: ${revision} → ${action === 'preview' ? revision : revision + 1}${'source' in c ? ` (#${c.source})` : ''}`;
  }
  await tx.adminAction.create({
    data: {
      action,
      actorId,
      requestKey,
      fingerprint,
      targetId,
      revision: action === 'preview' ? revision : revision + 1,
      reason: c.reason ?? null,
      difference,
    },
  });
  return { requestKey, preview };
}
