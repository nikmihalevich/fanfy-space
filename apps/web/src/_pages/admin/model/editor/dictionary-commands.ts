import type {
  AdminCommand,
  MergeImpact,
  MergePreview,
} from '@fanfy/api-contracts/admin';
import { title, type Entry, type Item } from '../items';

export const languages = [
  ['ru', 'Русский'],
  ['en', 'Английский'],
  ['es', 'Испанский'],
  ['pt-BR', 'Португальский (Бразилия)'],
] as const;

function decision(item: Item) {
  return {
    id: item.id,
    revision: item.revision,
    requestKey: crypto.randomUUID(),
  };
}

export function rejectCommand(item: Item): AdminCommand {
  return { ...decision(item), action: 'reject' };
}

export function entryCommand(item: Item, form: FormData): AdminCommand {
  const field = (key: string) => String(form.get(key) ?? '').trim();
  const translations = Object.fromEntries(
    languages.filter(([key]) => field(key)).map(([key]) => [key, field(key)]),
  );
  const aliases = field('aliases')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    ...decision(item),
    action: 'kind' in item ? 'edit' : 'approve',
    name:
      'kind' in item && item.kind === 'fandom' ? title(item) : field('name'),
    translations,
    aliases,
  };
}

export function entryPair(item: Item, target: Entry): MergePreview {
  return {
    id: item.id,
    revision: item.revision,
    targetId: target.id,
    targetRevision: target.revision,
  };
}

export function targetCommand(
  item: Item,
  target: Entry,
  impact?: MergeImpact,
  addAlias = false,
): AdminCommand | undefined {
  const pair = { ...entryPair(item, target), requestKey: crypto.randomUUID() };
  if (!('kind' in item))
    return {
      ...pair,
      action: 'link',
      ...(addAlias && item.proposalKind === 'fandom' ? { addAlias: true } : {}),
    };
  if (impact) return { ...pair, action: 'merge', impact };
}
