import { randomUUID } from 'node:crypto';
import {
  consentChange,
  recipientsSchema,
  storySnapshotSchema,
  continuationSnapshotSchema,
  rewriteSnapshotSchema,
  type CreationInput,
  type AiReason,
} from '@fanfy/api-contracts/authoring';
import {
  configuration,
  modelInfo,
  emptyData,
  assemble,
  includesChapter,
  firstMemoryIssue,
  memoryFacts,
  covered,
  scenario as scenarioSchema,
  type Configuration,
  type Scenario,
} from '@fanfy/api-contracts/admin';
import type {
  GenerationOperation,
  Story,
  Chapter,
  AiCall,
  PrismaClient,
} from '../generated/prisma/client.js';
import { AuthoringError } from '../authoring/authoring-error.js';
import {
  AdmissionError,
  claim,
  lock,
  reserve,
  invoke,
  control,
  usage,
  type Tx,
} from './calls.js';
import { resolvePrompt, validateModel } from './notebooks.js';
import { units } from './money.js';
import { bookIssue, dispatchPolicy, quote, routeQuote } from './reserve.js';
import {
  releaseCalls,
  releaseOperation,
} from '../authoring/release-operation.js';

async function active(tx: Tx, s: Scenario) {
  const row = await tx.aiRevision.findFirst({
    where: { scope: `route:${s}` },
    orderBy: { revision: 'desc' },
  });
  if (!row) return null;
  const config = configuration.parse(row.payload);
  const model = await tx.aiModel.findUniqueOrThrow({
    where: { id: config.model },
  });
  return {
    scenario: s,
    revision: row.revision,
    config,
    recipient: { provider: model.provider, model: model.remote },
  };
}
async function pair(tx: Tx, s: Scenario = 'first_chapter') {
  const first = await active(tx, 'first_chapter'),
    continuation = await active(tx, 'continuation'),
    rewrite = await active(tx, 'rewrite'),
    text =
      s === 'continuation' ? continuation : s === 'rewrite' ? rewrite : first,
    memory = await active(tx, 'memory');
  if (!first || !text || !memory) return null;
  return {
    text,
    memory,
    recipients: {
      text: first.recipient,
      memory: memory.recipient,
      continuation: continuation?.recipient,
      rewrite: rewrite?.recipient,
    },
  };
}
const matches = (a: unknown, b: unknown) =>
  JSON.stringify(recipientsSchema.parse(a)) === JSON.stringify(b);
export async function consent(
  tx: Tx,
  accountId: string,
  subject: string,
  required: boolean,
  body?: unknown,
) {
  await lock(tx);
  // После «Нового черновика» прежний ID сохраняется у исходной операции.
  const books = await tx.story.findMany({
    where: {
      accountId,
      operation: {
        accountId,
        draftId: subject,
        kind: 'first_chapter',
        status: 'succeeded',
      },
    },
    select: { id: true },
    take: 2,
  });
  if (books.length > 1) throw new AuthoringError('DRAFT_CONFLICT', 409);
  const transferred = books[0]?.id;
  subject = transferred ?? subject;
  const where = { id: subject, accountId };
  if (
    !(await tx.creationDraft.count({ where })) &&
    !(await tx.story.count({ where }))
  )
    throw new AuthoringError('RESOURCE_NOT_FOUND', 404);
  const recipients = (await pair(tx))?.recipients ?? null;
  let record = await tx.aiConsent.findUnique({ where: { subject } });
  if (record && record.accountId !== accountId)
    throw new AuthoringError('RESOURCE_NOT_FOUND', 404);
  if (body !== undefined) {
    const change = consentChange.parse(body);
    if (
      (transferred && change.granted) ||
      (!change.granted && !record) ||
      change.revision !== (record?.revision ?? 0) ||
      (change.granted &&
        (!recipients ||
          !change.recipients ||
          !matches(change.recipients, recipients)))
    )
      throw new AuthoringError('DRAFT_CONFLICT', 409);
    if ((change.granted && recipients) || record) {
      const data = {
        granted: change.granted,
        recipients: change.granted
          ? recipients!
          : recipientsSchema.parse(record?.recipients),
        revision: change.revision + 1,
      };
      record = await tx.aiConsent.upsert({
        where: { subject },
        create: { accountId, subject, ...data },
        update: data,
      });
    }
  }
  return {
    subject,
    processing: !!(await tx.aiCall.count({
      where: {
        storyId: subject,
        background: true,
        chapterId: { not: null },
        status: { in: ['running', 'queued'] },
      },
    })),
    required,
    recipients,
    revision: record?.revision ?? 0,
    granted: !!record?.granted && matches(record.recipients, recipients),
  };
}
function dataFor(input: CreationInput) {
  return {
    ...emptyData,
    title: input.title,
    language: input.language,
    fandom: input.fandom,
    world: input.world,
    characters: input.characters
      .map((c) => [c.name, c.description].filter(Boolean).join(': '))
      .join('\n'),
    tags: input.tags.join(', '),
  };
}
export async function activate(tx: Tx, bookLimit: string) {
  if ((await control(tx)).paused)
    throw new AdmissionError('Сначала снимите общую паузу.');
  for (const s of ['first_chapter', 'continuation', 'rewrite'] as const) {
    const routes = await pair(tx, s);
    if (!routes)
      throw new AdmissionError(
        'Опубликуйте промпты и активируйте настройки всех четырёх сценариев.',
      );
    const costs = new Map<string, bigint>();
    for (const { scenario, config } of [routes.text, routes.memory]) {
      const { prompt } = await resolvePrompt(tx, scenario, config);
      const { provider, info } = await validateModel(tx, config);
      const p = await tx.aiProvider.findUniqueOrThrow({
        where: { id: provider },
      });
      const route = { scenario, prompt, config };
      const price = routeQuote(p, info, route)?.ceiling;
      if (price === undefined)
        throw new AdmissionError('Обновите каталог и проверьте тарифы.');
      const sum = (costs.get(provider) ?? 0n) + price;
      costs.set(provider, sum);
      const remaining = p.monthly - (await usage(tx, provider)).total;
      if (
        price > p.single ||
        remaining <= 0n ||
        sum > remaining ||
        (scenario === 'memory' &&
          bookLimit !== '0' &&
          routeQuote(p, info, route, true)!.ceiling > units(bookLimit)! &&
          !(await tx.aiWork.count({ where: { id: 'activation' } })))
      )
        throw new AdmissionError(
          `Увеличьте лимит на запрос, месяц или подготовку книги: ${provider}.`,
        );
      if (scenario === 'memory') {
        const issue = firstMemoryIssue(prompt, config);
        if (issue) throw new AdmissionError(issue, 'AI_CONTEXT');
      }
    }
  }
  const data = {
    content: {
      bookLimit,
      provider: (await active(tx, 'memory'))!.recipient.provider,
    },
  };
  await tx.aiWork.upsert({
    where: { id: 'activation' },
    create: { id: 'activation', ...data },
    update: data,
  });
}
async function context(tx: Tx, op: GenerationOperation) {
  if (!op.targetStoryId)
    return {
      data: dataFor(storySnapshotSchema.parse(op.input)),
      missing: 0,
      legacy: false,
      memoryId: null,
    };
  const target =
    op.kind === 'rewrite'
      ? rewriteSnapshotSchema.parse(op.input)
      : continuationSnapshotSchema.parse(op.input);
  const number =
    'chapterNumber' in target ? target.chapterNumber : target.nextChapterNumber;
  const story = await tx.story.findUniqueOrThrow({
    where: { id: op.targetStoryId },
    select: {
      operation: { select: { external: true } },
      chapters: {
        where: { number: { lt: number } },
        orderBy: { number: 'desc' },
        take: 30,
      },
    },
  });
  const state = await latest(tx, op.targetStoryId, number);
  const missing = number - 1 - (state?.number ?? 0);
  return {
    missing,
    legacy:
      !story.operation.external &&
      missing > 0 &&
      !(await tx.aiCall.count({
        where: {
          storyId: op.targetStoryId,
          background: true,
          preparation: false,
          chapterId: { not: null },
        },
      })),
    memoryId: state?.id ?? null,
    data: {
      ...dataFor(target.storyInput),
      chapter_number: number,
      original_chapter: 'baseText' in target ? target.baseText : '',
      instructions: target.instructions,
      previous: story.chapters.reverse().map((c) => c.text),
      memory: state?.memory ?? {},
    },
  };
}
async function latest(
  tx: Tx,
  storyId: string,
  before: number,
): Promise<{
  id: string;
  number: number;
  memory: Record<string, string>;
} | null> {
  const [row] = await tx.$queryRaw<
    { number: number; id: string; facts: unknown }[]
  >`SELECT c.number,m.id,m.facts FROM "AiMemory" m JOIN "Chapter" c ON c.id=m."chapterId" AND c."textVersion"=m."textVersion" WHERE c."storyId"=${storyId}::uuid AND c.number<${before} ORDER BY c.number DESC LIMIT 1`;
  if (!row) return null;
  const parsed = memoryFacts.safeParse(row.facts);
  // Старый ответ мог превышать общий предел. Пропущенные главы попадут в проверку разрыва.
  if (!parsed.success) return latest(tx, storyId, row.number);
  return {
    id: row.id,
    number: row.number,
    memory: Object.fromEntries(
      Object.entries(parsed.data).map(([k, v]) => [k, v.join('\n')]),
    ),
  };
}
export async function planFirst(tx: Tx, op: GenerationOperation) {
  await lock(tx);
  const routes = await pair(tx, scenarioSchema.parse(op.kind)),
    grant = await tx.aiConsent.findUnique({
      where: { subject: op.targetStoryId ?? op.draftId },
    });
  if (
    !routes ||
    !grant?.granted ||
    grant.accountId !== op.accountId ||
    !matches(grant.recipients, routes.recipients)
  )
    throw new AuthoringError(routes ? 'AI_CONSENT' : 'AI_MODEL', 403);
  const requests = [];
  const ctx = await context(tx, op);
  for (const entry of [routes.text, routes.memory]) {
    const { config, scenario, revision } = entry,
      background = scenario === 'memory';
    const { version, prompt } = await resolvePrompt(tx, scenario, config);
    const { info } = await validateModel(tx, config);
    const check = assemble(
      {
        scenario,
        config,
        prompt,
        data: {
          ...ctx.data,
          ...(background
            ? {
                previous:
                  ctx.missing && !ctx.legacy
                    ? ctx.data.previous.slice(-ctx.missing)
                    : [],
              }
            : {}),
          new_chapter: 'Глава',
        },
      },
      info,
    );
    if (
      check.errors.length ||
      check.blocks.length ||
      (background && !includesChapter(check)) ||
      (!ctx.legacy && !covered(check, ctx.missing, config)) ||
      (background &&
        check.input + routes.text.config.maxTokens + config.maxTokens >
          info.context)
    )
      throw new AdmissionError('Проверьте контекст и шаблон.', 'AI_CONTEXT');
    requests.push({
      id: background ? randomUUID() : op.id,
      operationId: op.id,
      storyId: op.targetStoryId ?? undefined,
      chapterNumber: ctx.data.chapter_number,
      modelId: config.model,
      sandbox: false,
      background,
      estimatedInput: background ? undefined : check.input,
      maxTokens: config.maxTokens,
      version: 'author-2',
      route: {
        scenario,
        revision,
        config,
        promptVersion: version,
        consent: grant.revision,
      },
    });
  }
  await reserve(tx, requests);
}
export async function claimFirst(
  tx: Tx,
  op: GenerationOperation,
  permit?: Date,
) {
  await lock(tx);
  const calls = await tx.aiCall.findMany({
    where: { operationId: op.id },
    orderBy: { background: 'asc' },
  });
  const [text, memory] = calls;
  if (!text) return null;
  async function decline(aiReason: AiReason) {
    await tx.generationOperation.update({
      where: { id: op.id },
      data: { aiReason },
    });
    return 'cancel' as const;
  }
  if (
    !memory ||
    text.status !== (permit ? 'running' : 'queued') ||
    memory.status !== 'queued'
  )
    return 'cancel';
  if (permit) {
    if (
      op.status !== 'running' ||
      op.leaseUntil?.getTime() !== permit.getTime() ||
      permit.getTime() <= Date.now() ||
      op.redacted
    )
      return 'cancel';
    if (op.targetStoryId) {
      const target =
        op.kind === 'rewrite'
          ? rewriteSnapshotSchema.parse(op.input)
          : continuationSnapshotSchema.parse(op.input);
      const story = await tx.story.findFirst({
        where: {
          id: op.targetStoryId,
          accountId: op.accountId,
          revision: target.expectedStoryRevision,
        },
        include: { chapters: { orderBy: { number: 'desc' }, take: 1 } },
      });
      if (
        story?.chapters[0]?.id !== target.baseChapterId ||
        ('baseText' in target && story.chapters[0]?.text !== target.baseText)
      )
        return 'cancel';
    } else if (
      !(await tx.creationDraft.count({
        where: {
          id: op.draftId,
          accountId: op.accountId,
          operationId: op.id,
          revision: op.draftRevision,
        },
      }))
    )
      return 'cancel';
  }
  const grant = await tx.aiConsent.findUnique({
    where: { subject: op.targetStoryId ?? op.draftId },
  });
  const s = scenarioSchema.parse(op.kind);
  const routes = await pair(tx, s);
  if (
    !grant?.granted ||
    grant.accountId !== op.accountId ||
    !routes ||
    !matches(grant.recipients, routes.recipients)
  )
    return decline('AI_CONSENT');
  if (
    (await control(tx)).paused ||
    (await tx.aiProvider.count({
      where: { id: { in: calls.map((c) => c.provider) }, paused: true },
    }))
  )
    return decline('AI_PAUSED');
  const recipients = recipientsSchema.parse(grant.recipients);
  const memorySnapshot = memory.snapshot as {
    info: unknown;
    route: { config: unknown };
  };
  try {
    const config = configuration.parse(memorySnapshot.route.config);
    const { info } = await validateModel(tx, config);
    const provider = await tx.aiProvider.findUniqueOrThrow({
      where: { id: memory.provider },
    });
    if (
      JSON.stringify(info) !==
        JSON.stringify(modelInfo.parse(memorySnapshot.info)) ||
      !dispatchPolicy(memorySnapshot, provider) ||
      memory.ceiling > provider.single ||
      (await usage(tx, provider.id)).total > provider.monthly
    )
      return 'cancel';
  } catch (error) {
    if (error instanceof AdmissionError) return decline(error.reason);
    throw error;
  }
  for (const call of calls) {
    const target = call.background ? recipients.memory : routes.text.recipient;
    const snapshot = call.snapshot as {
      remote: string;
      route: { consent: number };
    };
    if (
      snapshot.route.consent !== grant.revision ||
      target.provider !== call.provider ||
      target.model !== snapshot.remote
    )
      return decline('AI_CONSENT');
  }
  const { route } = text.snapshot as {
    route: { config: unknown; promptVersion: number };
  };
  const config = configuration.parse(route.config);
  const { prompt } = await resolvePrompt(tx, s, {
    ...config,
    pin: route.promptVersion,
  });
  const ctx = await context(tx, op);
  if (ctx.legacy && op.targetStoryId) {
    if (permit) return 'cancel';
    try {
      return await prepare(
        tx,
        op.targetStoryId,
        ctx.data.chapter_number - ctx.missing,
        memory,
      );
    } catch (e) {
      if (e instanceof AdmissionError) return decline(e.reason);
      throw e;
    }
  }
  const test = {
    config,
    prompt,
    scenario: s,
    data: ctx.data,
  };
  const check = assemble(test);
  if (check.blocks.length || !covered(check, ctx.missing, config))
    return decline('AI_CONTEXT');
  await tx.aiCall.update({
    where: { id: text.id },
    data: { memoryId: ctx.memoryId },
  });
  const job = await claim(tx, text.id, test, permit);
  if (job) return job;
  return (await tx.aiCall.count({ where: { id: text.id, status: 'queued' } }))
    ? 'wait'
    : 'cancel';
}
export async function handoff(
  tx: Tx,
  op: GenerationOperation,
  storyId: string,
) {
  const chapter = await tx.chapter.findFirstOrThrow({
    where: { storyId },
    orderBy: { number: 'desc' },
  });
  if (!op.targetStoryId)
    await tx.aiConsent.updateMany({
      where: { subject: op.draftId, accountId: op.accountId },
      data: { subject: storyId },
    });
  await lock(tx);
  await tx.aiCall.updateMany({
    where: { operationId: op.id },
    data: { storyId },
  });
  await tx.aiCall.updateMany({
    where: { operationId: op.id, background: true, status: 'queued' },
    data:
      op.kind === 'rewrite'
        ? { expires: new Date(Date.now() + 86400000) }
        : { chapterId: chapter.id, textVersion: chapter.textVersion },
  });
}

type Snapshot = {
  remote: string;
  route: {
    scenario: string;
    config: Configuration;
    revision: number;
    promptVersion: number;
    consent: number;
  };
};
async function memoryTest(
  tx: Tx,
  story: Story,
  chapter: Chapter,
  route: Snapshot['route'],
  state: Awaited<ReturnType<typeof latest>>,
  missing: number,
) {
  const config = configuration.parse(route.config);
  const { prompt } = await resolvePrompt(tx, 'memory', {
    ...config,
    pin: route.promptVersion,
  });
  return {
    scenario: 'memory' as const,
    config,
    prompt,
    data: {
      ...dataFor(storySnapshotSchema.parse(story.input)),
      chapter_number: chapter.number,
      previous: missing
        ? (
            await tx.chapter.findMany({
              where: {
                storyId: story.id,
                number: { gt: state?.number ?? 0, lt: chapter.number },
              },
              orderBy: { number: 'asc' },
              select: { text: true },
            })
          ).map((c) => c.text)
        : [],
      new_chapter: chapter.text,
      memory: state?.memory ?? {},
    },
  };
}
async function prepare(
  tx: Tx,
  storyId: string,
  number: number,
  memory: AiCall,
) {
  const chapter = await tx.chapter.findUniqueOrThrow({
    where: { storyId_number: { storyId, number } },
  });
  const previous = await tx.aiCall.findMany({
    where: { storyId, preparation: true, status: { not: 'cancelled' } },
  });
  const step = previous.find(
    (c) => c.chapterId === chapter.id && c.textVersion === chapter.textVersion,
  );
  if (step)
    return step.status === 'queued' || step.status === 'running'
      ? ('wait' as const)
      : ('cancel' as const);
  if (
    await tx.aiCall.count({
      where: {
        parentId: memory.operationId!,
        preparation: true,
        status: 'cancelled',
        chapterId: chapter.id,
      },
    })
  )
    return 'cancel' as const;
  const { route } = memory.snapshot as unknown as Snapshot;
  const story = await tx.story.findUniqueOrThrow({ where: { id: storyId } });
  const state = await latest(tx, storyId, number);
  const test = await memoryTest(tx, story, chapter, route, state, 0);
  const { info } = await validateModel(tx, test.config);
  const p = await tx.aiProvider.findUniqueOrThrow({
    where: { id: memory.provider },
  });
  const estimatedInput = assemble(test, info).input;
  const price = quote(p, info, test.config.maxTokens, estimatedInput);
  if (!price) throw new AdmissionError('Обновите каталог и проверьте тарифы.');
  const issue = await bookIssue(
    tx,
    { ...memory, ceiling: price.ceiling },
    previous,
  );
  if (issue) {
    await tx.aiCall.update({
      where: { id: memory.id },
      data: { status: 'cancelled', error: issue, ended: new Date() },
    });
    return 'cancel' as const;
  }
  const id = randomUUID();
  await reserve(tx, [
    {
      id,
      storyId,
      chapterNumber: number,
      preparation: true,
      estimatedInput,
      parentId: memory.operationId!,
      sandbox: false,
      background: true,
      version: 'author-2',
      modelId: memory.modelId,
      maxTokens: route.config.maxTokens,
      route,
    },
  ]);
  await tx.aiCall.update({
    where: { id },
    data: { chapterId: chapter.id, textVersion: chapter.textVersion },
  });
  return 'wait' as const;
}

export async function decideMemory(
  tx: Tx,
  operationId: string,
  chapterId: string,
  accept: boolean,
) {
  await lock(tx);
  if (!accept) return releaseCalls(tx, operationId);
  const chapter = await tx.chapter.findUniqueOrThrow({
    where: { id: chapterId },
  });
  await tx.aiCall.updateMany({
    where: { chapterId, status: 'queued', background: true },
    data: { status: 'cancelled', ended: new Date(), error: 'Глава заменена.' },
  });
  const where = { operationId_background: { operationId, background: true } };
  const call = await tx.aiCall.findUnique({ where });
  if (!call) return;
  const target = { chapterId, textVersion: chapter.textVersion, expires: null };
  if (
    call.status === 'queued' &&
    call.expires &&
    call.expires.getTime() > Date.now()
  ) {
    await tx.aiCall.update({ where, data: target });
    return;
  }
  // После истечения срока заново проверяем бюджет. Уже отправленный запрос никогда не возобновляем.
  if (!call.expires || call.sent || call.expires.getTime() > Date.now()) return;
  await tx.aiCall.update({
    where,
    data: {
      status: 'cancelled',
      ended: new Date(),
      operationId: null,
      parentId: operationId,
    },
  });
  const id = randomUUID(),
    { route } = call.snapshot as unknown as Snapshot;
  try {
    await reserve(tx, [
      {
        id,
        operationId,
        storyId: chapter.storyId,
        chapterNumber: chapter.number,
        sandbox: false,
        background: true,
        version: 'author-2',
        modelId: call.modelId,
        maxTokens: route.config.maxTokens,
        route,
      },
    ]);
    await tx.aiCall.update({ where: { id }, data: target });
  } catch (e) {
    if (!(e instanceof AdmissionError)) throw e;
  }
}
async function claimMemory(tx: Tx, id: string, permit?: Date) {
  const initial = await tx.aiCall.findUnique({ where: { id } });
  if (
    !initial?.storyId ||
    !initial.chapterId ||
    initial.sandbox ||
    !initial.background
  )
    return;
  const owner = await tx.story.findUnique({ where: { id: initial.storyId } });
  if (owner)
    await tx.$queryRaw`SELECT id FROM "Account" WHERE id=${owner.accountId}::uuid FOR UPDATE`;
  await lock(tx);
  const story =
    owner &&
    (await tx.story.findFirst({
      where: { id: initial.storyId, accountId: owner.accountId },
    }));
  const call = await tx.aiCall.findUniqueOrThrow({ where: { id } });
  if (
    call.status !== (permit ? 'running' : 'queued') ||
    call.sent ||
    (permit && call.deadline?.getTime() !== permit.getTime())
  )
    return;
  const cancel = async (error: string) => {
    await tx.aiCall.update({
      where: { id },
      data: { status: 'cancelled', ended: new Date(), error },
    });
    if (call.preparation && call.parentId && owner)
      await releaseOperation(
        tx,
        call.parentId,
        owner.accountId,
        'GENERATION_FAILED',
      );
    return undefined;
  };
  const chapter = await tx.chapter.findUnique({
    where: { id: initial.chapterId },
  });
  if (
    (await control(tx)).paused ||
    (await tx.aiProvider.count({ where: { id: call.provider, paused: true } }))
  )
    return cancel('Генерация приостановлена.');
  if (
    !story ||
    call.storyId !== story.id ||
    call.chapterId !== initial.chapterId ||
    chapter?.storyId !== story.id ||
    chapter.textVersion !== call.textVersion ||
    !(await tx.account.count({
      where: { id: story.accountId, blockedAt: null, deletedAt: null },
    }))
  )
    return cancel('Книга или версия недоступна.');
  if (
    call.preparation &&
    (!call.parentId ||
      !(await tx.aiCall.count({
        where: { id: call.parentId, status: 'queued', storyId: story.id },
      })) ||
      !(await tx.generationOperation.count({
        where: {
          id: call.parentId,
          accountId: story.accountId,
          status: 'queued',
          targetStoryId: story.id,
          external: true,
          redacted: false,
        },
      })))
  )
    return cancel('Подготовка остановлена.');
  const grant = await tx.aiConsent.findUnique({ where: { subject: story.id } });
  const { route, remote } = call.snapshot as unknown as Snapshot;
  const routes = await pair(tx);
  if (
    !grant?.granted ||
    grant.accountId !== story.accountId ||
    grant.revision !== route.consent ||
    !routes ||
    !matches(grant.recipients, routes.recipients) ||
    routes.memory.recipient.model !== remote ||
    routes.memory.recipient.provider !== call.provider
  )
    return cancel('Требуется актуальное согласие.');
  const state = await latest(tx, story.id, chapter.number);
  const missing = chapter.number - 1 - (state?.number ?? 0);
  if (missing) {
    if (
      await tx.aiCall.count({
        where: {
          storyId: story.id,
          chapterNumber: { gt: state?.number ?? 0, lt: chapter.number },
          background: true,
          chapterId: { not: null },
          status: { in: ['running', 'queued'] },
        },
      })
    )
      return;
    if (call.preparation || missing > 30)
      return cancel('Нет предыдущей версии памяти.');
  }
  const test = await memoryTest(tx, story, chapter, route, state, missing);
  const { config } = test;
  const check = assemble(
    test,
    modelInfo.parse((call.snapshot as { info: unknown }).info),
  );
  if (
    check.blocks.length ||
    test.data.previous.length !== missing ||
    !covered(check, missing, config) ||
    !includesChapter(check)
  )
    return cancel('Проверьте контекст и переменную новой главы.');
  await tx.aiCall.update({
    where: { id },
    data: { memoryId: state?.id ?? null },
  });
  const job = await claim(tx, id, test, permit);
  if (
    !job &&
    call.preparation &&
    call.parentId &&
    (await tx.aiCall.count({ where: { id, status: 'cancelled' } }))
  )
    await releaseOperation(
      tx,
      call.parentId,
      story.accountId,
      'GENERATION_FAILED',
    );
  return (
    job && {
      ...job,
      preparing: call.preparation ? call.parentId : null,
      accountId: story.accountId,
    }
  );
}
export async function processMemory(db: PrismaClient, id: string) {
  const job = await db.$transaction((tx) => claimMemory(tx, id));
  if (!job) return;
  const ready = await db.$transaction((tx) =>
    claimMemory(tx, id, job.deadline),
  );
  if (!ready?.authorized) return;
  const settle = await invoke(ready);
  const save = async (tx: Tx, discarded = false) => {
    if (ready.preparing)
      await tx.$queryRaw`SELECT id FROM "Account" WHERE id=${ready.accountId}::uuid FOR UPDATE`;
    if (discarded) {
      await lock(tx);
      // Потеря подтверждения COMMIT не должна отменять уже завершённую подготовку.
      if (!(await tx.aiCall.count({ where: { id, status: 'running' } }))) {
        await settle(tx, true);
        return;
      }
    }
    const result = await settle(tx, discarded);
    if (!result) {
      if (ready.preparing)
        await releaseOperation(
          tx,
          ready.preparing,
          ready.accountId,
          'GENERATION_FAILED',
        );
      return;
    }
    const call = await tx.aiCall.findUniqueOrThrow({ where: { id } });
    const chapter = await tx.chapter.findFirst({
      where: {
        id: call.chapterId!,
        textVersion: call.textVersion!,
        story: { account: { deletedAt: null, blockedAt: null } },
      },
    });
    if (
      !chapter ||
      (await latest(tx, chapter.storyId, chapter.number))?.id !==
        (call.memoryId ?? undefined)
    ) {
      await tx.aiCall.update({
        where: { id },
        data: { status: 'failed', error: 'Версия главы устарела.' },
      });
      if (ready.preparing)
        await releaseOperation(
          tx,
          ready.preparing,
          ready.accountId,
          'GENERATION_FAILED',
        );
      return;
    }
    await tx.aiMemory.create({
      data: {
        id,
        chapterId: chapter.id,
        textVersion: chapter.textVersion,
        facts: memoryFacts.parse(JSON.parse(result)),
      },
    });
  };
  try {
    await db.$transaction((tx) => save(tx));
  } catch (error) {
    await db.$transaction((tx) => save(tx, true));
    throw error;
  }
}
export async function recoverMemory(db: PrismaClient) {
  const calls = await db.aiCall.findMany({
    where: {
      sandbox: false,
      background: true,
      status: 'queued',
      chapterId: { not: null },
    },
    orderBy: [{ chapterNumber: 'asc' }, { createdAt: 'asc' }],
    select: { id: true },
    take: 32,
  });
  for (const { id } of calls) void processMemory(db, id).catch(() => undefined);
}
