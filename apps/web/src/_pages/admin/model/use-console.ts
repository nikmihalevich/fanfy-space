import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ConsoleQuery } from '@fanfy/api-contracts/admin';
import { subscribeAccessCheck } from '@/shared/lib/session-events';
import { fetchConsole, denied } from '../api/console';
import { delay } from './navigation';
import { privateMode, remember } from './table-preferences';
import { userSearch } from './user-search';

type Snapshot = Awaited<ReturnType<typeof fetchConsole>>;
export function useConsole(route: ConsoleQuery, scope: string = route.section) {
  const [snapshot, setSnapshot] = useState<
    Snapshot & { scope: string; days: number; receivedAt: number }
  >();
  // Адрес живёт только в текущем списке и не переносится в сессию другого администратора.
  const [masked, setMasked] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [lookup, setLookup] = useState<{
    fields: Partial<ConsoleQuery>;
    actor: string;
  }>();
  if (lookup && (route.section !== 'users' || route.q)) setLookup(undefined);
  const query = useMemo(
    () => (lookup ? { ...route, ...lookup.fields } : route),
    [route, lookup],
  );
  function searchEmail(email: string) {
    const fields = userSearch(email, !!snapshot?.data.actorOwner, masked);
    setLookup(
      fields && snapshot ? { fields, actor: snapshot.data.actor } : undefined,
    );
  }
  const [failure, setFailure] = useState<{
    query: ConsoleQuery;
    reason: 'login' | 'failure';
  }>();
  const [loading, setLoading] = useState<'manual' | 'auto'>();
  const access = useRef<{ actor: string; csrf: string } | undefined>(undefined);
  const [pausedScope, setPaused] = useState<string>();
  const paused = pausedScope === scope;
  const suspended = useRef<string | undefined>(undefined);
  const active = useRef<AbortController | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const [epoch, setEpoch] = useState(0);
  const revoked = useRef(false);
  const operator = useRef<string | undefined>(undefined);
  function togglePrivacy() {
    if (!snapshot) return;
    remember(snapshot.data.actor, 'mask', masked ? '0' : '1');
    setMasked(!masked);
    setLookup(undefined);
    active.current?.abort();
    refresh();
  }
  const refresh = useCallback(() => {
    revoked.current = false;
    setEpoch((n) => n + 1);
  }, []);
  const clear = useCallback(() => {
    active.current?.abort();
    window.clearTimeout(timer.current);
    access.current = undefined;
    revoked.current = true;
    operator.current = undefined;
    setMasked(true);
    setLookup(undefined);
    setSnapshot(undefined);
    setLoading(undefined);
    setFailure({ query: route, reason: 'login' });
  }, [route]);
  const interval =
    query.section === 'testing' &&
    snapshot?.data.studio?.calls.some((c) =>
      ['queued', 'running'].includes(c.status),
    )
      ? 2000
      : delay(query.section);
  function pause(value: boolean) {
    suspended.current = value ? scope : undefined;
    setPaused(suspended.current);
    if (value) window.clearTimeout(timer.current);
    else refresh();
  }
  useEffect(() => {
    function stop() {
      active.current?.abort();
      window.clearTimeout(timer.current);
    }
    async function load(mode: 'manual' | 'auto' | 'verify' = 'manual') {
      stop();
      if (document.hidden) return;
      if (revoked.current && mode !== 'verify') return;
      active.current = new AbortController();
      const { signal } = active.current;
      setLoading(mode === 'manual' ? 'manual' : 'auto');
      if (query.section !== 'monitor') setFailure(undefined);
      try {
        const result = await fetchConsole(
          query,
          signal,
          mode === 'verify' ? undefined : access.current,
          lookup?.actor,
        );
        if (signal.aborted) return;
        revoked.current = false;
        if (operator.current !== result.data.actor) {
          operator.current = result.data.actor;
          setMasked(privateMode(result.data.actor));
        }
        access.current = { actor: result.data.actor, csrf: result.csrf };
        setVerifying(false);
        setFailure(undefined);
        setSnapshot({
          ...result,
          scope,
          days: query.days,
          receivedAt: Date.now(),
        });
      } catch (e) {
        if (signal.aborted) return;
        if (denied(e)) {
          clear();
          return;
        }
        setFailure({ query, reason: 'failure' });
      }
      setLoading(undefined);
      if (interval && suspended.current !== scope)
        timer.current = window.setTimeout(() => void load('auto'), interval);
    }
    const unsubscribe = subscribeAccessCheck(() => {
      access.current = undefined;
      setVerifying(true);
      void load('verify');
    });
    function hide() {
      if (document.hidden) {
        stop();
        setVerifying(true);
      }
    }
    document.addEventListener('visibilitychange', hide);
    void load();
    return () => {
      unsubscribe();
      stop();
      document.removeEventListener('visibilitychange', hide);
    };
  }, [query, epoch, interval, clear, scope, lookup]);
  return {
    snapshot,
    query,
    searchEmail,
    masked: masked || verifying,
    togglePrivacy,
    loading,
    error:
      failure?.reason === 'login' ||
      failure?.query === query ||
      (query.section === 'monitor' && failure?.query.section === 'monitor')
        ? failure.reason
        : undefined,
    refresh,
    clear,
    interval,
    paused,
    pause,
  };
}
