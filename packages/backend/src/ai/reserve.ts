import {
  assemble,
  emptyData,
  type Experiment,
  type ModelInfo,
} from '@fanfy/api-contracts/admin';
import type { AiCall } from '../generated/prisma/client.js';
import type { Tx } from './calls.js';
import { amount, units } from './money.js';

type Policy = { reserveMode: string; strategy: string; markup: number };

export function quote(
  { reserveMode, strategy, markup }: Policy,
  info: ModelInfo,
  maxTokens: number,
  estimatedInput?: number,
) {
  const input = units(info.input),
    output = units(info.output);
  if (
    input === null ||
    output === null ||
    (reserveMode !== 'standard' && reserveMode !== 'strict') ||
    (strategy !== 'economy' &&
      strategy !== 'balanced' &&
      strategy !== 'speed') ||
    !Number.isInteger(markup) ||
    markup < 0 ||
    markup > 100 ||
    !Number.isSafeInteger(maxTokens) ||
    maxTokens < 1 ||
    maxTokens > info.max ||
    maxTokens >= info.context ||
    (estimatedInput !== undefined &&
      (!Number.isSafeInteger(estimatedInput) || estimatedInput < 0))
  )
    return null;
  const maximum = (rate: bigint) => (rate * BigInt(100 + markup) + 99n) / 100n;
  const prompt = maximum(input),
    completion = maximum(output);
  const tokens =
    reserveMode === 'strict' || estimatedInput === undefined
      ? info.context
      : Math.min(info.context, Math.ceil(estimatedInput * 1.5));
  return {
    policy: { reserveMode, strategy, markup } as const,
    rates: { input: amount(prompt), output: amount(completion) },
    ceiling: prompt * BigInt(tokens) + completion * BigInt(maxTokens),
  };
}
// До появления настроек очередь резервировала окно целиком по исходным ставкам.
// Не расширяем разрешённую цену старого запроса после миграции.
export function dispatchPolicy(snapshot: Record<string, unknown>, p: Policy) {
  if (!(
    'reserveMode' in snapshot ||
    'strategy' in snapshot ||
    'markup' in snapshot
  ))
    return p.reserveMode === 'standard' &&
      p.strategy === 'economy' &&
      p.markup === 20
      ? { reserveMode: 'strict', strategy: 'economy', markup: 0 }
      : null;
  return snapshot.reserveMode === p.reserveMode &&
    snapshot.strategy === p.strategy &&
    snapshot.markup === p.markup
    ? p
    : null;
}
// До выбора книги проверяем базовый шаблон, не выдумывая объём текста.
// Для парной памяти в момент резерва самой главы ещё нет.
export function routeQuote(
  p: Policy,
  info: ModelInfo,
  route: Omit<Experiment, 'data'>,
  preparation = false,
) {
  const input =
    route.scenario === 'memory' && !preparation
      ? undefined
      : assemble(
          {
            ...route,
            data: preparation
              ? { ...emptyData, new_chapter: 'Глава' }
              : emptyData,
          },
          info,
        ).input;
  return quote(p, info, route.config.maxTokens, input);
}
export async function bookIssue(
  tx: Tx,
  memory: Pick<AiCall, 'currency' | 'provider' | 'ceiling'>,
  previous: AiCall[],
) {
  const settings = await tx.aiWork.findUnique({ where: { id: 'activation' } });
  const budget = settings?.content as
    { bookLimit: string; provider: string } | undefined;
  if (budget?.bookLimit === '0') return 'Восстановление памяти выключено.';
  if (
    budget?.provider !== memory.provider ||
    previous.some(
      (c) => c.provider !== memory.provider || c.currency !== memory.currency,
    )
  )
    return 'Изменилась валюта подготовки книги.';
  const limit = units(budget.bookLimit);
  if (
    !limit ||
    previous.reduce(
      (sum, c) =>
        sum + (c.actual ?? (c.status === 'failed' && !c.sent ? 0n : c.ceiling)),
      memory.ceiling,
    ) > limit
  )
    return 'Исчерпан лимит подготовки книги.';
  return null;
}
