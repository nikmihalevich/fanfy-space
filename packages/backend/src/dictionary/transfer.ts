import { randomUUID } from 'node:crypto';
import type { Prisma } from '../generated/prisma/client.js';
import { createMatcher, fandomSlug, type DictionaryKind } from './matching.js';
import { dictionaryName } from './populate.js';
import { rebuildCounters } from './counters.js';

type Transaction = Prisma.TransactionClient;

function reserveSlug(key: string, used: Set<string>) {
  const base = fandomSlug(key);
  let slug = base;
  for (let i = 2; used.has(slug); i++) slug = `${base}-${i}`;
  used.add(slug);
  return slug;
}

async function dictionarySnapshot(tx: Transaction) {
  const entries = await tx.dictionaryEntry.findMany({
    include: { names: true },
  });
  const active = entries.filter((entry) => !entry.mergedIntoId);
  if (
    !active.some((entry) => entry.kind === 'tag') ||
    !active.some((entry) => entry.kind === 'fandom')
  )
    throw new Error('Сначала загрузите начальные справочники');
  const match = createMatcher(
    active.map(({ id, kind, names }) => {
      const main = names.find(({ role }) => role === 'main');
      if (!main) throw new Error('Нет основного названия');
      return {
        id,
        kind,
        name: main.text,
        translations: {},
        aliases: names.map(({ text }) => text),
      };
    }),
  );
  const slugs = new Set(
    entries.filter((entry) => entry.kind === 'fandom').map(({ slug }) => slug),
  );
  const proposals = new Map(
    (await tx.tagProposal.findMany({ where: { kind: 'tag' } })).map((row) => [
      row.exactKey,
      row,
    ]),
  );
  return { match, slugs, proposals };
}

function counts() {
  return { matched: 0, unknown: 0, ambiguous: 0, empty: 0 };
}

export async function transferStories(
  tx: Transaction,
  mode: 'report' | 'apply',
) {
  if (mode === 'apply') {
    // Только для разового переноса. Второй запуск видит уже записанные классификации.
    await tx.$executeRaw`LOCK TABLE "Story","StoryClassification", "StoryEntry","DictionaryEntry", "DictionaryName", "TagProposal" IN SHARE ROW EXCLUSIVE MODE`;
  }
  const { match, slugs, proposals } = await dictionarySnapshot(tx);
  const stories = await tx.$queryRaw<
    {
      id: string;
      published: boolean;
      fandom: string | null;
      tags: string[];
    }[]
  >`
    SELECT s.id, s.published, s.input->>'fandom' AS fandom, s.input->'tags' AS tags
    FROM "Story" s
    WHERE NOT EXISTS (SELECT FROM "StoryClassification" sc WHERE sc."storyId" = s.id)
    ORDER BY s."createdAt", s.id`;
  const report = {
    stories: stories.length,
    fandom: counts(),
    tag: counts(),
    privateUnknown: 0,
    newFandoms: 0,
    newProposals: 0,
  };
  const fandoms = new Map<string, { id: string; text: string; slug: string }>();
  const pending = new Map<
    string,
    { id: string; text: string; exactKey: string }
  >();
  const entries: Prisma.StoryEntryCreateManyInput[] = [];
  const links: Prisma.StoryProposalCreateManyInput[] = [];

  for (const { id: storyId, published, fandom, tags } of stories) {
    const selected = new Map<string, DictionaryKind>();
    const requested = new Set<string>();
    function classify(kind: DictionaryKind, text: string) {
      const result = match(kind, text);
      report[kind][result.status]++;
      if (result.status === 'matched') selected.set(result.id, kind);
      if (result.status !== 'unknown') return;
      if (!published) {
        report.privateUnknown++;
        return;
      }
      const { key } = result;
      if (kind === 'fandom') {
        const row = fandoms.get(key) ?? {
          id: randomUUID(),
          text: text.trim(),
          slug: reserveSlug(key, slugs),
        };
        fandoms.set(key, row);
        selected.set(row.id, kind);
        return;
      }
      const previous = proposals.get(key);
      if (previous) {
        if (previous.status === 'pending') requested.add(previous.id);
        if (previous.entryId) selected.set(previous.entryId, 'tag');
        return;
      }
      const row = pending.get(key) ?? {
        id: randomUUID(),
        text: text.trim(),
        exactKey: key,
      };
      pending.set(key, row);
      requested.add(row.id);
    }
    classify('fandom', fandom ?? '');
    for (const tag of tags) classify('tag', tag);
    for (const [entryId, kind] of selected)
      entries.push({ storyId, entryId, kind });
    for (const proposalId of requested) links.push({ storyId, proposalId });
  }
  report.newFandoms = fandoms.size;
  report.newProposals = pending.size;
  if (mode !== 'apply' || !stories.length) return report;

  const added = [...fandoms.values()];
  await tx.dictionaryEntry.createMany({
    data: added.map(({ id, slug }) => ({ id, slug, kind: 'fandom' as const })),
  });
  await tx.dictionaryName.createMany({
    data: added.map(({ id, text }) =>
      dictionaryName(id, 'fandom', text, 'main'),
    ),
  });
  await tx.tagProposal.createMany({ data: [...pending.values()] });
  // Отдельная отметка нужна даже книге без связей: повтор не вернёт снятые метки.
  await tx.storyClassification.createMany({
    data: stories.map(({ id }) => ({ storyId: id })),
  });
  await tx.storyEntry.createMany({ data: entries });
  await tx.storyProposal.createMany({ data: links });
  await rebuildCounters(tx);
  return report;
}
