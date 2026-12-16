import type { AdminData } from '@fanfy/api-contracts/admin';

export type Entry = AdminData['entries'][number];
export type Item = Entry | AdminData['proposals'][number];
export const title = (item: Item) => ('name' in item ? item.name : item.text);
const normalize = (text: string) =>
  text
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replaceAll('ё', 'е');
export function matches(item: Item, query: string) {
  const values =
    'name' in item
      ? [
          item.name,
          item.slug,
          ...item.aliases,
          ...Object.values(item.translations),
        ]
      : [item.text];
  return values.some((value) => normalize(value).includes(normalize(query)));
}
