import Link from 'next/link';
import { AdminLink } from './admin-link';
import { PrivacyButton, Person, usePeople } from './person';
import { userSearch } from '../model/user-search';
import { useEffect, useState, type ReactNode } from 'react';
import {
  LayoutDashboard,
  Users,
  BookOpen,
  Tags,
  ShoppingBag,
  ReceiptText,
  ChartColumn,
  Sparkles,
  Boxes,
  History,
  Activity,
  PanelLeft,
  Search,
  ArrowUpRight,
  Menu,
} from 'lucide-react';
import type { ConsoleResult } from '@fanfy/api-contracts/admin';
import { ThemeToggle } from '@/features/theme-toggle';
import { readLocalText, writeLocalText } from '@/shared/lib/local-storage';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent } from '@/shared/ui/dialog';
import { Input } from '@/shared/ui/input';
import {
  Menu as AccountMenu,
  MenuTrigger,
  MenuContent,
  MenuItem,
} from '@/shared/ui/menu';
import { denied, fetchConsole } from '../api/console';
import { t } from '../config/labels';
import { href, sections, inStudio, type Section } from '../model/navigation';
const icons = [
  LayoutDashboard,
  Users,
  BookOpen,
  Tags,
  ShoppingBag,
  ReceiptText,
  ChartColumn,
  Sparkles,
  Boxes,
  History,
  Activity,
];
const storage = 'fanfy.admin.compact';
const link =
  'interaction-transition flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 hover:bg-muted-hover focus-visible:bg-muted-hover focus-visible:outline-2 active:bg-muted aria-[current=page]:bg-muted-hover aria-[current=page]:font-semibold';
export function Shell({
  failed,
  section,
  data,
  children,
  clear,
}: {
  section: Section;
  failed: boolean;
  data: ConsoleResult;
  children: ReactNode;
  clear: () => void;
}) {
  const [compact, setCompact] = useState(false),
    [mobile, setMobile] = useState(false),
    [open, setOpen] = useState(false);
  const { masked } = usePeople();
  const warning =
    failed ||
    data.aiWarnings?.length ||
    data.worker?.state !== 'online' ||
    data.worker?.warning ||
    data.monitor?.expired;
  const health = `${t('monitor')} · ${t(warning ? 'attention' : 'online')}`;
  useEffect(() => {
    try {
      if (readLocalText(storage) === '1')
        queueMicrotask(() => setCompact(true));
    } catch {}
    function keys(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') {
        e.preventDefault();
        setMobile(false);
        setOpen(true);
      }
    }
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, []);
  function navigation(small: boolean) {
    return (
      <nav className="flex min-h-full flex-col gap-1">
        {sections.map((key, i) => {
          if ((key === 'sales' || key === 'revenue') && !data.actorOwner)
            return null;
          if (inStudio(key) && key !== 'providers') return null;
          const Icon = icons[i],
            group =
              i === 1
                ? 'platform'
                : key === 'generations'
                  ? 'ai'
                  : key === 'audit'
                    ? 'system'
                    : null;
          const name =
            key === 'providers'
              ? 'AI-студия'
              : t(key) + (key === 'dictionary' ? ` · ${data.pending}` : '');
          return (
            <div key={key}>
              {group && (
                <div className="mt-5 mb-1 px-3 text-xs font-medium text-muted-foreground">
                  {small ? '·' : t(group)}
                </div>
              )}
              <AdminLink
                onNavigate={() => setMobile(false)}
                title={name}
                aria-label={name}
                aria-current={
                  section === key || (key === 'providers' && inStudio(section))
                    ? 'page'
                    : undefined
                }
                href={href(key)}
                className={link}
              >
                <Icon size={17} className="shrink-0" />
                {!small && name}
              </AdminLink>
            </div>
          );
        })}
        <Link
          className={`${link} mt-auto`}
          href="/"
          target="_blank"
          rel="noopener noreferrer"
          title={t('site')}
          aria-label={t('site')}
        >
          <ArrowUpRight size={17} />
          {!small && t('site')}
        </Link>
      </nav>
    );
  }
  return (
    <div
      lang="ru"
      className="min-h-dvh w-full bg-background text-sm tabular-nums"
    >
      <aside
        className={`fixed inset-y-0 left-0 hidden flex-col gap-4 overflow-auto border-r border-border bg-muted/40 p-3 lg:flex ${compact ? 'w-18' : 'w-64'}`}
      >
        <div className="px-3 py-2 text-xl font-semibold tracking-tight">
          {compact ? 'F' : 'Fanfy Space'}
        </div>
        <div className="flex-1">{navigation(compact)}</div>
      </aside>
      <div
        className={
          compact
            ? 'lg:ml-18 lg:[--admin-inset:4.5rem]'
            : 'lg:ml-64 lg:[--admin-inset:16rem]'
        }
      >
        <header
          className={`sticky top-0 z-20 flex min-h-16 flex-wrap items-center gap-1 border-b border-border bg-background px-2 max-sm:min-h-[64px] max-sm:gap-[4px] max-sm:px-[8px] sm:gap-3 sm:px-6 max-sm:[&>:is(button,a)]:size-[44px] max-sm:[&>:is(button,a)]:px-0 ${section === 'sales' ? '[@media(max-height:500px)]:static' : ''}`}
        >
          <Button
            variant="ghost"
            className="lg:hidden"
            aria-label={t('menu')}
            onClick={() => setMobile(true)}
          >
            <Menu size={18} />
          </Button>
          <Button
            variant="ghost"
            className="hidden lg:flex"
            aria-label={t('menu')}
            onClick={() => {
              setCompact(!compact);
              try {
                writeLocalText(storage, compact ? '0' : '1');
              } catch {}
            }}
          >
            <PanelLeft size={17} />
          </Button>
          <AdminLink href="/admin/" className="hidden sm:block">
            Fanfy
          </AdminLink>
          <span className="hidden truncate text-muted-foreground sm:block">
            / {t(section)}
          </span>
          <code className="hidden rounded bg-muted px-2 py-1 text-xs sm:block">
            {data.environment}
          </code>
          {data.worker && (
            <AdminLink
              href={href('monitor')}
              aria-label={health}
              title={health}
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-muted"
            >
              <span
                aria-hidden
                className={
                  warning ? 'font-bold text-destructive' : 'text-accent'
                }
              >
                {warning ? '⚠' : '●'}
              </span>
            </AdminLink>
          )}
          <Button
            variant="outline"
            className="ml-auto"
            aria-label={t('search')}
            onClick={() => setOpen(true)}
          >
            <Search size={16} />
            <span className="hidden md:inline">{t('search')}　 Ctrl K</span>
          </Button>
          <PrivacyButton />
          <ThemeToggle />
          <AccountMenu>
            <MenuTrigger
              render={
                <Button
                  variant="ghost"
                  className="size-11 rounded-full bg-muted font-mono"
                  aria-label={t(data.actorOwner ? 'owner' : 'admin')}
                >
                  {data.actor.slice(0, 2)}
                </Button>
              }
            />
            <MenuContent align="end" className="w-72 max-w-[85vw]">
              <MenuItem render={<AdminLink href={href('users', data.actor)} />}>
                {t('myAccount')} · {t(data.actorOwner ? 'owner' : 'admin')}
              </MenuItem>
              <MenuItem
                render={
                  <AdminLink
                    href={href('audit', undefined, { account: data.actor })}
                  />
                }
              >
                {t('audit')}
              </MenuItem>
            </MenuContent>
          </AccountMenu>
        </header>
        <main
          id="main-content"
          className="@container min-w-0 space-y-5 p-4 [overflow-wrap:anywhere] sm:p-7 xl:p-9"
        >
          {children}
        </main>
      </div>
      <Dialog open={mobile} onOpenChange={setMobile}>
        <DialogContent
          title={t('menu')}
          placement="left"
          className="w-[min(20rem,90vw)] overflow-hidden"
        >
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] [overflow-wrap:anywhere]">
            {navigation(false)}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={open} onOpenChange={setOpen}>
        {open && (
          <Palette
            key={`${section}:${masked}`}
            clear={clear}
            close={() => setOpen(false)}
          />
        )}
      </Dialog>
    </div>
  );
}
function Palette({ clear, close }: { clear: () => void; close: () => void }) {
  const { data: session, masked } = usePeople();
  const owner = !!session.actorOwner,
    actor = session.actor;
  const [q, setQ] = useState(''),
    [titles, setTitles] = useState(false),
    [people, setPeople] = useState<ConsoleResult['people']>(),
    [results, setResults] = useState<ConsoleResult['rows']>([]),
    [error, setError] = useState(false);
  useEffect(() => {
    const term = q.trim();
    if (!term) return;
    const fields = userSearch(term, owner, masked);
    const id = /^[a-f\d]{8}(?:-(?:[a-f\d]{4}-){3}[a-f\d]{12})?$/i.test(term);
    const legacy = id || (titles && !term.includes('@') && term.length <= 120);
    if (!legacy && !fields) return;
    const controller = new AbortController();
    const search = (body: unknown) =>
      fetchConsole(body, controller.signal, undefined, actor);
    const timer = setTimeout(
      () =>
        void Promise.all([
          legacy ? search({ section: 'search', q: term }) : undefined,
          !titles && fields && !fields.q
            ? search({ section: 'users', ...fields })
            : undefined,
        ])
          .then(([existing, users]) => {
            if (controller.signal.aborted) return;
            const rows = existing?.data.rows ?? [];
            setPeople({ ...existing?.data.people, ...users?.data.people });
            setResults(
              users
                ? [
                    ...users.data.rows
                      .slice(0, 5)
                      .map((r) => ({ ...r, kind: 'users' })),
                    ...rows.filter((r) => r.kind !== 'users'),
                  ]
                : rows,
            );
          })
          .catch((e) => {
            if (!controller.signal.aborted) {
              if (denied(e)) clear();
              else setError(true);
            }
          }),
      300,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q, clear, actor, owner, masked, titles]);
  return (
    <DialogContent title={t('search')}>
      <div
        className="grid gap-2"
        onKeyDown={(e) => {
          const links = Array.from(e.currentTarget.querySelectorAll('a'));
          if (!links.length) return;
          if (e.key === 'Enter' && e.target instanceof HTMLInputElement)
            links[0].click();
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const index = links.findIndex((a) => a === e.target);
            links[
              (index +
                (e.key === 'ArrowDown' ? 1 : index < 0 ? 0 : -1) +
                links.length) %
                links.length
            ].focus();
          }
        }}
      >
        <Input
          autoFocus
          aria-label={t('search')}
          maxLength={titles ? 120 : 254}
          autoComplete="off"
          spellCheck={false}
          placeholder={
            titles
              ? t('title')
              : masked
                ? 'ID'
                : t(owner ? 'ownerLookup' : 'lookup')
          }
          value={q}
          onChange={(e) => {
            setResults([]);
            setError(false);
            const value = e.target.value;
            if (
              !masked ||
              (!value.includes('@') &&
                (titles ||
                  /^[\da-f-]*$/i.test(value) ||
                  sections.some((k) =>
                    t(k).toLowerCase().includes(value.toLowerCase()),
                  )))
            )
              setQ(value);
          }}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            aria-pressed={titles}
            onClick={() => {
              setTitles(!titles);
              setQ('');
              setResults([]);
              setError(false);
            }}
          >
            {titles ? t('users') : t('title')}
          </Button>
          <PrivacyButton />
        </div>
        {masked && (
          <p className="text-sm text-muted-foreground">{t('privateLookup')}</p>
        )}
        {sections
          .filter((k) => owner || (k !== 'sales' && k !== 'revenue'))
          .filter((k) => t(k).toLowerCase().includes(q.toLowerCase()))
          .map((k) => (
            <AdminLink
              onNavigate={close}
              className={link}
              href={href(k)}
              key={k}
            >
              {t(k)}
            </AdminLink>
          ))}
        {error && <p role="alert">{t('failure')}</p>}
        {(['users', 'books', 'generations'] as const).map((key) => {
          const matches = results.filter((row) => row.kind === key);
          if (!matches.length) return null;
          return (
            <section key={key}>
              <h3 className="px-3 py-1 text-xs text-muted-foreground">
                {t(key)}
              </h3>
              {matches.map((r) => (
                <AdminLink
                  onNavigate={close}
                  className={`${link} break-all`}
                  key={r.id}
                  href={
                    r.kind === 'generations'
                      ? href('generations', undefined, {
                          q: r.id,
                          detail: r.id,
                        })
                      : href(r.kind ?? '', r.id)
                  }
                >
                  {key === 'users' ? (
                    <Person row={r} id={r.id} person={people?.[r.id]} />
                  ) : (
                    r.title || r.id
                  )}
                </AdminLink>
              ))}
            </section>
          );
        })}
      </div>
    </DialogContent>
  );
}
