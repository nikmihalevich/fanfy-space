import { useEffect, useRef, useState } from 'react';
import { Button } from '@/shared/ui/button';
import { subscribeAccessCheck } from '@/shared/lib/session-events';
import { denied, reveal } from '../api/console';
import { href } from '../model/navigation';
import { t } from '../config/labels';
import { usePeople } from './person';
import type { Context } from './controls';

export function ContactActions({ id, email }: { id: string; email?: string }) {
  const { masked } = usePeople();
  const [notice, setNotice] = useState<'copiedValue' | 'copyFailed'>();
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice('copiedValue');
    } catch {
      setNotice('copyFailed');
    }
  }
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(undefined), 2000);
    return () => clearTimeout(timer);
  }, [notice]);
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {email && !masked && (
        <Button variant="outline" onClick={() => void copy(email)}>
          {t('copyEmail')}
        </Button>
      )}
      <Button
        variant="outline"
        onClick={() =>
          void copy(new URL(href('users', id), location.origin).href)
        }
      >
        {t('copyLink')}
      </Button>
      <span role="status">{notice && t(notice)}</span>
    </div>
  );
}

// Состояние раскрытия принадлежит только открытой карточке. При смене цели,
// оператора или режима приватности родитель размонтирует этот компонент.
export function Disclosure({ id, context }: { id: string; context: Context }) {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'loading' | 'failure'>();
  const active = useRef<AbortController | null>(null);
  function hide() {
    active.current?.abort();
    active.current = null;
    setEmail('');
    setState(undefined);
  }
  useEffect(() => {
    const stop = subscribeAccessCheck(hide);
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('pagehide', hide);
    return () => {
      stop();
      active.current?.abort();
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', hide);
    };
  }, []);
  useEffect(() => {
    if (!email) return;
    const timer = setTimeout(hide, 30000);
    return () => clearTimeout(timer);
  }, [email]);
  async function show() {
    if (active.current) return;
    const request = new AbortController();
    active.current = request;
    setState('loading');
    try {
      const value = await reveal(
        id,
        context.data.actor,
        context.csrf,
        request.signal,
      );
      if (request.signal.aborted) return;
      setEmail(value);
      setState(undefined);
    } catch (error) {
      if (request.signal.aborted) return;
      active.current = null;
      if (denied(error)) context.clear();
      else setState('failure');
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {email ? (
        <>
          <strong>{email}</strong>
          <Button variant="ghost" onClick={hide}>
            {t('hideEmail')}
          </Button>
        </>
      ) : (
        <Button variant="outline" loading={state === 'loading'} onClick={show}>
          {t('revealOnce')}
        </Button>
      )}
      {state === 'failure' && <span role="alert">{t(state)}</span>}
      <ContactActions id={id} email={email} />
    </div>
  );
}
