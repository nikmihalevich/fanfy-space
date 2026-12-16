import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  adminCommandSchema,
  adminDataSchema,
  previewSchema,
} from '@fanfy/api-contracts/admin';
import { hashSecret } from '../accounts/session-secrets.js';
import type { Prisma } from '../generated/prisma/client.js';
import { InfrastructureService } from '../infrastructure/infrastructure.service.js';
import { applyCommand, inspectMerge } from './dictionary.js';

async function authorize(tx: Prisma.TransactionClient, secret: string) {
  const [account] = await tx.$queryRaw<{ id: string }[]>`
    SELECT a.id FROM "Session" s JOIN "Account" a ON a.id=s."accountId"
    WHERE s."tokenHash"=${hashSecret(secret)} AND s."revokedAt" IS NULL
      AND s."expiresAt">clock_timestamp() AND a."blockedAt" IS NULL
    FOR SHARE OF a,s`;
  if (!account) throw new UnauthorizedException();
  const access = await tx.accountAccess.findUnique({
    where: { accountId: account.id },
  });
  if (access?.role !== 'admin') throw new ForbiddenException();
  return account.id;
}

@Injectable()
export class AdminService {
  constructor(
    @Inject(InfrastructureService)
    private readonly infrastructure: InfrastructureService,
  ) {}

  list(secret: string) {
    return this.infrastructure.database.$transaction(
      async (tx) => {
        const accountId = await authorize(tx, secret);
        const proposals = await tx.tagProposal.findMany({
          where: { status: { in: ['pending', 'rejected'] } },
          orderBy: { text: 'asc' },
          select: { id: true, revision: true, text: true, status: true },
        });
        const rows = await tx.dictionaryEntry.findMany({
          where: { mergedIntoId: null },
          orderBy: { slug: 'asc' },
          include: { names: { orderBy: { text: 'asc' } } },
        });
        const entries = rows.map(
          ({ id, kind, slug, revision, publicCount, names }) => ({
            id,
            kind,
            slug,
            revision,
            publicCount,
            name: names.find((n) => n.role === 'main')?.text,
            aliases: names.filter((n) => n.role === 'alias').map((n) => n.text),
            translations: Object.fromEntries(
              names.filter((n) => n.locale).map((n) => [n.locale, n.text]),
            ),
          }),
        );
        return adminDataSchema.parse({ accountId, proposals, entries });
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  preview(secret: string, body: unknown) {
    return this.infrastructure.database.$transaction(
      async (tx) => {
        await authorize(tx, secret);
        const parsed = previewSchema.safeParse(body);
        if (!parsed.success) throw new UnprocessableEntityException();
        return (await inspectMerge(tx, parsed.data)).impact;
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  change(secret: string, body: unknown) {
    return this.infrastructure.database.$transaction(
      async (tx) => {
        const actorId = await authorize(tx, secret);
        const parsed = adminCommandSchema.safeParse(body);
        if (!parsed.success) throw new UnprocessableEntityException();
        const c = parsed.data;
        // Исключаем гонку с классификацией и повторно читаем решения после ожидания.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(3102, 1)`;
        await authorize(tx, secret);
        const fingerprint = hashSecret(JSON.stringify(c));
        const { requestKey, action, id: targetId } = c;
        const previous = await tx.adminAction.findUnique({
          where: { requestKey },
        });
        if (previous) {
          if (
            previous.actorId !== actorId ||
            previous.fingerprint !== fingerprint
          )
            throw new ConflictException();
          return { requestKey, revision: previous.revision };
        }
        await applyCommand(tx, c);
        const revision = c.revision + 1;
        await tx.adminAction.create({
          data: {
            actorId,
            requestKey,
            action,
            targetId,
            revision,
            fingerprint,
          },
        });
        return { requestKey, revision };
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }
}
