const missing: Record<string, string> = {
  ru: 'Язык не указан',
  en: 'Language not specified',
  es: 'Idioma no especificado',
  'pt-BR': 'Idioma não informado',
};

export function languageLabel(code: string, locale = 'ru') {
  if (!code) return missing[locale] ?? missing.ru;
  try {
    const languages = new Intl.DisplayNames([locale], { type: 'language' });
    const label = languages.of(code) ?? code;
    return label.charAt(0).toLocaleUpperCase(locale) + label.slice(1);
  } catch {
    return code;
  }
}
