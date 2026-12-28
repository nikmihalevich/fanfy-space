import {
  ConflictException,
  UnprocessableEntityException,
  HttpException,
} from '@nestjs/common';
import {
  settingsSchema,
  templateSchema,
  type ConsoleChange,
  type ConsoleQuery,
} from '@fanfy/api-contracts/admin';
import type { Prisma } from '../generated/prisma/client.js';

type Tx = Prisma.TransactionClient;
type Command = Exclude<
  ConsoleChange,
  | { id: string }
  | {
      action:
        | 'salesMode'
        | 'savePackage'
        | 'savePrices'
        | 'deleteCurrency'
        | 'saveCurrencies'
        | 'saveOffer';
    }
>;
type Snapshot = {
  revision: number;
  createdAt: Date;
  payload: { settings?: unknown; source?: number; template?: string };
};
async function history(tx: Tx, scope: string, limit = 1, offset = 0) {
  return tx.$queryRaw<
    Snapshot[]
  >`SELECT revision,"createdAt",payload FROM "AiRevision" WHERE scope=${scope} ORDER BY revision DESC LIMIT ${limit} OFFSET ${offset}`;
}
async function configuration(tx: Tx) {
  const [last] = await history(tx, 'models');
  return settingsSchema.parse(
    last?.payload.settings ?? { providers: [], models: [], routes: [] },
  );
}
export async function readAi(tx: Tx, q: ConsoleQuery) {
  const scope = ['models', 'scenarios'].includes(q.section)
    ? 'models'
    : q.operation;
  const page = await history(tx, scope, q.size + 1, (q.page - 1) * q.size);
  const [last] = await history(tx, scope);
  const [active] = await tx.$queryRaw<
    { source: number }[]
  >`SELECT (payload->>'source')::int source FROM "AiRevision" WHERE scope=${scope} AND payload ? 'source' ORDER BY revision DESC LIMIT 1`;
  return {
    more: page.length > q.size,
    data: {
      revision: last?.revision ?? 0,
      settings: await configuration(tx),
      active: active?.source,
      versions: page
        .slice(0, q.size)
        .map(({ revision, createdAt, payload }) => ({
          revision,
          createdAt,
          ...payload,
        })),
    },
  };
}
export async function changeAi(
  tx: Tx,
  actorId: string,
  c: Command,
  replay = false,
) {
  const scope = c.action === 'configure' ? 'models' : c.operation;
  const [last] = await history(tx, scope);
  if (!replay && (last?.revision ?? 0) !== c.revision)
    throw new ConflictException();
  if ('source' in c) {
    const [draft] = await tx.$queryRaw<
      Snapshot[]
    >`SELECT payload FROM "AiRevision" WHERE scope=${scope} AND revision=${c.source}::int`;
    const template = templateSchema.safeParse(draft?.payload.template);
    if (!template.success) throw new UnprocessableEntityException();
    if (c.action === 'preview') {
      if (!replay) {
        if (
          (await tx.adminAction.count({
            where: {
              actorId,
              action: 'preview',
              createdAt: { gte: new Date(Date.now() - 60000) },
            },
          })) >= 10
        )
          throw new HttpException('Rate limit', 429);
        if (
          !(await configuration(tx)).models.some(
            (m) => m.id === c.model && m.enabled,
          )
        )
          throw new UnprocessableEntityException();
      }
      return template.data.replace(
        /\{\{(task|context)\}\}/g,
        (_, name: string) =>
          JSON.stringify(name === 'task' ? c.task : c.context),
      );
    }
    if (c.action === 'rollback') {
      const [prior] = await tx.$queryRaw<
        { revision: number }[]
      >`SELECT revision FROM "AiRevision" WHERE scope=${scope} AND payload->>'source'=${String(c.source)} LIMIT 1`;
      if (!prior) throw new ConflictException();
    }
  }
  const payload =
    c.action === 'configure'
      ? { settings: c.settings }
      : c.action === 'draft'
        ? { template: c.template }
        : { source: c.source };
  await tx.$executeRaw`INSERT INTO "AiRevision"(scope,revision,payload) VALUES (${scope},${c.revision + 1},${JSON.stringify(payload)}::jsonb)`;
}
