import type { AiReason } from '@fanfy/api-contracts/authoring';
import { outputReason } from './diagnostics.js';
import {
  modelInfo,
  wordCount,
  settingsKey,
  memoryFacts,
  example,
  exampleTokens,
  tokens,
  assemble,
  experiment,
  type Experiment,
  type Configuration,
} from '@fanfy/api-contracts/admin';
import {
  type AiCall,
  type AiProvider,
  Prisma,
  type PrismaClient,
} from '../generated/prisma/client.js';
import {
  adapter,
  BeforeTransportTimeout,
  supportsExpense,
  invalid,
  issueOf,
} from './providers.js';
import { currency } from './money.js';
import { quote, dispatchPolicy, bookIssue } from './reserve.js';
import { unlock } from './vault.js';
import { recordTest } from './test-stories.js';

export type Tx = Prisma.TransactionClient;
export async function lock(tx: Tx) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(3102,3)`;
}
export async function control(tx: Tx) {
  const [last] = await tx.$queryRaw<{ revision: number; paused: boolean }[]>`
    SELECT revision,(payload->>'paused')::boolean paused FROM "AiRevision"
    WHERE scope='studio' ORDER BY revision DESC LIMIT 1`;
  return last ?? { revision: 0, paused: false };
}
// sent фиксируется при окончательном допуске и остаётся датой финансового
// периода после очистки хронологии. Отказ применить ответ не отменяет отправку.
export const unpriced = Prisma.sql`(c.actual IS NULL AND
  (c.status IN ('unknown','succeeded') OR (c.status='failed' AND c.sent IS NOT NULL)))`;

export async function lockUnpriced(tx: Tx, id: string, provider: string) {
  const [row] = await tx.$queryRaw<
    Pick<AiCall, 'id' | 'external' | 'sealedExpense' | 'status' | 'error'>[]
  >`SELECT id,external,"sealedExpense",status,error FROM "AiCall" c
    WHERE id=${id}::uuid AND provider=${provider} AND ${unpriced} FOR UPDATE`;
  return row;
}

export async function usage(tx: Tx, provider: string, dispatch?: Date) {
  const month = dispatch
    ? Prisma.sql`date_trunc('month',${dispatch}::timestamptz,'UTC')`
    : Prisma.sql`date_trunc('month',statement_timestamp(),'UTC')`;
  // Старые открытые резервы переносим, но новые в прошлый месяц не включаем.
  const cutoff = dispatch
    ? Prisma.sql`AND date_trunc('month',coalesce(sent,"createdAt"),'UTC')<=${month}`
    : Prisma.empty;
  const [row] = await tx.$queryRaw<
    { spent: bigint; held: bigint; unknown: bigint; test: bigint }[]
  >`
    SELECT coalesce(sum(actual),0)::bigint spent,
      coalesce(sum(ceiling) FILTER(WHERE status IN ('queued','running') AND actual IS NULL),0)::bigint held,
      coalesce(sum(ceiling) FILTER(WHERE ${unpriced}),0)::bigint unknown,
      coalesce(sum(coalesce(actual,ceiling)) FILTER(WHERE sandbox),0)::bigint test
    FROM "AiCall" c WHERE provider=${provider} AND (
      (actual IS NOT NULL AND coalesce(sent,"createdAt")>=${month})
      OR (actual IS NULL AND status IN ('queued','running')) OR ${unpriced})
      ${cutoff}`;
  if (!row) throw new Error();
  return { ...row, total: row.spent + row.held + row.unknown };
}
export function unavailable(p: AiProvider) {
  if (!p.sealed || p.removing) return 'Подключите провайдера.';
  if (p.paused) return 'Провайдер приостановлен.';
  if (p.issue) return p.issue;
  if (!p.single || !p.monthly || !p.sandbox) return 'Задайте все лимиты.';
  if (!p.synced || Date.now() - p.synced.getTime() > 86400000)
    return 'Обновите каталог.';
  if (!unlock(p.id, p.sealed)) return 'Проверьте серверный секрет.';
  return null;
}
export class AdmissionError extends Error {
  constructor(
    message: string,
    readonly reason: AiReason = 'AI_MODEL',
  ) {
    super(message);
  }
}
export function currentTariff(value: unknown) {
  const info = modelInfo.parse(value);
  return info.tariffVersion === 2
    ? info
    : { ...info, blocked: 'Обновите каталог для повторной проверки тарифа.' };
}
type Reservation = {
  retryOf?: string;
  promptKey?: string;
  id: string;
  modelId: string;
  sandbox: boolean;
  background: boolean;
  maxTokens: number;
  estimatedInput?: number;
  version: string;
  test?: Experiment;
  operationId?: string;
  parentId?: string;
  storyId?: string;
  chapterNumber?: number;
  testBook?: string;
  preparation?: boolean;
  route?: {
    config: Configuration;
    scenario: string;
    revision: number;
    promptVersion: number;
    consent: number;
  };
};
// Для пары текст/память вызывающий передаёт обе строки в одной транзакции.
// Отказ выбрасывается наружу, поэтому не остаётся половины резерва.
export async function reserve(tx: Tx, requests: Reservation[]) {
  await lock(tx);
  if ((await control(tx)).paused)
    throw new AdmissionError('Все генерации приостановлены.', 'AI_PAUSED');
  for (const r of requests) {
    const model = await tx.aiModel.findUnique({
      where: { id: r.modelId },
      include: { source: true },
    });
    if (!model?.available || !model.chosen)
      throw new AdmissionError('Выберите доступную модель.');
    const p = model.source,
      info = currentTariff(model.info);
    const issue = unavailable(p) ?? info.blocked;
    if (issue)
      throw new AdmissionError(issue, p.paused ? 'AI_PAUSED' : 'AI_MODEL');
    // Парная память пока содержит заглушку, а не сгенерированную главу.
    const estimatedInput = r.background
      ? r.estimatedInput
      : r.test
        ? assemble(r.test, info).input
        : r.version === sandboxVersion
          ? tokens(example) + 8
          : r.estimatedInput;
    const price = quote(p, info, r.maxTokens, estimatedInput);
    if (!price)
      throw new AdmissionError(
        'Нельзя ограничить стоимость или размер ответа.',
      );
    const { ceiling, policy } = price;
    const spent = await usage(tx, p.id);
    if (
      ceiling > p.single ||
      spent.total + ceiling > p.monthly ||
      (r.sandbox && spent.test + ceiling > p.sandbox) ||
      spent.total >= p.monthly ||
      (r.sandbox && spent.test >= p.sandbox)
    )
      throw new AdmissionError('Лимит не покрывает весь резерв запроса.');
    await tx.aiCall.create({
      data: {
        id: r.id,
        modelId: r.modelId,
        provider: p.id,
        currency: currency(p.id),
        sandbox: r.sandbox,
        background: r.background,
        operationId: r.operationId,
        parentId: r.parentId,
        storyId: r.storyId,
        chapterNumber: r.chapterNumber,
        testBook: r.testBook,
        preparation: r.preparation,
        test: r.test,
        snapshot: {
          retryOf: r.retryOf,
          settings:
            r.test || r.route
              ? settingsKey((r.test ?? r.route)!.config)
              : undefined,
          promptKey:
            r.promptKey ?? (r.route ? `v${r.route.promptVersion}` : undefined),
          ...(r.test
            ? { scenario: r.test.scenario, config: r.test.config }
            : {}),
          ...(r.route ? { route: r.route } : {}),
          ...policy,
          remote: model.remote,
          info,
          maxTokens: r.maxTokens,
          version: r.version,
          monthly: String(p.monthly),
          single: String(p.single),
          sandbox: String(p.sandbox),
        },
        ceiling,
        status: 'queued',
      },
    });
  }
}
export async function cancelQueued(
  tx: Tx,
  provider?: string,
  modelId?: string,
  error = 'Отменено до отправки: изменился допуск.',
) {
  await tx.aiCall.updateMany({
    where: {
      status: { in: ['queued', 'running'] },
      sent: null,
      provider,
      modelId,
    },
    data: {
      status: 'cancelled',
      ended: new Date(),
      error,
    },
  });
}
export async function cleanup(tx: Tx) {
  await tx.$executeRaw`UPDATE "AiProvider" p SET sealed=NULL,suffix=NULL,removing=false,balance=NULL,issue=NULL,synced=NULL
    WHERE removing AND NOT EXISTS(SELECT FROM "AiCall" WHERE provider=p.id AND status='running')`;
}
export const sandboxVersion = 'example-1';
export async function hasCapacity(
  tx: Tx,
  p: AiProvider,
  background: boolean,
  exclude?: string,
) {
  const active = await tx.aiCall.groupBy({
    by: ['background'],
    where: {
      provider: p.id,
      status: 'running',
      ...(exclude ? { id: { not: exclude } } : {}),
    },
    _count: true,
  });
  return (
    active.reduce((sum, row) => sum + row._count, 0) < p.parallel &&
    (!background ||
      (active.find((row) => row.background)?._count ?? 0) < p.background)
  );
}
async function sandboxMemoryAllowed(tx: Tx, parentId: string) {
  const memory = await tx.aiCall.findFirst({
    where: { parentId, sandbox: true, background: true },
    include: { model: { include: { source: true } } },
  });
  if (!memory) return true;
  const { model } = memory;
  const p = model.source;
  const snapshot = memory.snapshot as Prisma.JsonObject;
  const info = currentTariff(model.info);
  const spend = await usage(tx, p.id);
  return (
    memory.status === 'queued' &&
    model.available &&
    model.chosen &&
    !unavailable(p) &&
    !!dispatchPolicy(snapshot, p) &&
    !info.blocked &&
    snapshot.remote === model.remote &&
    JSON.stringify(modelInfo.parse(snapshot.info)) === JSON.stringify(info) &&
    memory.ceiling <= p.single &&
    spend.total <= p.monthly &&
    spend.test <= p.sandbox
  );
}
export async function claim(
  tx: Tx,
  id: string,
  author?: Experiment,
  permit?: Date,
) {
  await lock(tx);
  const call = await tx.aiCall.findUnique({
    where: { id },
    include: { model: { include: { source: true } } },
  });
  if (
    call?.status !== (permit ? 'running' : 'queued') ||
    call.sent ||
    (permit && call.deadline?.getTime() !== permit.getTime()) ||
    call.sandbox === !!author ||
    (call.background && !author && (!call.test || !call.chapterId))
  )
    return;
  const { model } = call,
    p = model.source;
  const secret = unlock(p.id, p.sealed);
  const snapshot = call.snapshot as Prisma.JsonObject;
  const info = currentTariff(model.info);
  const test = author ?? (call.test ? experiment.parse(call.test) : undefined);
  const request = test ? assemble(test, info) : null;
  const policy = dispatchPolicy(snapshot, p);
  const maxTokens = test?.config.maxTokens ?? exampleTokens;
  const price =
    policy &&
    quote(policy, info, maxTokens, request?.input ?? tokens(example) + 8);
  // В usage уже входит старый резерв. Пересчитываем его под блокировкой
  // при каждом допуске: между захватом и отправкой могла обновиться память.
  const delta = (price?.ceiling ?? call.ceiling) - call.ceiling;
  const preparationIssue =
    call.preparation && price
      ? await preparationBudget(tx, call, price.ceiling)
      : null;
  const spend = await usage(tx, p.id);
  if (
    (permit &&
      (permit.getTime() <= Date.now() ||
        !(await hasCapacity(tx, p, call.background, id)))) ||
    !secret ||
    (await control(tx)).paused ||
    unavailable(p) ||
    !model.available ||
    !model.chosen ||
    info.blocked ||
    (test
      ? snapshot.version !== (author ? 'author-2' : 'sandbox-2') ||
        test.config.model !== model.id ||
        !!request?.blocks.length ||
        !!request?.errors.length
      : snapshot.version !== sandboxVersion) ||
    snapshot.maxTokens !== (test?.config.maxTokens ?? exampleTokens) ||
    snapshot.remote !== model.remote ||
    JSON.stringify(modelInfo.parse(snapshot.info)) !== JSON.stringify(info) ||
    preparationIssue ||
    !price ||
    spend.total + delta > p.monthly ||
    (call.sandbox && spend.test + delta > p.sandbox) ||
    price.ceiling > p.single ||
    (call.sandbox &&
      !call.background &&
      !(await sandboxMemoryAllowed(tx, id))) ||
    (!author &&
      !(await tx.adminAction.findFirst({
        where: {
          requestKey: call.parentId ?? id,
          actor: { blockedAt: null, access: { role: 'owner' } },
        },
      })))
  ) {
    await tx.aiCall.updateMany({
      where: {
        OR: [
          { id },
          ...(call.sandbox && !call.background
            ? [
                {
                  parentId: id,
                  sandbox: true,
                  background: true,
                  status: 'queued',
                },
              ]
            : []),
        ],
      },
      data: {
        status: 'cancelled',
        ended: new Date(),
        error:
          preparationIssue ??
          'Отправка отменена. Проверьте права, тариф и лимиты.',
      },
    });
    return;
  }
  if (!permit && !(await hasCapacity(tx, p, call.background))) return;
  const sent = new Date(Date.now()),
    deadline =
      permit ?? new Date(sent.getTime() + (test?.config.timeout ?? 180) * 1000);
  await tx.aiCall.update({
    where: { id },
    data: {
      status: 'running',
      sent: permit ? sent : null,
      deadline,
      ceiling: price.ceiling,
      contextSize: request?.input,
      messages: call.sandbox ? request?.messages : undefined,
    },
  });
  // Только окончательный допуск выдаёт транспортные данные. После сбоя
  // первоначальный захват не позволяет начать запрос или получить слот снова.
  if (!permit) return { id, deadline, authorized: false as const };
  return {
    id,
    authorized: true as const,
    snapshot,
    secret,
    p,
    model,
    info: { ...info, ...price.rates },
    routing: { strategy: price.policy.strategy, markup: price.policy.markup },
    deadline,
    ceiling: price.ceiling,
    sandbox: call.sandbox,
    scenario: test?.scenario,
    messages: request?.messages ?? [{ role: 'user', content: example }],
    maxTokens,
    options: test?.config.options,
  };
}
export async function deliver(db: PrismaClient, id: string) {
  const job = await db.$transaction((tx) => claim(tx, id));
  if (!job) return;
  const ready = await db.$transaction((tx) =>
    claim(tx, id, undefined, job.deadline),
  );
  if (!ready?.authorized) return;
  const complete = await invoke(ready);
  try {
    await db.$transaction(async (tx) => recordTest(tx, id, await complete(tx)));
  } catch (error) {
    await db.$transaction(async (tx) => {
      await complete(tx, true);
    });
    throw error;
  }
}
export function expenseReference(call: {
  id: string;
  external: string | null;
  sealedExpense: string | null;
}) {
  if (call.sealedExpense !== null)
    return call.external === null
      ? unlock(`expense:${call.id}`, call.sealedExpense)
      : null;
  return call.external;
}
// Вызывается после записи факта под общей блокировкой (включая сверку).
export async function shouldPauseOverrun(tx: Tx, id: string) {
  const call = await tx.aiCall.findUniqueOrThrow({
    where: { id },
    include: { model: { include: { source: true } } },
  });
  const snapshot = call.snapshot as Prisma.JsonObject;
  const p = call.model.source;
  if (call.actual === null || call.actual <= call.ceiling) return false;
  if (
    snapshot.reserveMode !== 'standard' ||
    call.actual > p.single ||
    (typeof snapshot.single === 'string' &&
      call.actual > BigInt(snapshot.single))
  )
    return true;
  const spend = await usage(tx, p.id, call.sent ?? call.createdAt);
  if (
    spend.total > p.monthly ||
    (typeof snapshot.monthly === 'string' &&
      spend.total > BigInt(snapshot.monthly)) ||
    (call.sandbox &&
      (spend.test > p.sandbox ||
        (typeof snapshot.sandbox === 'string' &&
          spend.test > BigInt(snapshot.sandbox))))
  )
    return true;
  return call.preparation && !!(await preparationBudget(tx, call, call.actual));
}
async function preparationBudget(tx: Tx, call: AiCall, ceiling: bigint) {
  if (!call.storyId) return 'Книга недоступна.';
  const previous = await tx.aiCall.findMany({
    where: {
      storyId: call.storyId,
      preparation: true,
      status: { not: 'cancelled' },
      id: { not: call.id },
    },
  });
  return bookIssue(tx, { ...call, ceiling }, previous);
}
export async function invoke(
  job: Extract<Awaited<ReturnType<typeof claim>>, { authorized: true }>,
) {
  const { id, secret, p, model, info, deadline } = job;
  const remaining = deadline.getTime() - Date.now();
  const expired = async (tx: Tx) => {
    await lock(tx);
    await tx.aiCall.updateMany({
      where: {
        id,
        deadline,
        status: { in: ['running', 'unknown'] },
        actual: null,
      },
      data: {
        status: 'cancelled',
        sent: null,
        ended: new Date(),
        error: 'Срок истёк до отправки.',
      },
    });
    return null;
  };
  if (remaining <= 0) return expired;
  let outcome;
  try {
    outcome = await adapter(p.id, secret).generate(
      model.remote,
      info,
      job.messages,
      job.maxTokens,
      remaining,
      job.options,
      deadline,
      job.routing,
    );
  } catch (e) {
    if (e instanceof BeforeTransportTimeout) return expired;
    outcome = { actual: null, error: issueOf(e), result: null };
  }
  const received = new Date(Date.now());
  const response = outcome;
  if (response.result?.includes('\u0000')) {
    response.error = 'Недопустимый формат ответа.';
    response.result = null;
  }
  if (job.scenario === 'memory' && response.result && !response.error) {
    try {
      memoryFacts.parse(JSON.parse(response.result));
    } catch {
      response.error =
        'Нарушена схема памяти. Проверьте промпт и лимит ответа.';
      response.result = null;
    }
  }
  if (
    response.actual === null &&
    'external' in response &&
    response.external &&
    Date.now() + 3000 < deadline.getTime()
  ) {
    response.actual = await adapter(p.id, secret)
      .expense(response.external)
      .catch(() => null);
  }
  // После отката прикладной транзакции повторяем только фиксацию ответа.
  // Если COMMIT прошёл, условие running не позволит изменить результат.
  return async (tx: Tx, discarded = false) => {
    await lock(tx);
    const ended = new Date(Date.now());
    const late = ended >= deadline;
    const usable = !discarded && !late && !response.error && !!response.result;
    // Частичный текст доступен только в истории теста, никогда в книге или памяти.
    const partial =
      !discarded &&
      !late &&
      response.error === 'AI_TRUNCATED' &&
      job.scenario &&
      job.scenario !== 'memory';
    const unknown =
      !discarded && (late || (!usable && response.actual === null));
    const exceeded = response.actual !== null && response.actual > job.ceiling;
    const error = discarded
      ? (response.error ?? 'Результат не сохранён.')
      : late
        ? 'Таймаут'
        : exceeded && !response.error
          ? 'Расход превысил резерв'
          : response.error;
    const changed = await tx.aiCall.updateMany({
      where: { id, status: 'running' },
      data: {
        ...response,
        received,
        actual: response.actual,
        ended,
        status: usable ? 'succeeded' : unknown ? 'unknown' : 'failed',
        error:
          response.actual === null && !outputReason(error)
            ? `${error ?? 'Нет стоимости'}. Расход неизвестен, резерв сохранён. ${
                'external' in response &&
                response.external &&
                supportsExpense(response.external)
                  ? 'Ожидается сверка по ID.'
                  : 'Нет ID для сверки.'
              }`
            : error,
        snapshot:
          usable && job.scenario !== 'memory' && response.result
            ? {
                ...job.snapshot,
                words: wordCount(response.result),
                characters: response.result.length,
              }
            : undefined,
        result: job.sandbox && (usable || partial) ? response.result : null,
      },
    });
    // Ответ может прийти уже после возврата главы. Сверяем только расход.
    const pending = changed.count
      ? undefined
      : await lockUnpriced(tx, id, p.id);
    if (
      !changed.count &&
      (!pending || (discarded && pending.status !== 'unknown'))
    )
      return null;
    if (
      !changed.count &&
      response.actual === null &&
      'external' in response &&
      response.external
    ) {
      await tx.aiCall.updateMany({
        where: {
          id,
          provider: p.id,
          actual: null,
          external: null,
          sealedExpense: null,
        },
        data: {
          external: response.external,
          error:
            'Поздний ответ без стоимости. Расход неизвестен, резерв сохранён.',
        },
      });
    }
    let recorded = changed.count;
    if (!recorded && response.actual !== null) {
      if (
        !pending ||
        ((pending.external !== null || pending.sealedExpense !== null) &&
          (!('external' in response) ||
            !response.external ||
            expenseReference(pending) !== response.external))
      )
        return null;
      recorded = (
        await tx.aiCall.updateMany({
          where: {
            id,
            provider: p.id,
            actual: null,
            external: pending.external,
            sealedExpense: pending.sealedExpense,
          },
          data: {
            actual: response.actual,
            sealedExpense: null,
            external: null,
            error: 'Поздний ответ. Расход подтверждён.',
          },
        })
      ).count;
    }
    const pause = recorded && exceeded && (await shouldPauseOverrun(tx, id));
    if (recorded && (pause || error === invalid)) {
      await tx.aiProvider.updateMany({
        where: { id: p.id, ...(!pause ? { sealed: p.sealed } : {}) },
        data: {
          paused: true,
          issue: pause ? 'Расход превысил резерв' : error,
        },
      });
    }
    await cleanup(tx);
    return changed.count && usable ? response.result : null;
  };
}
export async function recover(db: PrismaClient) {
  await db.$transaction(async (tx) => {
    await lock(tx);
    await tx.aiCall.updateMany({
      where: {
        status: 'running',
        sent: null,
        OR: [{ sandbox: true }, { background: true }],
        deadline: { lte: new Date(Date.now()) },
      },
      data: {
        status: 'cancelled',
        ended: new Date(),
        error: 'Срок истёк до отправки.',
      },
    });
    await tx.aiCall.updateMany({
      where: {
        status: 'running',
        sent: { not: null },
        OR: [{ sandbox: true }, { background: true }],
        deadline: { lte: new Date(Date.now()) },
      },
      data: {
        status: 'unknown',
        error: 'Таймаут. Расход неизвестен, резерв сохранён.',
        ended: new Date(),
      },
    });
    await tx.aiCall.updateMany({
      where: { status: 'queued', expires: { lte: new Date(Date.now()) } },
      data: {
        status: 'cancelled',
        ended: new Date(Date.now()),
        error: 'Срок ожидания выбора истёк.',
      },
    });
    await tx.$executeRaw`UPDATE "AiCall" c SET status='cancelled',ended=now(),error='Текст не сохранён.' FROM "AiCall" p WHERE c.sandbox AND c.status='queued' AND c."parentId"=p.id AND p.status IN ('failed','cancelled','unknown')`;
    await cleanup(tx);
  });
  const waiting = await db.aiCall.findMany({
    where: {
      status: 'queued',
      sandbox: true,
      OR: [{ background: false }, { chapterId: { not: null } }],
    },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
    take: 32,
  });
  for (const { id } of waiting) void deliver(db, id).catch(() => undefined);
}
