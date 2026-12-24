import { readLocalText, writeLocalText } from '@/shared/lib/local-storage';
import type { Locale } from '@/shared/lib/i18n';
const key = 'fanfy.store.currency';
export function preference() {
  try {
    const saved = readLocalText(key);
    if (saved && /^[A-Z]{3}$/.test(saved)) return saved;
  } catch {}
  try {
    const region = new Intl.Locale(navigator.language).region;
    if (region && /^[A-Z]{2}$/.test(region)) return region;
  } catch {}
  return '';
}
export function remember(currency: string) {
  try {
    writeLocalText(key, currency);
  } catch {}
}
export function localized(
  text: Partial<Record<'ru' | 'en' | 'pt' | 'es', string>>,
  locale: Locale,
) {
  return (
    text[locale === 'pt-BR' ? 'pt' : locale] ||
    text.ru ||
    text.en ||
    text.es ||
    text.pt ||
    ''
  );
}
export type Choice = {
  account: string | null;
  selected: string;
  input: string;
  code: string;
  currency: string;
  total: string;
  bonus: number;
};
const choiceKey = 'fanfy.store.choice';
export function saveChoice(choice: Choice) {
  try {
    sessionStorage.setItem(choiceKey, JSON.stringify(choice));
  } catch {}
}
export function restore(account: string | null): Choice | undefined {
  try {
    const value = JSON.parse(sessionStorage.getItem(choiceKey) ?? 'null');
    if (
      value &&
      (value.account === account || value.account === null) &&
      typeof value.input === 'string' &&
      value.input.length <= 40 &&
      typeof value.selected === 'string' &&
      typeof value.code === 'string' &&
      (!value.code || /^[a-zA-Z0-9_-]{3,40}$/.test(value.code))
    )
      return value;
  } catch {}
}
