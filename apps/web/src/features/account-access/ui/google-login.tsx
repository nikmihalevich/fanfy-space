'use client';
import { useEffect, useState } from 'react';
import { googleRedirectSchema } from '@fanfy/api-contracts/session';
import { useCopy } from '@/shared/lib/i18n';
import {
  notifySessionChange,
  useGoogleLoginAvailable,
} from '@/shared/lib/session-events';
import { Button } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';
import { accessCopy } from '../config/messages';

export function GoogleLoginButton() {
  const enabled = useGoogleLoginAvailable();
  const t = useCopy(accessCopy);
  const [status, setStatus] = useState<'idle' | 'busy' | 'failed'>('idle');
  useEffect(() => {
    const reset = () => setStatus('idle');
    window.addEventListener('pageshow', reset);
    return () => window.removeEventListener('pageshow', reset);
  }, []);
  if (!enabled) return null;
  async function login() {
    setStatus('busy');
    try {
      const { pathname, search, hash } = window.location;
      const response = await fetch('/api/auth/google/start/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ returnTo: pathname + search + hash }),
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error();
      window.location.assign(
        googleRedirectSchema.parse(await response.json()).url,
      );
    } catch {
      setStatus('failed');
    }
  }
  return (
    <>
      <Button
        variant="outline"
        loading={status === 'busy'}
        onClick={() => void login()}
        leadingIcon={
          <svg aria-hidden="true" viewBox="0 0 18 18">
            <path
              fill="#4285F4"
              d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.258h2.909c1.702-1.567 2.683-3.875 2.683-6.614"
            />
            <path
              fill="#34A853"
              d="M9 18c2.43 0 4.467-.806 5.957-2.181l-2.909-2.258c-.806.54-1.837.859-3.048.859-2.344 0-4.328-1.583-5.036-3.711H.957v2.332A9 9 0 0 0 9 18"
            />
            <path
              fill="#FBBC05"
              d="M3.964 10.709A5.42 5.42 0 0 1 3.682 9c0-.593.102-1.17.282-1.709V4.959H.957A9 9 0 0 0 0 9c0 1.452.348 2.827.957 4.041z"
            />
            <path
              fill="#EA4335"
              d="M9 3.58c1.321 0 2.508.454 3.441 1.346l2.581-2.581C13.463.892 11.426 0 9 0A9 9 0 0 0 .957 4.959l3.007 2.332C4.672 5.163 6.656 3.58 9 3.58"
            />
          </svg>
        }
      >
        {t('google')}
      </Button>
      {status === 'failed' && <Notice role="alert">{t('failed')}</Notice>}
    </>
  );
}

export function GoogleLoginResult() {
  const t = useCopy(accessCopy);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const outcome = document.cookie.match(
      /(?:^|; )__Host-fnf_login=(ok|failed)(?:;|$)/,
    )?.[1];
    if (!outcome) return;
    document.cookie =
      '__Host-fnf_login=; Path=/; Secure; SameSite=Lax; Max-Age=0';
    if (outcome === 'ok') notifySessionChange();
    else queueMicrotask(() => setFailed(true));
  }, []);
  return failed ? <Notice role="alert">{t('failed')}</Notice> : null;
}
