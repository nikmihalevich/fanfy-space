'use client';

import { BookOpen, Library, NotebookPen } from 'lucide-react';

import { LanguageSwitcher } from '@/features/language-switcher';
import { ThemeToggle } from '@/features/theme-toggle';
import { cn } from '@/shared/lib/classnames';
import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { NavigationLink } from '@/shared/ui/navigation-link';

const sections = [
  { href: '/my-stories/', label: 'myStories', icon: NotebookPen },
  { href: '/library/', label: 'library', icon: Library },
] as const;

export function WorkspaceHeader({
  section,
  preview,
}: {
  section: '/my-stories/' | '/library/' | null;
  preview: boolean;
}) {
  const t = useCopy(commonCopy);
  return (
    <header className="border-b border-border bg-background">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 py-4 sm:gap-x-8 sm:px-8">
        <NavigationLink
          href="/"
          aria-label={t('homeLabel')}
          className="inline-flex min-h-11 shrink-0 items-center gap-2 text-xl font-semibold tracking-tight"
        >
          <BookOpen aria-hidden="true" className="size-5" />
          Fanfy
        </NavigationLink>
        <nav
          aria-label={t('mainNavigation')}
          className="order-last flex w-full flex-wrap gap-2 sm:order-none sm:w-auto sm:flex-1"
        >
          {sections.map(({ href, label, icon: Icon }) => (
            <NavigationLink
              key={href}
              href={
                preview && href === '/my-stories/'
                  ? '/my-stories/?preview=1'
                  : href
              }
              aria-current={section === href ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-medium interaction-transition sm:flex-none',
                section === href
                  ? 'bg-muted text-foreground'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <Icon aria-hidden="true" className="size-4 shrink-0" />
              {t(label)}
            </NavigationLink>
          ))}
        </nav>
        <div className="flex shrink-0 items-center gap-2">
          <LanguageSwitcher />
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
