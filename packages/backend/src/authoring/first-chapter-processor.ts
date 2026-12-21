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
import { claimFirst, handoff, recoverMemory } from '../ai/first.js';
import { invoke } from '../ai/calls.js';

import { releaseOperation } from './release-operation.js';
// Только локальная бесплатная итерация. Не lease/retry-протокол платного провайдера.
const processingLeaseMs = 30_000;

export class FirstChapterProcessor {
  constructor(
    private readonly infrastructure: InfrastructureService,
    private readonly generate: FirstChapterGenerator,
  ) {}

  private readonly release = releaseOperation;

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
        const job = operation.external
          ? await claimFirst(transaction, operation)
          : null;
        if (job === 'wait') return null;
        if (job === 'cancel' || (operation.external && !job)) {
          await this.release(
            transaction,
            id,
            operation.accountId,
            'GENERATION_FAILED',
          );
          return null;
        }
        await transaction.generationOperation.update({
          where: { id },
          data: {
            status: 'running',
            leaseUntil:
              job?.deadline ?? new Date(Date.now() + processingLeaseMs),
          },
        });
        return { creation: parsed, continuation, rewrite, job };
      },
    );
    if (!input) return;
    let response: Awaited<ReturnType<typeof invoke>> | undefined;
    try {
      // Здесь нет открытой транзакции и нет знания о синтетическом аккаунте.
      const { title, language, fandom, world, characters } = input.creation;
      const job = input.job;
      const ready = job
        ? await this.withOperation(id, async (tx, operation, blocked) => {
            if (operation.status !== 'running') return null;
            const checked = blocked
              ? null
              : await claimFirst(tx, operation, job.deadline);
            if (
              !checked ||
              typeof checked === 'string' ||
              !checked.authorized
            ) {
              await this.release(
                tx,
                id,
                operation.accountId,
                blocked ? 'ACCOUNT_BLOCKED' : 'GENERATION_FAILED',
              );
              return null;
            }
            return checked;
          })
        : null;
      if (job && !ready) return;
      const settle = ready ? await invoke(ready) : null;
      response = settle ?? undefined;
      const prepared = input.job
        ? null
        : await this.generate(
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
      await this.withOperation(id, async (transaction, operation, blocked) => {
        if (operation.status !== 'running') {
          if (settle && operation.status === 'failed')
            await settle(transaction);
          return;
        }
        const text = settle ? await settle(transaction) : prepared;
        if (!text?.trim()) {
          await this.release(
            transaction,
            id,
            operation.accountId,
            'GENERATION_FAILED',
          );
          return;
        }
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
          if (operation.external)
            await handoff(transaction, operation, story.id);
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
          if (operation.external)
            await handoff(transaction, operation, story.id);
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
        if (operation.status === 'running') {
          if (response) await response(transaction, true);
          await this.release(
            transaction,
            id,
            operation.accountId,
            'GENERATION_FAILED',
          );
        } else if (operation.status === 'failed' && response) {
          await response(transaction);
        }
      });
    }
  }

  // API может вернуть резерв при остановленном Worker, не получая права генерировать текст.
  async recoverClosed() {
    const ids = await this.infrastructure.database.$queryRaw<{ id: string }[]>`
      SELECT g.id FROM "GenerationOperation" g WHERE g.external AND
      ((g.status='queued' AND EXISTS (SELECT FROM "AiCall" c WHERE
        (c."operationId"=g.id AND c.status='cancelled') OR
        (c."parentId"=g.id AND c.preparation AND c.status IN ('failed','cancelled','unknown'))))
      OR (g.status='running' AND g."leaseUntil"<=clock_timestamp())) LIMIT 100`;
    for (const { id } of ids)
      await this.withOperation(id, async (tx, op) => {
        if (
          op.status === 'queued' &&
          (await tx.aiCall.count({
            where: {
              OR: [
                { operationId: id, status: 'cancelled' },
                {
                  parentId: id,
                  preparation: true,
                  status: { in: ['cancelled', 'failed', 'unknown'] },
                },
              ],
            },
          }))
        )
          await this.release(tx, id, op.accountId, 'GENERATION_FAILED');
        if (
          op.status === 'running' &&
          op.leaseUntil &&
          op.leaseUntil.getTime() <= Date.now()
        )
          await this.release(tx, id, op.accountId, 'WORKER_INTERRUPTED');
      });
  }
  async recover() {
    await recoverMemory(this.infrastructure.database);
    const operations =
      await this.infrastructure.database.generationOperation.findMany({
        where: {
          OR: [
            { status: 'queued' },
            { status: 'running', leaseUntil: { lte: new Date(Date.now()) } },
          ],
        },
        orderBy: [
          { leaseUntil: { sort: 'asc', nulls: 'last' } },
          { createdAt: 'asc' },
        ],
        take: 100,
      });
    for (const operation of operations) {
      if (operation.status === 'queued' && operation.external)
        void this.process(operation.id).catch(() => undefined);
      else if (operation.status === 'queued') await this.process(operation.id);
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
