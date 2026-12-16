import { randomUUID } from 'node:crypto';
import {
  continuationSnapshotSchema,
  storySnapshotSchema,
  rewriteSnapshotSchema,
} from '@fanfy/api-contracts/authoring';
import type { InfrastructureService } from '../infrastructure/infrastructure.service.js';
import { classifyNewStory } from '../dictionary/classify.js';
import type {
  GenerationOperation,
  Prisma,
} from '../generated/prisma/client.js';
import { lockAccount } from './authoring-service.js';
import type { FirstChapterGenerator } from './authoring-service.js';

type Failure = 'GENERATION_FAILED' | 'WORKER_INTERRUPTED' | 'ACCOUNT_BLOCKED';
// Только локальная бесплатная итерация. Не lease/retry-протокол платного провайдера.
const processingLeaseMs = 30_000;

export class FirstChapterProcessor {
  constructor(
    private readonly infrastructure: InfrastructureService,
    private readonly generate: FirstChapterGenerator,
  ) {}

  private async release(
    transaction: Prisma.TransactionClient,
    id: string,
    accountId: string,
    failure: Failure,
  ) {
    await transaction.generationOperation.update({
      where: { id },
      data: { status: 'failed', completedAt: new Date(), failure },
    });
    await transaction.chapterLedger.create({
      data: {
        accountId,
        operationId: id,
        kind: 'release',
        availableDelta: 1,
        reservedDelta: -1,
      },
    });
    await transaction.account.update({
      where: { id: accountId },
      data: {
        availableChapters: { increment: 1 },
        reservedChapters: { decrement: 1 },
      },
    });
  }

  private async withOperation<T>(
    id: string,
    action: (
      transaction: Prisma.TransactionClient,
      operation: GenerationOperation,
      blocked: boolean,
    ) => Promise<T>,
  ) {
    const database = this.infrastructure.database;
    return database.$transaction(async (transaction) => {
      const initial = await transaction.generationOperation.findUnique({
        where: { id },
      });
      if (!initial) return null;
      const account = await lockAccount(transaction, initial.accountId);
      const operation = await transaction.generationOperation.findUniqueOrThrow(
        { where: { id } },
      );
      return action(transaction, operation, Boolean(account.blockedAt));
    });
  }

  async process(id: string) {
    const input = await this.withOperation(
      id,
      async (transaction, operation, blocked) => {
        if (operation.status !== 'queued') return null;
        if (blocked) {
          await this.release(
            transaction,
            id,
            operation.accountId,
            'ACCOUNT_BLOCKED',
          );
          return null;
        }
        const continuation =
          operation.kind === 'continuation'
            ? continuationSnapshotSchema.parse(operation.input)
            : null;
        const rewrite =
          operation.kind === 'rewrite'
            ? rewriteSnapshotSchema.parse(operation.input)
            : null;
        const parsed =
          rewrite?.storyInput ??
          continuation?.storyInput ??
          storySnapshotSchema.parse(operation.input);
        await transaction.generationOperation.update({
          where: { id },
          data: {
            status: 'running',
            leaseUntil: new Date(Date.now() + processingLeaseMs),
          },
        });
        return { creation: parsed, continuation, rewrite };
      },
    );
    if (!input) return;
    try {
      // Здесь нет открытой транзакции и нет знания о синтетическом аккаунте.
      const { title, language, fandom, world, characters } = input.creation;
      const text = await this.generate(
        { title, language, fandom, world, characters },
        input.rewrite
          ? {
              kind: 'rewrite',
              instructions: input.rewrite.instructions,
              chapterNumber: input.rewrite.chapterNumber,
              baseText: input.rewrite.baseText,
            }
          : input.continuation
            ? {
                instructions: input.continuation.instructions,
                chapterNumber: input.continuation.nextChapterNumber,
              }
            : undefined,
      );
      if (!text.trim()) throw new Error('Пустой результат.');
      await this.withOperation(id, async (transaction, operation, blocked) => {
        if (operation.status !== 'running') return;
        if (
          blocked ||
          !operation.leaseUntil ||
          operation.leaseUntil.getTime() <= Date.now()
        ) {
          await this.release(
            transaction,
            id,
            operation.accountId,
            blocked ? 'ACCOUNT_BLOCKED' : 'WORKER_INTERRUPTED',
          );
          return;
        }
        let resultChapterId: string | null = null;
        const target = input.rewrite ?? input.continuation;
        if (target && operation.targetStoryId) {
          const story = await transaction.story.findUniqueOrThrow({
            where: { id: operation.targetStoryId },
            include: { chapters: { orderBy: { number: 'desc' }, take: 1 } },
          });
          if (
            story.accountId !== operation.accountId ||
            story.revision !== target.expectedStoryRevision ||
            story.chapters[0]?.id !== target.baseChapterId ||
            (input.rewrite &&
              story.chapters[0]?.text !== input.rewrite.baseText)
          )
            throw new Error('Цель продолжения изменилась.');
          if (input.rewrite) {
            await transaction.chapterCandidate.create({
              data: {
                accountId: operation.accountId,
                storyId: story.id,
                chapterId: input.rewrite.baseChapterId,
                operationId: id,
                expectedStoryRevision: input.rewrite.expectedStoryRevision,
                originalText: input.rewrite.baseText,
                text,
              },
            });
          } else {
            const chapter = await transaction.chapter.create({
              data: {
                storyId: story.id,
                number: input.continuation!.nextChapterNumber,
                text,
              },
            });
            resultChapterId = chapter.id;
          }
          await transaction.story.update({
            where: { id: story.id },
            data: { revision: { increment: 1 } },
          });
          const draftUpdate = {
            where: { storyId: story.id },
            data: {
              input: { instructions: '' },
              revision: { increment: 1 },
              saveKey: randomUUID(),
            },
          };
          if (input.rewrite) await transaction.rewriteDraft.update(draftUpdate);
          else await transaction.continuationDraft.update(draftUpdate);
        } else {
          const story = await transaction.story.create({
            data: {
              accountId: operation.accountId,
              operationId: id,
              input: operation.input as Prisma.InputJsonValue,
              published: input.creation.publish,
              chapters: { create: { number: 1, text } },
            },
          });
          await classifyNewStory(transaction, story.id, input.creation);
        }
        await transaction.chapterLedger.create({
          data: {
            accountId: operation.accountId,
            operationId: id,
            kind: 'capture',
            availableDelta: 0,
            reservedDelta: -1,
          },
        });
        await transaction.account.update({
          where: { id: operation.accountId },
          data: { reservedChapters: { decrement: 1 } },
        });
        await transaction.generationOperation.update({
          where: { id },
          data: {
            status: 'succeeded',
            completedAt: new Date(),
            resultChapterId,
          },
        });
      });
    } catch {
      // При неизвестном commit сначала читаем конечное состояние под той же блокировкой.
      // Уже сохранённый успех никогда не превращается в возврат/повторное списание.
      await this.withOperation(id, async (transaction, operation) => {
        if (operation.status === 'running')
          await this.release(
            transaction,
            id,
            operation.accountId,
            'GENERATION_FAILED',
          );
      });
    }
  }

  async recover() {
    const operations =
      await this.infrastructure.database.generationOperation.findMany({
        where: {
          OR: [
            { status: 'queued' },
            { status: 'running', leaseUntil: { lte: new Date() } },
          ],
        },
        orderBy: { createdAt: 'asc' },
        take: 100,
      });
    for (const operation of operations) {
      if (operation.status === 'queued') await this.process(operation.id);
      else
        await this.withOperation(operation.id, async (transaction, current) => {
          if (
            current.status === 'running' &&
            current.leaseUntil &&
            current.leaseUntil.getTime() <= Date.now()
          )
            await this.release(
              transaction,
              current.id,
              current.accountId,
              'WORKER_INTERRUPTED',
            );
        });
    }
  }
}
