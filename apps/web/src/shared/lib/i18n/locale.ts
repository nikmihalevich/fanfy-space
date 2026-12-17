import { createTranslator } from 'next-intl';
import type { TranslationValues } from 'next-intl';

export const locales = ['ru', 'en', 'es', 'pt-BR'] as const;
export type Locale = (typeof locales)[number];
export type Catalog = Record<string, readonly [string, string, string, string]>;
export const localeCookie = 'fanfy_locale';
export const localeNames: Record<Locale, string> = {
  ru: 'Русский',
  en: 'English',
  es: 'Español',
  'pt-BR': 'Português (Brasil)',
};
export const isLocale = (value: string | undefined): value is Locale =>
  locales.some((locale) => locale === value);

export function detectLocale(saved?: string, acceptLanguage = ''): Locale {
  if (isLocale(saved)) return saved;
  const preferences = acceptLanguage
    .split(',')
    .map((entry, order) => {
      const [tag, ...parameters] = entry.trim().split(';');
      const quality = parameters.find((part) => part.trim().startsWith('q='));
      return {
        tag: tag.toLowerCase(),
        quality: quality ? Number(quality.trim().slice(2)) : 1,
        order,
      };
    })
    .filter(
      ({ quality }) => Number.isFinite(quality) && quality > 0 && quality <= 1,
    );
  preferences.sort((a, b) => b.quality - a.quality || a.order - b.order);
  for (const { tag } of preferences) {
    const base = tag.split('-')[0];
    if (base === 'pt') return 'pt-BR';
    if (base === 'ru' || base === 'en' || base === 'es') return base;
  }
  return 'ru';
}

export function createCopy<T extends Catalog>(catalog: T, locale: Locale) {
  const index = locales.indexOf(locale);
  const messages = Object.fromEntries(
    Object.entries(catalog).map(([key, values]) => [key, values[index]]),
  );
  const translate = createTranslator({ locale, messages });
  const copy = (key: keyof T & string, values?: TranslationValues) =>
    translate(String(key), values);
  // Старые модели возвращают русские сообщения. Локализуем только известные
  // сообщения интерфейса на границе отображения, никогда не пользовательский текст.
  copy.message = (source: string) => {
    const entry = Object.entries(catalog).find(
      ([, values]) => values[0] === source,
    );
    return entry ? translate(entry[0]) : source;
  };
  return copy;
}
