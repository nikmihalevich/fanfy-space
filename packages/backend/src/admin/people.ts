import { randomUUID } from 'node:crypto';
import { ForbiddenException } from '@nestjs/common';
import {
  revealResult,
  type ConsoleResult,
  type ConsoleRow,
} from '@fanfy/api-contracts/admin';
import { Prisma } from '../generated/prisma/client.js';
import { hashSecret } from '../accounts/session-secrets.js';

type Tx = Prisma.TransactionClient;
type People = NonNullable<ConsoleResult['people']>;
type Entry = Omit<People[string], 'mask' | 'email'> & {
  id: string;
  email: string | null;
  revision: number;
};

// Список действий с целью-аккаунтом общий для журнала и активности.
export const accountActions = Prisma.join([
  'block',
  'unblock',
  'adjust',
  'promote',
  'demote',
  'archive',
  'purge',
  'restore',
  'revokeSessions',
  'allow',
  'deny',
  'grant',
  'revoke',
  'owner',
  'revokeOwner',
  'grantReveal',
  'grantAi',
  'revokeAi',
  'grantSales',
  'revokeSales',
  'revokeReveal',
  'revealEmail',
]);

export function maskAddress(email: string) {
  const [name = '', domain] = email.split('@');
  const chars = Array.from(name);
  return (
    chars.slice(0, Math.min(2, chars.length - 1)).join('') + '••••@' + domain
  );
}

async function identities(tx: Tx, ids: string[], term = '') {
  if (!ids.length) return [];
  return tx.$queryRaw<Entry[]>`
    SELECT a.id,a."adminRevision" revision,coalesce(x.role,'user') role,
      CASE WHEN a."purgedAt" IS NOT NULL THEN 'purged' WHEN a."deletedAt" IS NOT NULL THEN 'deleted'
        WHEN a."blockedAt" IS NOT NULL THEN 'blocked' ELSE 'active' END status, i.email
    FROM "Account" a LEFT JOIN "AccountAccess" x ON x."accountId"=a.id
    LEFT JOIN LATERAL (
      SELECT email FROM "AuthIdentity" WHERE "accountId"=a.id AND "emailVerified"
        AND a."purgedAt" IS NULL AND email ~ '^[^@[:space:]]+@[^@[:space:]]+$' AND length(email)<=320
      ORDER BY lower(email)=lower(${term}) DESC, strpos(lower(email),lower(${term}))>0 DESC, provider COLLATE "C" LIMIT 1
    ) i ON true WHERE a.id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})`;
}

export async function visiblePeople(
  tx: Tx,
  owner: boolean,
  section: string,
  result: ConsoleResult,
  term?: string,
) {
  const ids = new Set<string>();
  for (const order of result.orders ?? []) ids.add(order.accountId);
  function collect(row: ConsoleRow | undefined, user = false) {
    if (!row) return;
    if (user) ids.add(row.id);
    if (row.accountId) ids.add(row.accountId);
    if (row.accountTarget && row.targetId) ids.add(row.targetId);
  }
  for (const row of result.rows)
    collect(
      row,
      section === 'users' || (section === 'search' && row.kind === 'users'),
    );
  collect(result.subject, !result.subject?.accountId);
  collect(result.selected, section === 'users');
  const recent = result.overview?.recent;
  if (recent)
    for (const key of ['users', 'books', 'generations'] as const)
      for (const row of recent[key]) collect(row, key === 'users');
  const people: People = {};
  for (const { id, role, status, email } of await identities(
    tx,
    [...ids],
    term,
  )) {
    people[id] = {
      role,
      status,
      mask: email ? maskAddress(email) : null,
      ...(email && owner ? { email } : {}),
    };
  }
  return people;
}

export async function revealEmail(tx: Tx, actorId: string, id: string) {
  const [target] = await identities(tx, [id]);
  if (!target?.email || target.role === 'owner') throw new ForbiddenException();
  const requestKey = randomUUID();
  await tx.adminAction.create({
    data: {
      actorId,
      targetId: id,
      action: 'revealEmail',
      revision: target.revision,
      requestKey,
      fingerprint: hashSecret(requestKey),
    },
  });
  return revealResult.parse({ actor: actorId, id, email: target.email });
}
