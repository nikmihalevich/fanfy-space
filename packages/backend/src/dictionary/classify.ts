import type { CreationInput } from '@fanfy/api-contracts/authoring';
import type { Prisma } from '../generated/prisma/client.js';
import { exactKey, type DictionaryKind } from './matching.js';

type Transaction = Prisma.TransactionClient;

export async function validSelection(tx: Transaction, input: CreationInput) {
  const choices = input.classification;
  if (!choices) return true;
  const selected: {
    entryId: string;
    kind: DictionaryKind;
    exactKey: string;
  }[] = [];
  if (choices.fandom)
    selected.push({
      entryId: choices.fandom.entryId.toLowerCase(),
      kind: 'fandom',
      exactKey: exactKey(input.fandom),
    });
  choices.tags.forEach((choice, index) => {
    if (choice && 'entryId' in choice)
      selected.push({
        entryId: choice.entryId.toLowerCase(),
        kind: 'tag',
        exactKey: exactKey(input.tags[index]!),
      });
  });
  if (!selected.length) return true;
  const names = await tx.dictionaryName.findMany({
    where: { OR: selected, entry: { mergedIntoId: null } },
    select: { entryId: true, kind: true, exactKey: true },
  });
  return selected.every((choice) =>
    names.some(
      (name) =>
        name.entryId === choice.entryId &&
        name.kind === choice.kind &&
        name.exactKey === choice.exactKey,
    ),
  );
}

async function canonical(tx: Transaction, kind: DictionaryKind, id: string) {
  const seen = new Set<string>();
  while (!seen.has(id)) {
    seen.add(id);
    const entry = await tx.dictionaryEntry.findUniqueOrThrow({
      where: { id, kind },
    });
    if (!entry.mergedIntoId) return entry.id;
    id = entry.mergedIntoId;
  }
  throw new Error('Цикл объединения справочника');
}

async function matches(tx: Transaction, kind: DictionaryKind, key: string) {
  const names = await tx.dictionaryName.findMany({
    where: { kind, exactKey: key, entry: { mergedIntoId: null } },
    select: { entryId: true },
    distinct: ['entryId'],
  });
  return names.map((name) => name.entryId);
}

async function classifyFandom(
  tx: Transaction,
  storyId: string,
  text: string,
  selected?: string,
) {
  const key = exactKey(text);
  if (!key) return;
  const ids = selected
    ? [await canonical(tx, 'fandom', selected)]
    : await matches(tx, 'fandom', key);
  if (ids.length > 1) return;
  let entryId = ids[0];
  if (!entryId) {
    const identity = { kind: 'fandom' as const, exactKey: key };
    const proposal = await tx.tagProposal.upsert({
      where: { kind_exactKey: identity },
      create: { ...identity, text: text.trim() },
      update: { exactKey: key },
    });
    if (!proposal.entryId) {
      // Сохраняем связь и после отказа: решение можно пересмотреть.
      await tx.storyProposal.create({
        data: { storyId, proposalId: proposal.id },
      });
      return;
    }
    entryId = await canonical(tx, 'fandom', proposal.entryId);
  }
  await tx.storyEntry.create({ data: { storyId, entryId, kind: 'fandom' } });
}

async function countPublication(
  tx: Transaction,
  storyId: string,
  language: string,
) {
  const entries = await tx.storyEntry.findMany({
    where: { storyId },
    orderBy: { entryId: 'asc' },
  });
  for (const { entryId } of entries)
    await tx.dictionaryEntry.update({
      where: { id: entryId, mergedIntoId: null },
      data: { publicCount: { increment: 1 } },
    });
  await tx.$executeRaw`
    INSERT INTO "LanguageCount" (language,"publicCount") VALUES (${language},1)
    ON CONFLICT (language) DO UPDATE SET "publicCount" = "LanguageCount"."publicCount" + 1`;
}

export async function classifyNewStory(
  tx: Transaction,
  storyId: string,
  input: CreationInput,
) {
  // Публикации совместимы между собой, но не с переносом связей администратором.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(3102, 1)`;
  const choices = input.classification;
  await tx.storyClassification.create({ data: { storyId } });
  await classifyFandom(tx, storyId, input.fandom, choices?.fandom?.entryId);
  const { tags, proposals } = await resolveTags(tx, input.tags, choices?.tags);
  await linkTags(tx, storyId, tags, proposals);
  if (input.publish) await countPublication(tx, storyId, input.language);
}

export async function resolveTags(
  tx: Transaction,
  labels: string[],
  choices?: NonNullable<CreationInput['classification']>['tags'],
) {
  const tags = new Set<string>();
  const proposals = new Set<string>();
  const byKey = new Map<string, { text: string; propose: boolean }>();
  for (const [index, text] of labels.entries()) {
    const choice = choices?.[index];
    if (choice && 'entryId' in choice)
      tags.add(await canonical(tx, 'tag', choice.entryId));
    else if (text.trim())
      byKey.set(exactKey(text), {
        text: text.trim(),
        propose: choice?.propose === true,
      });
  }
  // Одинаковый порядок при пересекающихся наборах предложений двух авторов.
  for (const key of [...byKey.keys()].sort()) {
    const ids = await matches(tx, 'tag', key);
    if (ids.length === 1) tags.add(ids[0]!);
    else if (!ids.length && byKey.get(key)?.propose) {
      // Без classification это старый свободный ввод, а не предложение.
      const proposal = await tx.tagProposal.upsert({
        where: { kind_exactKey: { kind: 'tag', exactKey: key } },
        create: { exactKey: key, text: byKey.get(key)!.text },
        update: { exactKey: key },
      });
      if (proposal.status === 'pending') proposals.add(proposal.id);
      if (proposal.entryId)
        tags.add(await canonical(tx, 'tag', proposal.entryId));
    }
  }
  return { tags, proposals };
}

export async function linkTags(
  tx: Transaction,
  storyId: string,
  tags: Set<string>,
  proposals: Set<string>,
) {
  if (tags.size)
    await tx.storyEntry.createMany({
      data: [...tags].map((entryId) => ({
        storyId,
        entryId,
        kind: 'tag' as const,
      })),
    });
  if (proposals.size)
    await tx.storyProposal.createMany({
      data: [...proposals].map((proposalId) => ({ storyId, proposalId })),
    });
}

// Внутренняя операция для будущего сценария публикации после проверки прав.
export async function publishClassifiedStory(
  tx: Transaction,
  storyId: string,
  accountId: string,
) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(3102, 1)`;
  const changed = await tx.story.updateMany({
    where: {
      id: storyId,
      accountId,
      published: false,
      withdrawnAt: null,
      account: { deletedAt: null },
      classification: { isNot: null },
    },
    data: { published: true },
  });
  if (!changed.count) return false;
  const [story] = await tx.$queryRaw<{ fandom: string; language: string }[]>`
    SELECT input->>'fandom' AS fandom,input->>'language' AS language FROM "Story" WHERE id=${storyId}::uuid`;
  if (!story) throw new Error('Книга не найдена');
  if (
    !(await tx.storyEntry.findFirst({ where: { storyId, kind: 'fandom' } })) &&
    !(await tx.storyProposal.findFirst({
      where: { storyId, proposal: { kind: 'fandom' } },
    }))
  ) {
    await classifyFandom(tx, storyId, story.fandom ?? '');
  }
  await countPublication(tx, storyId, story.language);
  return true;
}
