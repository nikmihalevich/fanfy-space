'use client';

import { BookOpen } from 'lucide-react';

import { LanguageSwitcher } from '@/features/language-switcher';
import { ThemeToggle } from '@/features/theme-toggle';
import { appName } from '@/shared/config';
import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { NavigationLink } from '@/shared/ui/navigation-link';

import { ProfilePopover } from './profile-popover';

export function WorkspaceHeader({ preview }: { preview: boolean }) {
  const t = useCopy(commonCopy);
  return (
    <header className="border-b border-border bg-background">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 py-4 sm:gap-x-8 sm:px-8">
        <NavigationLink
          href={preview ? '/?preview=1' : '/'}
          aria-label={t('homeLabel')}
          className="inline-flex min-h-11 shrink-0 items-center gap-2 text-xl font-semibold tracking-tight"
        >
          <BookOpen aria-hidden="true" className="size-5" />
          {appName}
        </NavigationLink>
        <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2">
          <ThemeToggle />
          <LanguageSwitcher />
          <ProfilePopover />
        </div>
      </div>
    </header>
  );
}
