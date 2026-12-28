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
  precision?: number;
  chapters?: number;
};
const choiceKey = 'fanfy.store.choice';
export function saveChoice(choice: Choice) {
  try {
    sessionStorage.setItem(
      choiceKey,
      JSON.stringify({
        ...choice,
        loginUntil:
          !choice.account && choice.selected
            ? Date.now() + 5 * 60_000
            : undefined,
      }),
    );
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
      typeof value.currency === 'string' &&
      /^[A-Z]{3}$/.test(value.currency) &&
      typeof value.total === 'string' &&
      /^\d{0,18}$/.test(value.total) &&
      Number.isSafeInteger(value.bonus) &&
      value.bonus >= 0 &&
      (value.precision === undefined ||
        (Number.isInteger(value.precision) &&
          value.precision >= 0 &&
          value.precision <= 4)) &&
      (value.chapters === undefined ||
        (Number.isSafeInteger(value.chapters) && value.chapters > 0)) &&
      typeof value.code === 'string' &&
      (!value.code || /^[a-zA-Z0-9_-]{3,40}$/.test(value.code))
    )
      return {
        ...value,
        selected:
          value.account === null &&
          Number.isFinite(value.loginUntil) &&
          value.loginUntil > Date.now()
            ? value.selected
            : '',
      };
  } catch {}
}
