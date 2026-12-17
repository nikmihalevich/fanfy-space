export type DictionaryKind = 'fandom' | 'tag';

type Entry = {
  id: string;
  kind: DictionaryKind;
  name: string;
  translations: Readonly<Record<string, string>>;
  aliases: readonly string[];
};

export function exactKey(text: string) {
  return text.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();
}

export function fandomSlug(key: string) {
  return (
    key.replace(/[^\p{L}\p{N}\p{M}]+/gu, '-').replace(/^-|-$/g, '') || 'fandom'
  );
}

// Поисковое сходство недостаточно для привязки книги без решения автора.
export function searchKey(text: string) {
  return exactKey(text).replaceAll('ё', 'е');
}

export function displayName(entry: Entry, locale: string) {
  return entry.translations[locale] ?? entry.name;
}

type Match =
  | { status: 'empty' }
  | { status: 'unknown'; key: string }
  | { status: 'ambiguous'; key: string; candidates: string[] }
  | { status: 'matched'; id: string };

// Индекс одного снимка одобренных значений для пакетного переноса книг.
export function createMatcher(entries: readonly Entry[]) {
  const index = {
    fandom: new Map<string, Set<string>>(),
    tag: new Map<string, Set<string>>(),
  };
  for (const { id, kind, name, translations, aliases } of entries) {
    for (const text of [name, ...Object.values(translations), ...aliases]) {
      const key = exactKey(text);
      if (!key) throw new Error('Пустое название в справочнике');
      const ids = index[kind].get(key) ?? new Set<string>();
      ids.add(id);
      index[kind].set(key, ids);
    }
  }
  return (kind: DictionaryKind, text: string): Match => {
    const key = exactKey(text);
    if (!key) return { status: 'empty' };
    const ids = index[kind].get(key);
    if (!ids) return { status: 'unknown', key };
    const [id, ...others] = ids;
    if (id !== undefined && !others.length) return { status: 'matched', id };
    return { status: 'ambiguous', key, candidates: [...ids].sort() };
  };
}
