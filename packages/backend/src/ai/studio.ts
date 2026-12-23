import { ConflictException, ForbiddenException } from '@nestjs/common';
import {
  example,
  exampleTokens,
  emptyData,
  defaults,
  type StudioCommand,
  type Experiment,
} from '@fanfy/api-contracts/admin';
import type { AiProvider, PrismaClient } from '../generated/prisma/client.js';
import { hashSecret } from '../accounts/session-secrets.js';
import { adapter, issueOf } from './providers.js';
import {
  AdmissionError,
  cancelQueued,
  cleanup,
  control,
  deliver,
  expenseReference,
  lock,
  lockUnpriced,
  shouldPauseOverrun,
  unavailable,
  unpriced,
  type Tx,
} from './calls.js';
import { configured, seal, unlock } from './vault.js';
import { units } from './money.js';
import { activate } from './first.js';
import { outputReason } from './diagnostics.js';
import { planTest, testDecision } from './test-stories.js';
import { edit } from './notebooks.js';

type Authorize = (tx: Tx) => Promise<{ id: string; owner: boolean }>;
type Command = StudioCommand['command'];
async function inspect(provider: string, key: string, checkOnly: boolean) {
  const api = adapter(provider, key);
  try {
    await api.verify();
  } catch (e) {
    return { issue: issueOf(e) };
  }
  const [balance, snapshot] = await Promise.all([
    api.balance().catch(() => null),
    checkOnly ? null : api.models().catch(() => null),
  ]);
  return {
    balance,
    models: snapshot?.models,
    skippedModels: snapshot?.skippedModels,
    issue:
      !checkOnly && !snapshot
        ? 'Каталог загружен не полностью. Повторите синхронизацию.'
        : null,
  };
}
type Inspection = Awaited<ReturnType<typeof inspect>>;
async function sync(tx: Tx, p: AiProvider, result: Inspection, key?: string) {
  if (result.models) {
    const models = JSON.stringify(result.models);
    await tx.$executeRaw`INSERT INTO "AiModel"(provider,remote,info)
      SELECT ${p.id},remote,info FROM jsonb_to_recordset(${models}::jsonb) AS x(remote text,info jsonb)
      ON CONFLICT(provider,remote) DO UPDATE SET info=excluded.info,available=true`;
    await tx.$executeRaw`UPDATE "AiModel" SET available=false WHERE provider=${p.id}
      AND remote NOT IN (SELECT value->>'remote' FROM jsonb_array_elements(${models}::jsonb))`;
  }
  await tx.aiProvider.update({
    where: { id: p.id },
    data: {
      checked: new Date(),
      issue: result.issue,
      balance: result.balance ?? null,
      synced: result.models ? new Date() : key ? null : undefined,
      ...(key ? { sealed: seal(p.id, key), suffix: key.slice(-4) } : {}),
    },
  });
}
async function change(tx: Tx, c: Command, id: string, result?: Inspection) {
  if (c.type === 'audience') {
    await tx.aiWork.upsert({
      where: { id: 'audience' },
      create: { id: 'audience', content: c.audience },
      update: { content: c.audience },
    });
    return;
  }
  if (c.type === 'settle') {
    const actual = units(c.actual);
    const row = await tx.aiCall.findUnique({
      where: { id: c.id },
      select: { provider: true, ceiling: true, ended: true, sent: true },
    });
    const current =
      row?.ended && row.sent
        ? await lockUnpriced(tx, c.id, row.provider)
        : null;
    if (actual === null || !row || !current)
      throw new AdmissionError('Запрос не требует сверки или ещё выполняется.');
    await tx.aiCall.update({
      where: { id: c.id },
      data: {
        actual,
        external: null,
        sealedExpense: null,
        checkedCost: new Date(),
        error: outputReason(current.error)
          ? current.error
          : current.status === 'succeeded'
            ? null
            : 'Расход подтверждён владельцем. Результат не применён.',
      },
    });
    if (actual > row.ceiling && (await shouldPauseOverrun(tx, c.id)))
      await tx.aiProvider.update({
        where: { id: row.provider },
        data: { paused: true, issue: 'Расход превысил резерв' },
      });
    return;
  }
  if (c.type === 'activate') return activate(tx, c.bookLimit);
  if (c.type === 'testDecision') return testDecision(tx, c);
  if (c.type === 'run') {
    const test: Experiment = c.test ?? {
      scenario: 'first_chapter',
      config: {
        ...defaults('first_chapter', c.model),
        maxTokens: exampleTokens,
      },
      prompt: { system: '', user: example },
      data: emptyData,
    };
    if (test.config.model !== c.model) throw new ConflictException();
    if (
      await tx.aiCall.count({
        where: {
          sandbox: true,
          expires: null,
          status: { in: ['queued', 'running'] },
        },
      })
    )
      throw new AdmissionError('Дождитесь завершения текущего теста.');
    return planTest(tx, c, test, id);
  }
  if (c.type === 'choose') {
    const model = await tx.aiModel.findUniqueOrThrow({
      where: { id: c.model },
      include: { source: true },
    });
    if (!c.chosen && model.scenarios.length)
      throw new AdmissionError('Сначала замените модель в сценариях.');
    if (
      c.chosen &&
      (!model.available || !model.source.sealed || model.source.removing)
    )
      throw new AdmissionError('Модель недоступна.');
    await tx.aiModel.update({
      where: { id: c.model },
      data: { chosen: c.chosen },
    });
    if (!c.chosen) await cancelQueued(tx, undefined, c.model);
    return;
  }
  if (c.type === 'pause' && !c.provider) {
    if (c.paused)
      await cancelQueued(tx, undefined, undefined, 'Генерация приостановлена.');
    return;
  }
  if (c.type !== 'pause' && !('provider' in c)) return edit(tx, c);
  const p = await tx.aiProvider.findUniqueOrThrow({
    where: { id: c.provider },
  });
  if (p.removing || (!p.sealed && c.type !== 'connect'))
    throw new ConflictException();
  const where = { id: p.id };
  if (c.type === 'limits') {
    const { parallel, background, strategy, markup, reserveMode } = c.limits;
    const monthly = units(c.limits.monthly),
      sandbox = units(c.limits.sandbox),
      single = units(c.limits.single);
    if (
      !monthly ||
      !single ||
      !sandbox ||
      sandbox > monthly ||
      single > monthly ||
      background > parallel
    )
      throw new AdmissionError('Проверьте подлимиты и параллелизм.');
    await tx.aiProvider.update({
      where,
      data: {
        monthly,
        single,
        sandbox,
        parallel,
        background,
        strategy,
        markup,
        reserveMode,
      },
    });
  } else if (c.type === 'pause') {
    const issue = unavailable({ ...p, paused: false });
    if (!c.paused && issue) throw new AdmissionError(issue);
    if (c.paused)
      await cancelQueued(tx, p.id, undefined, 'Генерация приостановлена.');
    await tx.aiProvider.update({ where, data: { paused: c.paused } });
  } else if (c.type === 'disconnect') {
    await cancelQueued(tx, p.id);
    await tx.aiProvider.update({ where, data: { removing: true } });
    await cleanup(tx);
  } else if (result) {
    if (c.type === 'connect') await cancelQueued(tx, p.id);
    await sync(tx, p, result, c.type === 'connect' ? c.key : undefined);
  } else throw new ConflictException();
}

export async function studioUpdate(
  db: PrismaClient,
  authorize: Authorize,
  body: StudioCommand,
) {
  const { requestKey, revision, command: c } = body;
  const safe =
    c.type === 'connect' ? { type: c.type, provider: c.provider } : c;
  const fingerprint = hashSecret(JSON.stringify({ revision, safe }));
  async function guard(tx: Tx) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(3102,2)`;
    const actor = await authorize(tx);
    if (!actor.owner) throw new ForbiddenException();
    // Авторские операции и отзыв согласия тоже берут блокировку аккаунта до AI.
    await lock(tx);
    const previous = await tx.adminAction.findUnique({ where: { requestKey } });
    if (previous) {
      if (previous.actorId !== actor.id || previous.fingerprint !== fingerprint)
        throw new ConflictException();
      return null;
    }
    const state = await control(tx);
    if (revision !== state.revision) throw new ConflictException();
    return { actorId: actor.id, paused: state.paused };
  }
  try {
    let result: Inspection | undefined;
    if (c.type === 'connect' || c.type === 'sync' || c.type === 'check') {
      const key = await db.$transaction(async (tx) => {
        if (!(await guard(tx))) return null;
        if (!configured())
          throw new AdmissionError('Настройте FNF_AI_MASTER_KEY на сервере.');
        const p = await tx.aiProvider.findUniqueOrThrow({
          where: { id: c.provider },
        });
        if (p.removing) throw new ConflictException();
        const value = c.type === 'connect' ? c.key : unlock(p.id, p.sealed);
        if (!value) throw new AdmissionError('Не удалось расшифровать ключ.');
        return value;
      });
      if (!key) return { requestKey };
      result = await inspect(c.provider, key, c.type === 'check');
      if (c.type === 'connect' && result.balance === undefined)
        return { requestKey, issue: result.issue };
    }
    const accepted = await db.$transaction(async (tx) => {
      const state = await guard(tx);
      if (!state) return false;
      await change(tx, c, requestKey, result);
      const paused =
        c.type === 'pause' && !c.provider ? c.paused : state.paused;
      const entry = await tx.aiRevision.create({
        data: {
          scope: 'studio',
          revision: revision + 1,
          payload: {
            paused,
            command:
              safe.type === 'settle'
                ? safe
                : safe.type === 'run'
                  ? { type: safe.type, model: safe.model }
                  : 'scenario' in safe
                    ? { type: safe.type, scenario: safe.scenario }
                    : 'id' in safe
                      ? { type: safe.type, id: safe.id }
                      : safe,
          },
        },
      });
      await tx.adminAction.create({
        data: {
          requestKey,
          actorId: state.actorId,
          targetId: entry.id,
          action: `studio.${c.type}`,
          difference:
            c.type === 'audience'
              ? {
                  owners: 'Только владельцы',
                  selected: 'Выбранные пользователи',
                  all: 'Все пользователи',
                }[c.audience]
              : undefined,
          revision: revision + 1,
          fingerprint,
        },
      });
      return true;
    });
    if (accepted && c.type === 'run')
      void deliver(db, requestKey).catch(() => {
        /* Повторно читаем состояние при восстановлении. */
      });
    return {
      requestKey,
      ...(accepted && result?.skippedModels
        ? { skippedModels: result.skippedModels }
        : {}),
      issue: c.type === 'connect' ? undefined : (result?.issue ?? undefined),
    };
  } catch (e) {
    if (e instanceof AdmissionError) return { requestKey, issue: e.message };
    throw e;
  }
}

// Фиксируем попытку до GET. При остановке процесса следующая возможна только
// после интервала. Платная операция никогда не переоткрывается.
async function reconcile(db: PrismaClient) {
  const jobs = await db.$transaction(async (tx) => {
    await lock(tx);
    const rows = await tx.$queryRaw<
      {
        id: string;
        provider: string;
        external: string | null;
        sealedExpense: string | null;
        sealed: string;
        ceiling: bigint;
        checks: number;
      }[]
    >`
      SELECT c.id,c.provider,c.external,c."sealedExpense",p.sealed,c.ceiling,c.checks FROM "AiCall" c
      JOIN "AiProvider" p ON p.id=c.provider
      WHERE ${unpriced}
      AND (c."sealedExpense" IS NOT NULL OR c.external ~ '^gen[-_][a-zA-Z0-9_-]{1,124}$')
      AND c.checks<3 AND p.sealed IS NOT NULL AND NOT p.removing
      AND coalesce(c."checkedCost",c.ended)<=clock_timestamp()-
        CASE c.checks WHEN 0 THEN interval '1 minute' WHEN 1 THEN interval '5 minutes' ELSE interval '1 hour' END
      ORDER BY coalesce(c."checkedCost",c.ended), c.id LIMIT 8`;
    const jobs = [];
    for (const row of rows) {
      const key = unlock(row.provider, row.sealed);
      const external = expenseReference(row);
      if (!key || !external) {
        // Вернуть в конец очереди без списания попытки: запроса к провайдеру не было.
        await tx.aiCall.update({
          where: { id: row.id },
          data: { checkedCost: new Date() },
        });
        continue;
      }
      const [attempt] = await tx.$queryRaw<
        { checkedCost: Date }[]
      >`UPDATE "AiCall" SET checks=checks+1,"checkedCost"=clock_timestamp() WHERE id=${row.id}::uuid RETURNING "checkedCost"`;
      jobs.push({
        ...row,
        key,
        reference: external,
        checkedCost: attempt!.checkedCost,
      });
    }
    return jobs;
  });
  for (const job of jobs) {
    const actual = await adapter(job.provider, job.key)
      .expense(job.reference)
      .catch(() => null);
    await db.$transaction(async (tx) => {
      await lock(tx);
      // Очистка могла зашифровать ссылку во время GET. Проверяем её смысл
      // и фиксируем именно прочитанную форму и попытку в условии записи.
      const current = await lockUnpriced(tx, job.id, job.provider);
      if (!current || expenseReference(current) !== job.reference) return;
      const changed = await tx.aiCall.updateMany({
        where: {
          id: job.id,
          provider: job.provider,
          checks: job.checks + 1,
          checkedCost: job.checkedCost,
          external: current.external,
          sealedExpense: current.sealedExpense,
          actual: null,
          status: current.status,
        },
        data: {
          actual,
          external: actual === null ? undefined : null,
          sealedExpense: actual === null ? undefined : null,
          error:
            current.status === 'failed' || outputReason(current.error)
              ? current.error
              : actual === null
                ? job.checks === 2
                  ? 'Три проверки истории завершены без подтверждения. Резерв сохранён.'
                  : `Проверка истории ${job.checks + 1} из 3: расход не подтверждён. Резерв сохранён.`
                : current.status === 'succeeded'
                  ? null
                  : 'Расход подтверждён по истории. Результат не применён.',
        },
      });
      if (
        changed.count &&
        actual !== null &&
        actual > job.ceiling &&
        (await shouldPauseOverrun(tx, job.id))
      )
        await tx.aiProvider.update({
          where: { id: job.provider },
          data: { paused: true, issue: 'Расход превысил резерв' },
        });
    });
  }
}
export async function maintain(db: PrismaClient) {
  await reconcile(db);
  // expires нужен для повторного резерва при позднем принятии кандидата.
  await db.$executeRaw`UPDATE "AiCall" c SET received=NULL,finish=NULL,deadline=NULL,
    external=CASE WHEN ${unpriced} THEN external END,
    "sealedExpense"=CASE WHEN actual IS NULL THEN "sealedExpense" END
    WHERE ended<=clock_timestamp()-interval '90 days' AND
      (received IS NOT NULL OR finish IS NOT NULL OR deadline IS NOT NULL
      OR (actual IS NOT NULL AND (external IS NOT NULL OR "sealedExpense" IS NOT NULL)))`;
  if (configured())
    await db.$transaction(async (tx) => {
      await lock(tx);
      const rows = await tx.$queryRaw<
        { id: string; external: string }[]
      >`SELECT id,external FROM "AiCall" c WHERE ${unpriced} AND external IS NOT NULL AND "sealedExpense" IS NULL AND ended<=clock_timestamp()-interval '90 days' ORDER BY ended LIMIT 100 FOR UPDATE`;
      for (const row of rows)
        await tx.aiCall.update({
          where: { id: row.id },
          data: {
            external: null,
            sealedExpense: seal(`expense:${row.id}`, row.external),
          },
        });
    });
  await db.$executeRaw`UPDATE "AiCall" SET result=NULL,test=NULL,messages=NULL WHERE sandbox AND NOT favorite AND ended<=clock_timestamp()-interval '90 days' AND (result IS NOT NULL OR test IS NOT NULL OR messages IS NOT NULL)`;
  const due = await db.aiProvider.findMany({
    where: {
      sealed: { not: null },
      removing: false,
      OR: [
        { checked: null },
        { checked: { lt: new Date(Date.now() - 86400000) } },
        {
          synced: { lt: new Date(Date.now() - 86400000) },
          checked: { lt: new Date(Date.now() - 3600000) },
        },
      ],
    },
  });
  for (const p of due) {
    const key = unlock(p.id, p.sealed);
    if (!key) continue;
    const result = await inspect(p.id, key, false);
    await db.$transaction(async (tx) => {
      await lock(tx);
      if (
        await tx.aiProvider.count({
          where: {
            id: p.id,
            checked: p.checked,
            sealed: p.sealed,
            removing: false,
          },
        })
      )
        await sync(tx, p, result);
    });
  }
}
