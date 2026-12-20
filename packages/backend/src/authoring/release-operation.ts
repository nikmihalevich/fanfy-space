import { lock, type Tx } from '../ai/calls.js';

export async function releaseCalls(tx: Tx, operationId: string) {
  await lock(tx);
  const ended = new Date(Date.now());
  const OR = [{ operationId }, { parentId: operationId, preparation: true }];
  await tx.aiCall.updateMany({
    where: { OR, status: { in: ['queued', 'running'] }, sent: null },
    data: { status: 'cancelled', ended, error: 'Отменено до отправки' },
  });
  await tx.aiCall.updateMany({
    where: { OR, status: 'running', sent: { not: null } },
    data: {
      status: 'unknown',
      ended,
      error: 'Ответ не зафиксирован. Резерв сохранён.',
    },
  });
}

// Вызывается с блокировкой аккаунта, включая отказ шага подготовки книги.
export async function releaseOperation(
  transaction: Tx,
  id: string,
  accountId: string,
  failure: 'GENERATION_FAILED' | 'WORKER_INTERRUPTED' | 'ACCOUNT_BLOCKED',
) {
  const active = await transaction.generationOperation.findFirst({
    where: { id, accountId, status: { in: ['queued', 'running'] } },
    select: { aiReason: true },
  });
  if (!active) return;
  await releaseCalls(transaction, id);
  const calls = await transaction.aiCall.findMany({
    where: { OR: [{ operationId: id }, { parentId: id, preparation: true }] },
    select: { status: true, error: true },
  });
  const aiReason = calls.some((c) => c.status === 'unknown')
    ? 'AI_UNKNOWN'
    : calls.some((c) => c.error === 'Генерация приостановлена.')
      ? 'AI_PAUSED'
      : calls.some((c) => c.error?.includes('подготовки книги'))
        ? 'AI_PREPARATION'
        : calls.some((c) => c.error?.includes('согласие'))
          ? 'AI_CONSENT'
          : calls.some((c) => c.error?.includes('контекст'))
            ? 'AI_CONTEXT'
            : null;
  const changed = await transaction.generationOperation.updateMany({
    where: { id, accountId, status: { in: ['queued', 'running'] } },
    data: {
      status: 'failed',
      completedAt: new Date(),
      failure,
      aiReason:
        active.aiReason ?? aiReason ?? (calls.length ? 'AI_MODEL' : null),
    },
  });
  if (!changed.count)
    throw new Error('Состояние операции изменилось при возврате.');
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
