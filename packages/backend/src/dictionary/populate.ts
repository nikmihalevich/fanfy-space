import type { Prisma } from '../generated/prisma/client.js';
import { exactKey, searchKey, type DictionaryKind } from './matching.js';
import { readDictionarySeed } from './seed.js';

export function dictionaryName(
  entryId: string,
  kind: DictionaryKind,
  text: string,
  role: 'main' | 'alias' | 'translation',
  locale?: string,
) {
  return {
    entryId,
    kind,
    role,
    locale,
    text,
    exactKey: exactKey(text),
    searchKey: searchKey(text),
  };
}

export async function populateDictionary(tx: Prisma.TransactionClient) {
  const seed = await readDictionarySeed();
  const rows = new Map(seed.map((entry) => [entry.id, entry]));
  const inserted = await tx.dictionaryEntry.createManyAndReturn({
    data: seed.map(({ kind, slug }) => ({ kind, slug })),
    skipDuplicates: true,
  });
  // Заполняем только новые UUID: правки и удалённые редактором синонимы сохраняются.
  const names = inserted.flatMap(({ id, kind, slug }) => {
    const row = rows.get(`${kind}:${slug}`);
    if (!row) throw new Error('Не найдено исходное значение справочника');
    return [
      dictionaryName(id, kind, row.name, 'main'),
      ...Object.entries(row.translations).map(([locale, text]) =>
        dictionaryName(id, kind, text, 'translation', locale),
      ),
      ...row.aliases.map((text) => dictionaryName(id, kind, text, 'alias')),
    ];
  });
  if (names.length) await tx.dictionaryName.createMany({ data: names });
  return { entries: inserted.length, names: names.length };
}
