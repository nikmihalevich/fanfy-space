import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  adminCommandSchema,
  consoleChange,
  consoleQuery,
  revealRequest,
  adminDataSchema,
  dictionaryPage,
  dictionaryPageQuery,
  previewSchema,
  studioCommand,
} from '@fanfy/api-contracts/admin';
import { studioUpdate, maintain } from '../ai/studio.js';
import { FirstChapterProcessor } from '../authoring/first-chapter-processor.js';
import { recover } from '../ai/calls.js';
import { hashSecret } from '../accounts/session-secrets.js';
import type { Prisma } from '../generated/prisma/client.js';
import { InfrastructureService } from '../infrastructure/infrastructure.service.js';
import { applyCommand, inspectMerge } from './dictionary.js';
import { queryConsole } from './queries.js';
import { revealEmail } from './people.js';
import { applyChange } from './changes.js';
import { searchKey } from '../dictionary/matching.js';

// Сходство пар букв помогает заметить опечатки, но не меняет классификацию.
async function similarFandoms(tx: Prisma.TransactionClient, term: string) {
  const pairs = (value: string) => {
    const padded = ` ${value} `;
    return new Set(
      Array.from({ length: padded.length - 1 }, (_, i) =>
        padded.slice(i, i + 2),
      ),
    );
  };
  const query = pairs(term);
  const scores = new Map<string, number>();
  const names = await tx.dictionaryName.findMany({
    where: { kind: 'fandom', entry: { mergedIntoId: null } },
    select: { entryId: true, searchKey: true },
  });
  for (const name of names) {
    const candidate = pairs(name.searchKey);
    let common = 0;
    for (const pair of candidate) if (query.has(pair)) common++;
    const score = (2 * common) / (candidate.size + query.size);
    if (score >= 0.45 && score > (scores.get(name.entryId) ?? 0))
      scores.set(name.entryId, score);
  }
  return [...scores]
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
    .slice(0, 5)
    .map(([id]) => id);
}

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
  if (access?.role !== 'admin' && access?.role !== 'owner')
    throw new ForbiddenException();
  return {
    id: account.id,
    owner: access.role === 'owner',
    canReveal: access.role === 'admin' && access.canReveal,
  };
}

@Injectable()
export class AdminService {
  private readonly searches = new Map<string, number[]>();
  private limit(actor: string) {
    const now = Date.now();
    for (const [id, times] of this.searches)
      if ((times.at(-1) ?? 0) <= now - 60000) this.searches.delete(id);
    const recent = (this.searches.get(actor) ?? []).filter(
      (time) => time > now - 60000,
    );
    if (recent.length >= 60) throw new HttpException('Rate limit', 429);
    this.searches.set(actor, [...recent, now]);
  }
  reveal(secret: string, body: unknown) {
    return this.infrastructure.database.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(3102,2)`;
        const actor = await authorize(tx, secret);
        if (!actor.canReveal) throw new ForbiddenException();
        const request = revealRequest.safeParse(body);
        if (!request.success) throw new UnprocessableEntityException();
        this.limit(actor.id);
        return revealEmail(tx, actor.id, request.data.id);
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }
  private timers: NodeJS.Timeout[] = [];
  onModuleInit() {
    const db = this.infrastructure.database;
    const processor = new FirstChapterProcessor(
      this.infrastructure,
      async () => {
        throw new Error('В API нет генератора глав.');
      },
    );
    this.timers = [
      setInterval(
        () =>
          void recover(db)
            .then(() => processor.recoverClosed())
            .catch(() => undefined),
        5000,
      ),
      setInterval(() => void maintain(db).catch(() => undefined), 60000),
    ];
  }
  onModuleDestroy() {
    this.timers.forEach(clearInterval);
  }
  constructor(
    @Inject(InfrastructureService)
    private readonly infrastructure: InfrastructureService,
  ) {}

  query(secret: string, body: unknown, version: string) {
    return this.infrastructure.database.$transaction(
      async (tx) => {
        const actor = await authorize(tx, secret);
        const parsed = consoleQuery.safeParse(body);
        if (!parsed.success) throw new UnprocessableEntityException();
        if (parsed.data.email || parsed.data.fragment || parsed.data.q)
          this.limit(actor.id);
        return queryConsole(tx, actor, parsed.data, version);
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  update(secret: string, body: unknown) {
    const studio = studioCommand.safeParse(body);
    if (studio.success)
      return studioUpdate(
        this.infrastructure.database,
        (tx) => authorize(tx, secret),
        studio.data,
      );
    return this.infrastructure.database.$transaction(async (tx) => {
      // Берём блокировку до FOR SHARE: при изменении своего аккаунта
      // параллельный запрос иначе помешает переходу к FOR UPDATE.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(3102,2)`;
      const actor = await authorize(tx, secret);
      const parsed = consoleChange.safeParse(body);
      if (!parsed.success) throw new UnprocessableEntityException();
      if (
        !actor.owner &&
        (!('id' in parsed.data) ||
          [
            'grantReveal',
            'revokeReveal',
            'grantAi',
            'revokeAi',
            'grantSales',
            'revokeSales',
          ].includes(parsed.data.action))
      )
        throw new ForbiddenException();
      return applyChange(tx, actor, parsed.data);
    });
  }

  list(secret: string, request?: { body: unknown }) {
    return this.infrastructure.database.$transaction(
      async (tx) => {
        const { id: accountId } = await authorize(tx, secret);
        // Старый контракт требует полный снимок: частичный список дал бы ложное
        // отсутствие совпадений при привязке или объединении.
        const parsed = request && dictionaryPageQuery.safeParse(request.body);
        if (parsed && !parsed.success) throw new UnprocessableEntityException();
        const page = parsed?.data;
        const snapshotLimit = page ? 30 : 5000;
        const skip = page ? (page.page - 1) * snapshotLimit : 0;
        const section = page?.section;
        const term = searchKey(page?.search ?? '');
        const proposalKind = page?.proposalKind;
        const counts =
          section === 'pending' || section === 'rejected'
            ? {
                fandom: await tx.tagProposal.count({
                  where: { status: section, kind: 'fandom' },
                }),
                tag: await tx.tagProposal.count({
                  where: { status: section, kind: 'tag' },
                }),
              }
            : undefined;
        const proposalIds =
          page && term && (section === 'pending' || section === 'rejected')
            ? await tx.$queryRaw<
                { id: string }[]
              >`SELECT id FROM "TagProposal" WHERE status=${section} AND (${proposalKind ?? null}::text IS NULL OR kind::text=${proposalKind ?? null}) AND strpos(replace("exactKey",'ё','е'),${term})>0 ORDER BY text,id LIMIT 31 OFFSET ${skip}`
            : null;
        const proposals =
          section === 'tag' || section === 'fandom'
            ? []
            : await tx.tagProposal.findMany({
                take: snapshotLimit + 1,
                skip: proposalIds ? 0 : skip,
                where: {
                  status: section ?? { in: ['pending', 'rejected'] },
                  kind: proposalKind,
                  ...(proposalIds
                    ? { id: { in: proposalIds.map((p) => p.id) } }
                    : {}),
                },
                orderBy: [{ text: 'asc' }, { id: 'asc' }],
                select: {
                  id: true,
                  revision: true,
                  text: true,
                  status: true,
                  kind: true,
                  _count: { select: { stories: true } },
                },
              });
        const items = proposals
          .slice(0, snapshotLimit)
          .map(({ kind, _count, ...p }) => ({
            ...p,
            proposalKind: kind,
            storyCount: _count.stories,
          }));
        const similar =
          page?.similar && section === 'fandom' && term
            ? await similarFandoms(tx, term)
            : undefined;
        const termFilter = { contains: term.replace(/[\\_%]/g, '\\$&') };
        const rows =
          section === 'pending' || section === 'rejected'
            ? []
            : await tx.dictionaryEntry.findMany({
                take: snapshotLimit + 1,
                skip,
                where: {
                  mergedIntoId: null,
                  ...(section ? { kind: section } : {}),
                  ...(similar
                    ? { id: { in: similar } }
                    : term
                      ? {
                          OR: [
                            { slug: termFilter },
                            { names: { some: { searchKey: termFilter } } },
                          ],
                        }
                      : {}),
                },
                orderBy: [{ slug: 'asc' }, { id: 'asc' }],
                include: { names: { orderBy: { text: 'asc' } } },
              });
        const more =
          rows.length > snapshotLimit || proposals.length > snapshotLimit;
        if (!page && more) throw new UnprocessableEntityException();
        const entries = rows
          .slice(0, snapshotLimit)
          .map(({ id, kind, slug, revision, publicCount, names }) => ({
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
          }));
        if (similar)
          entries.sort((a, b) => similar.indexOf(a.id) - similar.indexOf(b.id));
        return page
          ? dictionaryPage.parse({
              accountId,
              proposals: items,
              counts,
              entries,
              more,
            })
          : adminDataSchema.parse({ accountId, proposals: items, entries });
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
        const { id: actorId } = await authorize(tx, secret);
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
