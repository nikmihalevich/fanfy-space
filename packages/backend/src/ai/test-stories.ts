import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  assemble,
  promptKey,
  publication,
  configuration,
  experiment,
  memoryFacts,
  memoryInput,
  includesChapter,
  covered,
  missingChapters,
  testStep,
  testStory,
  type TestStory,
  type Experiment,
  type StudioCommand,
} from '@fanfy/api-contracts/admin';
import { AdmissionError, reserve, type Tx } from './calls.js';
import { resolvePrompt, validateExperiment } from './notebooks.js';

async function load(tx: Tx, id: string) {
  const row = await tx.aiWork.findUnique({ where: { id: `test:${id}` } });
  if (!row) throw new AdmissionError('Откройте актуальную тестовую книгу.');
  const parsed = testStory.safeParse(row.content);
  if (!parsed.success || parsed.data.id !== id)
    throw new AdmissionError(
      'Книга повреждена. История тестов доступна отдельно.',
    );
  return parsed.data;
}
function candidateDigest(book: string, id: string, text: string) {
  return createHash('sha256')
    .update(JSON.stringify([book, id, text]))
    .digest('hex');
}
async function save(tx: Tx, content: TestStory) {
  content = testStory.parse({ ...content, revision: randomUUID() });
  const id = `test:${content.id}`;
  await tx.aiWork.upsert({
    where: { id },
    create: { id, content },
    update: { content },
  });
}
type Command = StudioCommand['command'];
export function testRevision(id: string, revision: unknown) {
  return testStory.shape.revision.safeParse(revision).data ?? id;
}
export async function planTest(
  tx: Tx,
  c: Extract<Command, { type: 'run' }>,
  input: Experiment,
  id: string,
) {
  const book = c.book ? await load(tx, c.book) : null;
  if (
    c.step &&
    (!book || c.test || c.step.revision !== (book.revision ?? book.id))
  )
    throw new AdmissionError('Версия книги изменилась. Откройте шаг заново.');
  const test =
    book && c.step
      ? experiment.parse({
          scenario: c.step.scenario,
          prompt: c.step.prompt,
          config: c.step.config,
          data: testStep(book, c.step.scenario, c.step.instructions),
        })
      : input;
  if (test.config.model !== c.model)
    throw new AdmissionError('Проверьте выбранную модель.');
  await validateExperiment(tx, test);
  const last = book?.chapters.at(-1),
    s = test.scenario;
  const testBook = book?.id ?? (s === 'first_chapter' ? id : undefined);
  let missing = 0;
  if (book) {
    if (
      !last ||
      last.id !== c.last ||
      book.candidate ||
      s === 'first_chapter' ||
      !isDeepStrictEqual(testStep(book, s, test.data.instructions), test.data)
    )
      throw new AdmissionError(
        'Контекст изменён. Откройте шаг заново или завершите выбор кандидата.',
      );
    if (s === 'memory' && last.memory)
      throw new AdmissionError('Память этой главы уже обновлена.');
    missing = missingChapters(book, s);
    if (!covered(assemble(test), missing, test.config))
      throw new AdmissionError(
        'Включите последнюю память и все пропущенные главы целиком, без повторов.',
      );
    // Снимку достаточно фактически используемого окна и пропусков для памяти.
    test.data.previous = test.data.previous.slice(
      -Math.max(1, test.config.chapters, missing),
    );
  }
  if (c.retryOf) {
    const source = await tx.aiCall.findFirst({
      where: {
        id: c.retryOf,
        sandbox: true,
        modelId: c.model,
        status: { in: ['failed', 'succeeded'] },
        OR: [
          { favorite: true },
          { ended: { gt: new Date(Date.now() - 90 * 86400000) } },
        ],
      },
      select: { test: true },
    });
    const original = experiment.safeParse(source?.test);
    if (
      book ||
      c.cycle ||
      !original.success ||
      !isDeepStrictEqual(
        {
          ...original.data,
          config: { ...original.data.config, maxTokens: test.config.maxTokens },
        },
        test,
      )
    )
      throw new AdmissionError('Откройте исходный тест заново.');
  }
  const pub = await tx.aiRevision.findFirst({
    where: { scope: `prompt:${s}`, revision: test.config.pin ?? undefined },
    orderBy: { revision: 'desc' },
  });
  const request = {
    retryOf: c.retryOf,
    promptKey: promptKey(test, {
      publications: pub
        ? [
            {
              ...publication.parse(pub.payload),
              date: pub.createdAt.toISOString(),
              version: pub.revision,
            },
          ]
        : [],
    }),
    id,
    modelId: c.model,
    sandbox: true,
    background: false,
    maxTokens: test.config.maxTokens,
    version: 'sandbox-2',
    test,
    testBook,
    chapterNumber: s === 'first_chapter' ? 1 : test.data.chapter_number,
  };
  if (!c.cycle || s === 'memory') return reserve(tx, [request]);
  if (!testBook)
    throw new AdmissionError('Начните тестовую книгу с первой главы.');
  const active = await tx.aiRevision.findFirst({
    where: { scope: 'route:memory' },
    orderBy: { revision: 'desc' },
  });
  if (!active) throw new AdmissionError('Активируйте сценарий памяти.');
  const config = configuration.parse(active.payload),
    { prompt, version } = await resolvePrompt(tx, 'memory', config);
  const memory = {
    scenario: 'memory' as const,
    config,
    prompt,
    data: memoryInput(test, missing),
  };
  await validateExperiment(tx, memory);
  const preview = assemble(memory);
  if (!covered(preview, missing, config) || !includesChapter(preview))
    throw new AdmissionError('Проверьте лимиты глав и промпт памяти.');
  await reserve(tx, [
    request,
    {
      ...request,
      id: randomUUID(),
      parentId: id,
      background: true,
      modelId: config.model,
      maxTokens: config.maxTokens,
      test: memory,
      route: {
        scenario: 'memory',
        revision: active.revision,
        promptVersion: version,
        config,
        consent: 0,
      },
    },
  ]);
}
async function enable(tx: Tx, id: string, text: string) {
  const call = await tx.aiCall.findFirst({
    where: { parentId: id, sandbox: true, status: 'queued' },
  });
  if (!call) return;
  if (call.expires && call.expires.getTime() <= Date.now())
    return cancel(tx, id);
  const test = experiment.parse(call.test);
  const parsed = experiment.safeParse({
    ...test,
    data: { ...test.data, new_chapter: text },
  });
  if (!parsed.success) return cancel(tx, id);
  await tx.aiCall.update({
    where: { id: call.id },
    data: { test: parsed.data, chapterId: id, expires: null },
  });
}
async function cancel(tx: Tx, parentId: string, testBook?: string) {
  await tx.aiCall.updateMany({
    where: { parentId, testBook, sandbox: true, status: 'queued' },
    data: {
      status: 'cancelled',
      ended: new Date(),
      error: 'Обновление не требуется.',
    },
  });
}
export async function recordTest(tx: Tx, id: string, result: string | null) {
  const call = await tx.aiCall.findUniqueOrThrow({ where: { id } });
  if (!call.testBook || !result) return cancel(tx, id);
  const { scenario, data } = experiment.parse(call.test);
  const story: TestStory =
    scenario === 'first_chapter'
      ? {
          id: call.testBook,
          data: {
            ...data,
            chapter_number: 1,
            previous: [],
            memory: {},
            original_chapter: '',
            new_chapter: '',
            instructions: '',
          },
          chapters: [],
        }
      : await load(tx, call.testBook);
  if (scenario === 'memory') {
    const facts = memoryFacts.parse(JSON.parse(result));
    story.chapters.at(-1)!.memory = Object.fromEntries(
      Object.entries(facts).map(([k, v]) => [k, v.join('\n')]),
    );
  } else if (scenario === 'rewrite') {
    story.candidate = { id, text: result };
    // Свидетельство живёт до решения, независимо от удаления истории теста.
    await tx.aiWork.create({
      data: {
        id: `candidate:${story.id}`,
        content: candidateDigest(story.id, id, result),
      },
    });
    await tx.aiCall.updateMany({
      where: { parentId: id, status: 'queued' },
      data: { expires: new Date(Date.now() + 86400000) },
    });
  } else {
    story.chapters.push({ id, text: result });
    await enable(tx, id, result);
  }
  await save(tx, story);
}
export async function testDecision(
  tx: Tx,
  c: Extract<Command, { type: 'testDecision' }>,
) {
  const [book] = await tx.$queryRaw<{ revision: string | null }[]>`
    SELECT content->>'revision' revision FROM "AiWork"
    WHERE id=${`test:${c.id}`} FOR UPDATE`;
  if (!book || testRevision(c.id, book.revision) !== c.revision)
    throw new AdmissionError(
      'Книга изменилась или удалена. Обновите данные и проверьте книгу перед решением.',
    );
  if (
    await tx.aiCall.count({
      where: {
        ...(c.choice === 'accept' ? { sandbox: true } : { testBook: c.id }),
        status: { in: ['running', 'queued'] },
        expires: null,
      },
    })
  )
    throw new AdmissionError('Дождитесь завершения теста.');
  if (c.choice === 'remove') {
    await tx.aiCall.updateMany({
      where: { testBook: c.id, sandbox: true, status: 'queued' },
      data: { status: 'cancelled', ended: new Date(), error: 'Книга удалена.' },
    });
    await tx.aiWork.deleteMany({
      where: { id: { in: [`test:${c.id}`, `candidate:${c.id}`] } },
    });
    return;
  }
  const story = await load(tx, c.id);
  if (
    !story.candidate?.text.trim() ||
    !story.chapters.length ||
    story.chapters.some((chapter) => chapter.id === story.candidate?.id)
  )
    throw new AdmissionError('Кандидат недоступен.');
  const { id, text } = story.candidate;
  if (c.choice === 'accept') {
    const proof = await tx.aiWork.findUnique({
      where: { id: `candidate:${c.id}` },
    });
    const source = await tx.aiCall.findFirst({
      where: {
        id,
        testBook: c.id,
        sandbox: true,
        background: false,
        status: 'succeeded',
        snapshot: { path: ['scenario'], equals: 'rewrite' },
      },
      select: { result: true },
    });
    if (
      !source ||
      proof?.content !== candidateDigest(c.id, id, text) ||
      (source.result !== null && source.result !== text) ||
      story.candidate.memory
    )
      throw new AdmissionError(
        'Кандидат повреждён или его текст нельзя подтвердить. Отклоните вариант и запустите переписывание заново.',
      );
    story.chapters.splice(-1, 1, story.candidate);
    await enable(tx, id, text);
  } else await cancel(tx, id, c.id);
  await tx.aiWork.deleteMany({ where: { id: `candidate:${c.id}` } });
  delete story.candidate;
  await save(tx, story);
}
