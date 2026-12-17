'use client';

import { Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';

import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { IconButton } from '@/shared/ui/icon-button';

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const t = useCopy(commonCopy);
  return (
    <IconButton
      aria-label={t('switchTheme')}
      className="size-11"
      onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
    >
      <Moon className="dark:hidden" />
      <Sun className="hidden dark:block" />
    </IconButton>
  );
}
