import { readyCreationInputSchema } from '@fanfy/api-contracts/authoring';
import type { InfrastructureService } from '../infrastructure/infrastructure.service.js';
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
        const parsed = readyCreationInputSchema.parse(operation.input);
        await transaction.generationOperation.update({
          where: { id },
          data: {
            status: 'running',
            leaseUntil: new Date(Date.now() + processingLeaseMs),
          },
        });
        return parsed;
      },
    );
    if (!input) return;
    try {
      // Здесь нет открытой транзакции и нет знания о синтетическом аккаунте.
      const text = await this.generate(input);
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
        await transaction.story.create({
          data: {
            accountId: operation.accountId,
            operationId: id,
            input: operation.input as Prisma.InputJsonValue,
            published: input.publish,
            chapters: { create: { number: 1, text } },
          },
        });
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
          data: { status: 'succeeded', completedAt: new Date() },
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
