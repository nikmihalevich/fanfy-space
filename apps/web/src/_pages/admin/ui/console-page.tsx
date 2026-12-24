'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { redirect, usePathname, useSearchParams } from 'next/navigation';
import { RefreshCw } from 'lucide-react';
import type { ConsoleQuery } from '@fanfy/api-contracts/admin';
import { Button } from '@/shared/ui/button';
import { t } from '../config/labels';
import { route, href, inStudio, type Section } from '../model/navigation';
import { useConsole } from '../model/use-console';
import { AdminPage } from './admin-page';
import { Shell } from './shell';
import { PeopleContext } from './person';
import { Records } from './records';
import { Overview } from './overview';
import { SalesAccess } from './sales-access';
import { Sales } from './sales/sales';
import { Orders, Revenue } from './sales/reports';
import { Recommendations } from './recommendations';
import { Monitor } from './monitor';
import { Studio } from './ai/studio';
import { Feedback } from './loading';
import styles from './transition.module.css';

export function ConsolePage() {
  const path = usePathname(),
    search = useSearchParams().toString();
  const { section, query, detail } = useMemo(
    () => route(path, search),
    [path, search],
  );
  if (!query) redirect(href(section));
  return (
    <Workspace
      scope={`${path}:${query.section}:${query.operation}`}
      section={section}
      query={query}
      detail={detail}
    />
  );
}
function Workspace({
  scope,
  section,
  query: routeQuery,
  detail,
}: {
  scope: string;
  section: Section;
  query: ConsoleQuery;
  detail: string | null;
}) {
  const {
    snapshot,
    error,
    refresh,
    clear,
    interval,
    paused,
    pause,
    loading,
    query,
    searchEmail,
    masked,
    togglePrivacy,
  } = useConsole(routeQuery, scope);
  const [message, setMessage] = useState<ConsoleQuery>();
  const ready = snapshot?.scope === scope;
  useEffect(() => {
    if (!ready) return;
    const scroll = history.state?.adminScroll;
    window.scrollTo(0, scroll ?? 0);
    function save() {
      history.replaceState(
        { ...history.state, adminScroll: window.scrollY },
        '',
      );
    }
    window.addEventListener('pagehide', save);
    window.addEventListener('fanfy:admin-navigation', save);
    return () => {
      window.removeEventListener('pagehide', save);
      window.removeEventListener('fanfy:admin-navigation', save);
    };
  }, [ready, scope]);
  if (error === 'login') redirect('/');
  if (!snapshot && !error)
    return (
      <main lang="ru">
        <Feedback initial />
      </main>
    );
  if (!snapshot)
    return (
      <main lang="ru" className="mx-auto grid max-w-md gap-4 p-8">
        <p role="status">{t(error ?? 'loading')}</p>
        {error && <Button onClick={refresh}>{t('refresh')}</Button>}
        <Link href="/">{t('site')}</Link>
      </main>
    );
  const { data, csrf, time } = snapshot;
  const context = {
    data,
    query,
    csrf,
    clear,
    saved: () => {
      setMessage(query);
      refresh();
    },
  };
  return (
    <PeopleContext value={{ data, masked, togglePrivacy }}>
      <Shell
        key={data.actor}
        section={section}
        data={data}
        clear={clear}
        failed={!!error}
      >
        {(section !== 'dictionary' || !ready) && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">
              {inStudio(section) ? 'AI-студия' : t(section)}
            </h1>
            {ready && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span>{time}</span>
                {!!interval && (
                  <Button variant="ghost" onClick={() => pause(!paused)}>
                    {t(paused ? 'resume' : 'pause')} · {interval / 1000}
                  </Button>
                )}
                <Button
                  variant="outline"
                  aria-label={t('refresh')}
                  onClick={refresh}
                >
                  <RefreshCw
                    size={16}
                    className={
                      loading === 'auto'
                        ? 'motion-safe:animate-spin motion-safe:[animation-delay:150ms]'
                        : undefined
                    }
                  />
                </Button>
              </div>
            )}
          </div>
        )}
        {error && (
          <p role="alert">
            {t(section === 'monitor' && ready ? 'outdated' : error)}{' '}
            <Button onClick={refresh}>{t('refresh')}</Button>
          </p>
        )}
        {message === query && <p role="status">{t('saved')}</p>}
        {section === 'monitor' &&
          data.aiWarnings?.map((w) => (
            <p role="status" key={w}>
              {w}
            </p>
          ))}
        {!error && (!ready || (loading && section !== 'dictionary')) && (
          <Feedback
            key={`loading:${scope}`}
            background={ready && loading === 'auto'}
            section={ready ? undefined : section}
          />
        )}
        {ready && (
          <div
            key={scope}
            className={`${styles.content} min-w-0 space-y-5`}
            aria-busy={!!loading}
          >
            {section === 'dictionary' ? (
              <AdminPage
                changed={refresh}
                access={{ actor: data.actor, csrf, clear }}
                pending={data.pending}
              />
            ) : section === 'orders' ? (
              <Orders {...context} />
            ) : section === 'revenue' && data.revenue ? (
              <Revenue report={data.revenue} query={query} />
            ) : section === 'sales' && data.catalog && data.sales ? (
              <Sales
                context={context}
                catalog={data.catalog}
                revision={data.sales.revision}
              />
            ) : data.overview ? (
              <>
                {!!data.recommendations?.length && (
                  <Recommendations
                    actor={data.actor}
                    items={data.recommendations}
                  />
                )}
                <Overview
                  data={data.overview}
                  query={query}
                  pending={data.pending}
                />
                {data.sales && (
                  <SalesAccess key={data.sales.revision} context={context} />
                )}
              </>
            ) : inStudio(section) ? (
              <Studio {...context} refresh={refresh} />
            ) : section === 'monitor' ? (
              <Monitor data={data} days={query.days} apiMs={snapshot.apiMs} />
            ) : (
              <Records {...context} detail={detail} searchEmail={searchEmail} />
            )}
          </div>
        )}
      </Shell>
    </PeopleContext>
  );
}
