'use client';

import { BookOpen, House, Library, NotebookPen, Plus } from 'lucide-react';
import { usePathname } from 'next/navigation';

import { LanguageSwitcher } from '@/features/language-switcher';
import { ThemeToggle } from '@/features/theme-toggle';
import { appName } from '@/shared/config';
import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { NavigationLink } from '@/shared/ui/navigation-link';

import { ProfilePopover } from './profile-popover';

export function WorkspaceHeader({ preview }: { preview: boolean }) {
  const t = useCopy(commonCopy);
  const path = usePathname();
  const reader =
    path?.startsWith('/stories/') && !path.startsWith('/stories/new');
  const links = [
    ['/', 'home', House],
    ['/library/', 'library', Library],
    ['/stories/new/', 'createShort', Plus],
    ['/my-stories/', 'myStories', NotebookPen],
  ] as const;
  return (
    <header className="border-b border-border bg-background">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-2 gap-y-2 px-4 py-2 sm:gap-x-6 sm:px-8 sm:py-3">
        <NavigationLink
          href={preview ? '/?preview=1' : '/'}
          aria-label={t('homeLabel')}
          className="inline-flex min-h-11 shrink-0 items-center gap-2 text-xl font-semibold tracking-tight"
        >
          <BookOpen aria-hidden="true" className="size-5" />
          {appName}
        </NavigationLink>
        <nav
          aria-label={t('mainNavigation')}
          className={`${reader ? 'hidden' : 'fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-border bg-background pb-[env(safe-area-inset-bottom)]'} md:static md:flex md:gap-1 md:border-0 md:pb-0`}
        >
          {links.map(([href, label, Icon]) => (
            <NavigationLink
              key={href}
              href={
                preview && href !== '/library/' ? `${href}?preview=1` : href
              }
              aria-current={path === href ? 'page' : undefined}
              className={`flex min-h-11 flex-col items-center justify-center gap-1 px-1 py-2 text-center text-xs text-muted-foreground interaction-transition hover:text-foreground aria-[current=page]:font-semibold aria-[current=page]:text-foreground md:flex-row md:rounded-lg md:px-3 md:text-sm md:aria-[current=page]:bg-muted ${href === '/' ? 'md:hidden' : ''}`}
            >
              <Icon aria-hidden="true" className="size-5 md:hidden" />
              {t(label)}
            </NavigationLink>
          ))}
        </nav>
        <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2">
          <ThemeToggle />
          <LanguageSwitcher />
          <ProfilePopover />
        </div>
      </div>
    </header>
  );
}
