'use client';

import { ChevronDown, Languages } from 'lucide-react';

import {
  commonCopy,
  localeNames,
  locales,
  useCopy,
  useLocaleSettings,
} from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import {
  Menu,
  MenuContent,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from '@/shared/ui/menu';

export function LanguageSwitcher() {
  const { locale, setLocale } = useLocaleSettings();
  const t = useCopy(commonCopy);
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            variant="ghost"
            size="small"
            aria-label={t('switchLanguage')}
            className="min-h-11 gap-1.5 px-2"
            leadingIcon={<Languages />}
            trailingIcon={<ChevronDown />}
          >
            {locale === 'pt-BR' ? 'PT' : locale.toUpperCase()}
          </Button>
        }
      />
      <MenuContent align="end" aria-label={t('switchLanguage')}>
        <MenuRadioGroup
          value={locale}
          onValueChange={setLocale}
          checkSide="right"
        >
          {locales.map((value) => (
            <MenuRadioItem key={value} value={value} lang={value}>
              {localeNames[value]}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}
