import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { createMatcher, type DictionaryKind } from './matching.js';

const slugSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const label = (limit: number) => z.string().trim().min(1).max(limit);
const tag = label(50);
const fandom = label(200);
const aliases = (limit: number) =>
  z
    .string()
    .transform((text) => text.split('|'))
    .pipe(z.array(label(limit)))
    .optional();
const tagRow = z.tuple([slugSchema, tag, tag, tag, tag, aliases(50)]);
const fandomRow = z.tuple([slugSchema, fandom, fandom, aliases(200)]);

async function rows(file: string, header: string) {
  const url = new URL(`../../dictionary/${file}.tsv`, import.meta.url);
  const [first, ...lines] = (await readFile(url, 'utf8'))
    .trimEnd()
    .split(/\r?\n/);
  if (first !== header) throw new Error(`Неверный заголовок: ${file}`);
  return lines.map((line) => line.split('\t'));
}

export async function readDictionarySeed() {
  const tags = await rows('tags', 'slug\tru\ten\tes\tpt-BR\taliases');
  const fandoms = await rows('fandoms', 'slug\toriginal\tru\taliases');
  const ids = new Set<string>();
  function seedId(kind: DictionaryKind, slug: string) {
    const id = `${kind}:${slug}`;
    if (ids.has(id)) throw new Error(`Повтор ключа: ${id}`);
    ids.add(id);
    return id;
  }
  const entries = [
    ...tags.map((row) => {
      const [slug, ru, en, es, pt, aliases = []] = tagRow.parse(row);
      return {
        kind: 'tag' as const,
        id: seedId('tag', slug),
        slug,
        name: ru,
        translations: { ru, en, es, 'pt-BR': pt },
        aliases,
      };
    }),
    ...fandoms.map((row) => {
      const [slug, name, ru, aliases = []] = fandomRow.parse(row);
      return {
        kind: 'fandom' as const,
        id: seedId('fandom', slug),
        slug,
        name,
        translations: { ru },
        aliases,
      };
    }),
  ];
  const match = createMatcher(entries);
  for (const entry of entries) {
    for (const text of [
      entry.name,
      ...Object.values(entry.translations),
      ...entry.aliases,
    ]) {
      const result = match(entry.kind, text);
      if (result.status === 'ambiguous') {
        throw new Error(
          `Неоднозначное название «${text}»: ${result.candidates.join(', ')}`,
        );
      }
    }
  }
  return entries;
}
