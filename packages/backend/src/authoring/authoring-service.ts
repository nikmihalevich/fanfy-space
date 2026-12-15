import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { fromPrisma } from 'pg-boss';
import {
  creationInputSchema,
  continuationDraftSchema,
  continuationInputSchema,
  continuationSnapshotSchema,
  continuationWorkspaceSchema,
  draftSchema,
  emptyCreationInput,
  newDraftSchema,
  operationSchema,
  ownedStoriesSchema,
  readyCreationInputSchema,
  savedStorySchema,
  saveDraftSchema,
  saveContinuationDraftSchema,
  startGenerationSchema,
  workspaceSchema,
} from '@fanfy/api-contracts/authoring';
import type {
  CreationInput,
  StartContinuation,
} from '@fanfy/api-contracts/authoring';
import { AccessError } from '../accounts/access-error.js';
import { hashSecret, secretPattern } from '../accounts/session-secrets.js';
import type {
  Account,
  GenerationOperation,
  Prisma,
} from '../generated/prisma/client.js';
import { InfrastructureService } from '../infrastructure/infrastructure.service.js';
import { generationQueue } from './generation-queue.js';
import { AuthoringError } from './authoring-error.js';

type Transaction = Prisma.TransactionClient;
export function operationView(
  operation: GenerationOperation & { story?: { id: string } | null },
) {
  return operationSchema.parse({
    id: operation.id,
    requestKey: operation.requestKey,
    draftId: operation.draftId,
    kind: operation.kind,
    targetStoryId: operation.targetStoryId,
    chapterNumber:
      operation.kind === 'continuation'
        ? continuationSnapshotSchema.parse(operation.input).nextChapterNumber
        : null,
    status: operation.status,
    createdAt: operation.createdAt.toISOString(),
    result:
      operation.kind === 'continuation'
        ? operation.resultChapterId
          ? {
              storyId: operation.targetStoryId,
              chapterId: operation.resultChapterId,
            }
          : null
        : operation.story
          ? { storyId: operation.story.id }
          : null,
    failure: operation.failure,
  });
}
const draftView = (draft: {
  id: string;
  revision: number;
  saveKey: string;
  input: unknown;
  operationId: string | null;
}) =>
  draftSchema.parse({
    id: draft.id,
    revision: draft.revision,
    saveKey: draft.saveKey,
    input: draft.input,
    operationId: draft.operationId,
  });

export async function lockAccount(transaction: Transaction, accountId: string) {
  await transaction.$queryRaw`SELECT id FROM "Account" WHERE id = ${accountId}::uuid FOR UPDATE`;
  return transaction.account.findUniqueOrThrow({ where: { id: accountId } });
}

@Injectable()
export class AuthoringService {
  constructor(
    @Inject(InfrastructureService)
    readonly infrastructure: InfrastructureService,
  ) {}

  private async authenticated<T>(
    secret: string,
    action: (transaction: Transaction, account: Account) => Promise<T>,
  ) {
    if (!secretPattern.test(secret))
      throw new AccessError('AUTHENTICATION_REQUIRED', 401);
    return this.infrastructure.database.$transaction(async (transaction) => {
      const tokenHash = hashSecret(secret);
      const initial = await transaction.session.findUnique({
        where: { tokenHash },
      });
      if (!initial) throw new AccessError('AUTHENTICATION_REQUIRED', 401);
      // Тот же порядок, что у выдачи сессии и триггера блокировки: account → session.
      const account = await lockAccount(transaction, initial.accountId);
      const session = await transaction.session.findUnique({
        where: { tokenHash },
      });
      if (
        !session ||
        session.revokedAt ||
        session.expiresAt.getTime() <= Date.now()
      )
        throw new AccessError('AUTHENTICATION_REQUIRED', 401);
      if (account.blockedAt) throw new AccessError('ACCOUNT_BLOCKED', 403);
      return action(transaction, account);
    });
  }

  workspace(secret: string) {
    return this.authenticated(secret, async (transaction, account) => {
      const draft = await transaction.creationDraft.findUnique({
        where: { accountId: account.id },
      });
      const operation = draft?.operationId
        ? await transaction.generationOperation.findUniqueOrThrow({
            where: { id: draft.operationId },
            include: { story: true },
          })
        : null;
      return workspaceSchema.parse({
        accountId: account.id,
        canCreatePrivateStories: account.canCreatePrivateStories,
        balance: {
          availableChapters: account.availableChapters,
          reservedChapters: account.reservedChapters,
        },
        draft: draft ? draftView(draft) : null,
        operation: operation ? operationView(operation) : null,
      });
    });
  }

  saveDraft(secret: string, body: unknown) {
    const parsed = saveDraftSchema.safeParse(body);
    if (!parsed.success) throw new AuthoringError('VALIDATION_FAILED', 422);
    const { input, expectedRevision } = parsed.data;
    const saveKey = parsed.data.saveKey.toLowerCase();
    return this.authenticated(secret, async (transaction, account) => {
      if (!input.publish && !account.canCreatePrivateStories)
        throw new AuthoringError('ACTION_FORBIDDEN', 403);
      const current = await transaction.creationDraft.findUnique({
        where: { accountId: account.id },
      });
      if (current?.saveKey === saveKey) {
        if (
          JSON.stringify(creationInputSchema.parse(current.input)) !==
          JSON.stringify(input)
        )
          throw new AuthoringError('IDEMPOTENCY_KEY_CONFLICT', 409);
        return draftView(current);
      }
      if ((current?.revision ?? 0) !== expectedRevision)
        throw new AuthoringError('DRAFT_CONFLICT', 409);
      if (current?.operationId) {
        const operation =
          await transaction.generationOperation.findUniqueOrThrow({
            where: { id: current.operationId },
          });
        if (operation.status !== 'failed')
          throw new AuthoringError(
            operation.status === 'succeeded'
              ? 'DRAFT_COMPLETED'
              : 'DRAFT_LOCKED',
            409,
          );
      }
      return draftView(
        await transaction.creationDraft.upsert({
          where: { accountId: account.id },
          create: { accountId: account.id, saveKey, input },
          update: { saveKey, input, revision: { increment: 1 } },
        }),
      );
    });
  }

  newDraft(secret: string, body: unknown) {
    const parsed = newDraftSchema.safeParse(body);
    if (!parsed.success) throw new AuthoringError('VALIDATION_FAILED', 422);
    const { expectedRevision, language } = parsed.data;
    const saveKey = parsed.data.saveKey.toLowerCase();
    return this.authenticated(secret, async (transaction, account) => {
      const draft = await transaction.creationDraft.findUnique({
        where: { accountId: account.id },
      });
      if (draft?.saveKey === saveKey) {
        if (
          JSON.stringify(creationInputSchema.parse(draft.input)) !==
          JSON.stringify(emptyCreationInput(language))
        )
          throw new AuthoringError('IDEMPOTENCY_KEY_CONFLICT', 409);
        return draftView(draft);
      }
      if (!draft || draft.revision !== expectedRevision)
        throw new AuthoringError('DRAFT_CONFLICT', 409);
      const operation = draft.operationId
        ? await transaction.generationOperation.findUnique({
            where: { id: draft.operationId },
          })
        : null;
      if (operation?.status !== 'succeeded')
        throw new AuthoringError('DRAFT_LOCKED', 409);
      return draftView(
        await transaction.creationDraft.update({
          where: { accountId: account.id },
          data: {
            id: randomUUID(),
            revision: { increment: 1 },
            saveKey,
            input: emptyCreationInput(language),
            operationId: null,
          },
        }),
      );
    });
  }

  start(secret: string, requestKey: string, body: unknown) {
    const parsed = startGenerationSchema.safeParse(body);
    if (!parsed.success) throw new AuthoringError('VALIDATION_FAILED', 422);
    if (parsed.data.kind === 'continuation')
      return this.startContinuation(secret, requestKey, parsed.data);
    requestKey = requestKey.toLowerCase();
    const draftId = parsed.data.draftId.toLowerCase();
    return this.authenticated(secret, async (transaction, account) => {
      const previous = await transaction.generationOperation.findUnique({
        where: { accountId_requestKey: { accountId: account.id, requestKey } },
        include: { story: true },
      });
      if (previous) {
        if (
          previous.kind !== 'first_chapter' ||
          previous.draftId !== draftId ||
          previous.draftRevision !== parsed.data.expectedRevision
        )
          throw new AuthoringError('IDEMPOTENCY_KEY_CONFLICT', 409);
        return { accepted: false, operation: operationView(previous) };
      }
      const draft = await transaction.creationDraft.findUnique({
        where: { accountId: account.id },
      });
      if (
        !draft ||
        draft.id !== draftId ||
        draft.revision !== parsed.data.expectedRevision
      )
        throw new AuthoringError('DRAFT_CONFLICT', 409);
      if (draft.operationId) {
        const last = await transaction.generationOperation.findUniqueOrThrow({
          where: { id: draft.operationId },
        });
        if (last.status === 'succeeded')
          throw new AuthoringError('DRAFT_COMPLETED', 409);
      }
      if (account.reservedChapters)
        throw new AuthoringError('GENERATION_ACTIVE', 409);
      if (account.availableChapters < 1)
        throw new AuthoringError('INSUFFICIENT_BALANCE', 409);
      const input = readyCreationInputSchema.safeParse(draft.input);
      if (!input.success) throw new AuthoringError('VALIDATION_FAILED', 422);
      if (!input.data.publish && !account.canCreatePrivateStories)
        throw new AuthoringError('ACTION_FORBIDDEN', 403);
      const operation = await transaction.generationOperation.create({
        data: {
          accountId: account.id,
          requestKey,
          draftId: draft.id,
          draftRevision: draft.revision,
          input: input.data,
        },
      });
      await transaction.account.update({
        where: { id: account.id },
        data: {
          availableChapters: { decrement: 1 },
          reservedChapters: { increment: 1 },
        },
      });
      await transaction.chapterLedger.create({
        data: {
          accountId: account.id,
          operationId: operation.id,
          kind: 'reserve',
          availableDelta: -1,
          reservedDelta: 1,
        },
      });
      await transaction.creationDraft.update({
        where: { accountId: account.id },
        data: { operationId: operation.id },
      });
      const job = await this.infrastructure.queue.send(
        generationQueue,
        { operationId: operation.id },
        { db: fromPrisma(transaction) },
      );
      if (!job) throw new Error('Не удалось поставить операцию.');
      return { accepted: true, operation: operationView(operation) };
    });
  }

  private startContinuation(
    secret: string,
    requestKey: string,
    body: StartContinuation,
  ) {
    requestKey = requestKey.toLowerCase();
    const storyId = body.storyId.toLowerCase();
    const draftId = body.draftId.toLowerCase();
    const baseChapterId = body.baseChapterId.toLowerCase();
    return this.authenticated(secret, async (transaction, account) => {
      const previous = await transaction.generationOperation.findUnique({
        where: { accountId_requestKey: { accountId: account.id, requestKey } },
      });
      if (previous) {
        const snapshot =
          previous.kind === 'continuation'
            ? continuationSnapshotSchema.parse(previous.input)
            : null;
        if (
          !snapshot ||
          previous.targetStoryId !== storyId ||
          previous.draftId !== draftId ||
          previous.draftRevision !== body.expectedRevision ||
          snapshot.expectedStoryRevision !== body.expectedStoryRevision ||
          snapshot.baseChapterId !== baseChapterId
        )
          throw new AuthoringError('IDEMPOTENCY_KEY_CONFLICT', 409);
        return { accepted: false, operation: operationView(previous) };
      }
      const story = await this.ownedStory(transaction, account.id, storyId);
      const latest = story.chapters.at(-1);
      if (
        story.revision !== body.expectedStoryRevision ||
        latest?.id !== baseChapterId
      )
        throw new AuthoringError('STORY_CONFLICT', 409);
      const draft = await transaction.continuationDraft.findUnique({
        where: { storyId },
      });
      if (
        !draft ||
        draft.id !== draftId ||
        draft.revision !== body.expectedRevision
      )
        throw new AuthoringError('DRAFT_CONFLICT', 409);
      if (account.reservedChapters)
        throw new AuthoringError('GENERATION_ACTIVE', 409);
      if (account.availableChapters < 1)
        throw new AuthoringError('INSUFFICIENT_BALANCE', 409);
      const input = continuationSnapshotSchema.parse({
        storyInput: story.input,
        ...continuationInputSchema.parse(draft.input),
        expectedStoryRevision: story.revision,
        baseChapterId,
        nextChapterNumber: latest.number + 1,
      });
      const operation = await transaction.generationOperation.create({
        data: {
          accountId: account.id,
          requestKey,
          kind: 'continuation',
          targetStoryId: storyId,
          draftId,
          draftRevision: draft.revision,
          input,
        },
      });
      await transaction.account.update({
        where: { id: account.id },
        data: {
          availableChapters: { decrement: 1 },
          reservedChapters: { increment: 1 },
        },
      });
      await transaction.chapterLedger.create({
        data: {
          accountId: account.id,
          operationId: operation.id,
          kind: 'reserve',
          availableDelta: -1,
          reservedDelta: 1,
        },
      });
      await transaction.continuationDraft.update({
        where: { storyId },
        data: { operationId: operation.id },
      });
      const job = await this.infrastructure.queue.send(
        generationQueue,
        { operationId: operation.id },
        { db: fromPrisma(transaction) },
      );
      if (!job) throw new Error('Не удалось поставить операцию.');
      return { accepted: true, operation: operationView(operation) };
    });
  }

  private async ownedStory(
    transaction: Transaction,
    accountId: string,
    id: string,
  ) {
    const story = await transaction.story.findFirst({
      where: { id, accountId },
      include: {
        chapters: {
          orderBy: { number: 'asc' },
          include: { resultOperation: { select: { id: true } } },
        },
      },
    });
    if (!story || !story.chapters.length)
      throw new AuthoringError('RESOURCE_NOT_FOUND', 404);
    return story;
  }

  continuation(secret: string, storyId: string) {
    return this.authenticated(secret, async (transaction, account) => {
      const story = await this.ownedStory(transaction, account.id, storyId);
      const draft = await transaction.continuationDraft.findUnique({
        where: { storyId },
        include: { operation: true },
      });
      const latest = story.chapters.at(-1)!;
      return continuationWorkspaceSchema.parse({
        accountId: account.id,
        storyId,
        storyRevision: story.revision,
        latestChapterId: latest.id,
        nextChapterNumber: latest.number + 1,
        balance: {
          availableChapters: account.availableChapters,
          reservedChapters: account.reservedChapters,
        },
        draft: draft
          ? continuationDraftSchema.parse({
              id: draft.id,
              revision: draft.revision,
              saveKey: draft.saveKey,
              input: draft.input,
              operationId: draft.operationId,
            })
          : null,
        operation: draft?.operation ? operationView(draft.operation) : null,
      });
    });
  }

  saveContinuation(secret: string, storyId: string, body: unknown) {
    const parsed = saveContinuationDraftSchema.safeParse(body);
    if (!parsed.success) throw new AuthoringError('VALIDATION_FAILED', 422);
    const { input, expectedRevision } = parsed.data;
    const saveKey = parsed.data.saveKey.toLowerCase();
    return this.authenticated(secret, async (transaction, account) => {
      await this.ownedStory(transaction, account.id, storyId);
      const current = await transaction.continuationDraft.findUnique({
        where: { storyId },
        include: { operation: true },
      });
      if (current?.saveKey === saveKey) {
        if (
          JSON.stringify(continuationInputSchema.parse(current.input)) !==
          JSON.stringify(input)
        )
          throw new AuthoringError('IDEMPOTENCY_KEY_CONFLICT', 409);
        return continuationDraftSchema.parse({
          id: current.id,
          revision: current.revision,
          saveKey,
          input: current.input,
          operationId: current.operationId,
        });
      }
      if ((current?.revision ?? 0) !== expectedRevision)
        throw new AuthoringError('DRAFT_CONFLICT', 409);
      if (
        current?.operation &&
        ['queued', 'running'].includes(current.operation.status)
      )
        throw new AuthoringError('DRAFT_LOCKED', 409);
      const saved = await transaction.continuationDraft.upsert({
        where: { storyId },
        create: { storyId, accountId: account.id, saveKey, input },
        update: { saveKey, input, revision: { increment: 1 } },
      });
      return continuationDraftSchema.parse({
        id: saved.id,
        revision: saved.revision,
        saveKey,
        input: saved.input,
        operationId: saved.operationId,
      });
    });
  }

  findOperation(
    secret: string,
    query: { id: string } | { requestKey: string },
  ) {
    return this.authenticated(secret, async (transaction, account) => {
      const operation = await transaction.generationOperation.findFirst({
        where: { accountId: account.id, ...query },
        include: { story: true },
      });
      if (!operation && 'id' in query)
        throw new AuthoringError('RESOURCE_NOT_FOUND', 404);
      return operation ? operationView(operation) : null;
    });
  }

  story(secret: string, id: string) {
    return this.authenticated(secret, async (transaction, account) => {
      const story = await this.ownedStory(transaction, account.id, id);
      return savedStorySchema.parse({
        id: story.id,
        input: story.input,
        published: story.published,
        revision: story.revision,
        chapters: story.chapters.map(
          ({ id, number, text, resultOperation }) => ({
            id,
            number,
            text,
            operationId: resultOperation?.id ?? null,
          }),
        ),
        chapter: { id: story.chapters[0]!.id, text: story.chapters[0]!.text },
      });
    });
  }

  stories(secret: string, cursor?: string) {
    return this.authenticated(secret, async (transaction, account) => {
      if (
        cursor &&
        !(await transaction.story.findFirst({
          where: { id: cursor, accountId: account.id },
          select: { id: true },
        }))
      )
        throw new AuthoringError('RESOURCE_NOT_FOUND', 404);
      const stories = await transaction.story.findMany({
        where: { accountId: account.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 13,
        include: {
          continuationDraft: { include: { operation: true } },
          _count: { select: { chapters: true } },
        },
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      const draft = await transaction.creationDraft.findUnique({
        where: { accountId: account.id },
        include: { operation: { include: { story: true } } },
      });
      const pending = draft?.operation;
      return ownedStoriesSchema.parse({
        accountId: account.id,
        items: stories.slice(0, 12).map((story) => {
          const input = creationInputSchema.parse(story.input);
          return {
            id: story.id,
            title: input.title,
            language: input.language,
            fandom: input.fandom,
            world: input.world,
            tags: input.tags,
            published: story.published,
            createdAt: story.createdAt.toISOString(),
            continuation: story.continuationDraft?.operation
              ? operationView(story.continuationDraft.operation)
              : null,
            chapterCount: story._count.chapters,
          };
        }),
        nextCursor: stories.length > 12 ? (stories[11]?.id ?? null) : null,
        pendingCreation:
          pending && pending.status !== 'succeeded'
            ? {
                title: creationInputSchema.parse(pending.input).title,
                operation: operationView(pending),
              }
            : null,
      });
    });
  }
}

export async function grantChapters(
  transaction: Transaction,
  accountId: string,
  grantKey: string,
  chapters: number,
) {
  if (
    !/^[a-zA-Z0-9:_-]{1,100}$/.test(grantKey) ||
    !Number.isSafeInteger(chapters) ||
    chapters < 1 ||
    chapters > 10_000
  )
    throw new AuthoringError('VALIDATION_FAILED', 422);
  const account = await lockAccount(transaction, accountId);
  if (account.blockedAt) throw new AccessError('ACCOUNT_BLOCKED', 403);
  const previous = await transaction.chapterLedger.findUnique({
    where: { accountId_grantKey: { accountId, grantKey } },
  });
  if (previous) {
    if (previous.availableDelta !== chapters)
      throw new AuthoringError('IDEMPOTENCY_KEY_CONFLICT', 409);
    return;
  }
  await transaction.chapterLedger.create({
    data: {
      accountId,
      grantKey,
      kind: 'grant',
      availableDelta: chapters,
      reservedDelta: 0,
    },
  });
  await transaction.account.update({
    where: { id: accountId },
    data: { availableChapters: { increment: chapters } },
  });
}

export type FirstChapterGenerator = (
  input: CreationInput,
  continuation?: { instructions: string; chapterNumber: number },
) => Promise<string>;
