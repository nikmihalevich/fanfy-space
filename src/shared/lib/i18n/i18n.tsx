'use client';

import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { createCopy, localeCookie } from './locale';
import type { Catalog, Locale } from './locale';

const LocaleContext = createContext<{
  locale: Locale;
  setLocale: (locale: Locale) => void;
}>({ locale: 'ru', setLocale: () => undefined });

export function LocaleProvider({
  initialLocale,
  children,
}: {
  initialLocale: Locale;
  children: ReactNode;
}) {
  const [locale, setLocale] = useState(initialLocale);
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  const value = useMemo(
    () => ({
      locale,
      setLocale(next: Locale) {
        setLocale(next);
        try {
          // Удаляем прежнюю scoped-cookie, не оставляя два значения одной настройки.
          document.cookie = `${localeCookie}=; Path=/fanfy/; Max-Age=0; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
          document.cookie = `${localeCookie}=${next}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
        } catch {
          // Запрет cookie не должен мешать переводу в текущем документе.
        }
      },
    }),
    [locale],
  );
  return (
    <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
  );
}

export const useLocaleSettings = () => useContext(LocaleContext);

export function useCopy<T extends Catalog>(catalog: T) {
  const { locale } = useLocaleSettings();
  return useMemo(() => createCopy(catalog, locale), [catalog, locale]);
}

export function Text<T extends Catalog>({
  catalog,
  id,
  values,
}: {
  catalog: T;
  id: keyof T & string;
  values?: Parameters<ReturnType<typeof createCopy>>[1];
}) {
  return useCopy(catalog)(id, values);
}
