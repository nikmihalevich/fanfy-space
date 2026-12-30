'use client';

import {
  BookOpen,
  House,
  Library,
  Menu,
  NotebookPen,
  Plus,
} from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';

import { LanguageSwitcher } from '@/features/language-switcher';
import { ThemeToggle } from '@/features/theme-toggle';
import { appName } from '@/shared/config';
import { usePrivateResource } from '@/shared/lib/private-resource';
import {
  hasSessionHint,
  rememberSessionExpiry,
  subscribeSessionHint,
} from '@/shared/lib/session-events';
import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { NavigationLink } from '@/shared/ui/navigation-link';
import { Button } from '@/shared/ui/button';

import { ProfilePopover } from './profile-popover';

const sessionOnly = async () => null;

export function WorkspaceHeader({ preview }: { preview: boolean }) {
  return preview ? <HeaderLinks preview showStories /> : <AccountHeader />;
}

function AccountHeader() {
  const { resource } = usePrivateResource(sessionOnly);
  const hint = useSyncExternalStore<boolean | undefined>(
    subscribeSessionHint,
    hasSessionHint,
    () => undefined,
  );
  useEffect(() => {
    if (resource.status === 'ready')
      rememberSessionExpiry(resource.session.expiresAt);
    if (resource.status === 'anonymous') rememberSessionExpiry(null);
  }, [resource]);
  return <HeaderLinks preview={false} showStories={hint} />;
}

function HeaderLinks({
  preview,
  showStories,
}: {
  preview: boolean;
  showStories: boolean | undefined;
}) {
  const t = useCopy(commonCopy);
  const path = usePathname();
  const [menuPath, setMenuPath] = useState<string>();
  const expanded = menuPath === path;
  const reader =
    path?.startsWith('/stories/') && !path.startsWith('/stories/new');
  const links = [
    ['/', 'home', House],
    ['/library/', 'library', Library],
    ['/stories/new/', 'createShort', Plus],
    ['/my-stories/', 'myStories', NotebookPen],
  ] as const;
  return (
    <header className="@container border-b border-border bg-background">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-2 gap-y-2 px-4 py-2 sm:gap-x-6 sm:px-8 sm:py-3 @max-[19rem]:px-[8px]">
        <NavigationLink
          href={preview ? '/?preview=1' : '/'}
          aria-label={t('homeLabel')}
          className="inline-flex min-h-11 shrink-0 items-center gap-2 text-xl font-semibold tracking-tight"
        >
          <BookOpen aria-hidden="true" className="size-5" />
          {appName}
        </NavigationLink>
        {!reader && (
          <Button
            variant="ghost"
            className="hidden min-h-[44px] w-[44px] px-0 py-0 @max-[19rem]:inline-flex"
            aria-label={t('mainNavigation')}
            aria-expanded={expanded}
            aria-controls="workspace-links"
            onClick={() => setMenuPath(expanded ? undefined : path)}
          >
            <Menu aria-hidden />
          </Button>
        )}
        <nav
          id="workspace-links"
          onClick={() => setMenuPath(undefined)}
          aria-label={t('mainNavigation')}
          className={`@min-[19rem]:auto-cols-fr @min-[19rem]:grid-flow-col ${!expanded ? '@max-[19rem]:hidden' : ''} ${reader ? 'hidden' : 'fixed inset-x-0 bottom-0 z-30 grid border-t border-border bg-background pb-[env(safe-area-inset-bottom)] @max-[19rem]:static @max-[19rem]:order-last @max-[19rem]:w-full @max-[19rem]:grid-cols-2 @max-[19rem]:[overflow-wrap:anywhere] @max-[12rem]:grid-cols-1 @max-[12rem]:[&_a]:min-h-[52px] @max-[12rem]:[&_a]:flex-row @max-[12rem]:[&_a]:justify-start @max-[12rem]:[&_a]:py-1'} md:static md:flex md:gap-1 md:border-0 md:pb-0`}
        >
          {links
            .filter(
              ([, label]) => showStories !== false || label !== 'myStories',
            )
            .map(([href, label, Icon]) => (
              <NavigationLink
                key={href}
                href={
                  preview && href !== '/library/' ? `${href}?preview=1` : href
                }
                aria-current={path === href ? 'page' : undefined}
                className={`${label === 'myStories' && showStories === undefined ? 'hidden [[data-session-hint]_&]:flex' : 'flex'} min-h-11 flex-col items-center justify-center gap-1 px-1 py-2 text-center text-xs text-muted-foreground interaction-transition hover:text-foreground aria-[current=page]:font-semibold aria-[current=page]:text-foreground md:flex-row md:rounded-lg md:px-3 md:text-sm md:aria-[current=page]:bg-muted ${href === '/' ? 'md:hidden' : ''}`}
              >
                <Icon aria-hidden="true" className="size-5 md:hidden" />
                {t(label)}
              </NavigationLink>
            ))}
        </nav>
        <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2 @max-[19rem]:gap-[4px] @max-[19rem]:[&_button]:h-auto @max-[19rem]:[&_button]:min-h-[44px] @max-[19rem]:[&_button]:gap-[4px] @max-[19rem]:[&_button]:px-[4px] @max-[19rem]:[&_button]:py-[4px] @max-[19rem]:[&_button:first-child]:w-[44px] @max-[19rem]:[&_button:last-child]:w-[44px]">
          <ThemeToggle />
          <LanguageSwitcher />
          <ProfilePopover />
        </div>
      </div>
    </header>
  );
}
