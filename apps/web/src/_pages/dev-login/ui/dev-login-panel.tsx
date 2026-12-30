'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  authenticatedSessionSchema,
  sessionResponseSchema,
} from '@fanfy/api-contracts/session';
import type { AuthenticatedSession } from '@fanfy/api-contracts/session';
import { Button, buttonVariants } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';
import {
  notifySessionChange,
  rememberSessionExpiry,
} from '@/shared/lib/session-events';

const bridge = '/api/dev/auth/';

export function DevLoginPanel({ stage = false }: { stage?: boolean }) {
  const token = useRef('');
  const [hasToken, setHasToken] = useState(false);
  const [session, setSession] = useState<AuthenticatedSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('Проверяем текущую сессию…');
  const [failed, setFailed] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    function captureLink() {
      if (!location.hash) return;
      const candidate = location.hash.slice(1);
      history.replaceState(history.state, '', location.pathname);
      token.current = /^[A-Za-z0-9_-]{43}$/.test(candidate) ? candidate : '';
      setHasToken(Boolean(token.current));
    }
    captureLink();
    window.addEventListener('hashchange', captureLink);
    let active = true;
    async function check() {
      try {
        const response = await fetch(`${bridge}session/`, {
          cache: 'no-store',
        });
        if (!response.ok) throw new Error();
        const current = sessionResponseSchema.parse(await response.json());
        if (!active) return;
        if (current.account) {
          setSession(current);
          setMessage('Сессия активна. Можно перейти к своим историям.');
        } else {
          setMessage(
            stage
              ? 'Подтвердите вход кнопкой. Если ссылки нет, запросите её у администратора стенда.'
              : 'Вход выполняется только после нажатия кнопки. Если ссылки нет, создайте новую командой npm run server:dev:login.',
          );
        }
      } catch {
        if (active) {
          setFailed(true);
          setMessage(
            'Не удалось проверить сессию. Проверьте API и обновите страницу; при необходимости получите новую ссылку.',
          );
        }
      } finally {
        if (active) setChecking(false);
      }
    }
    void check();
    return () => {
      active = false;
      window.removeEventListener('hashchange', captureLink);
    };
  }, [stage]);

  async function login() {
    if (busy || !token.current) return;
    setBusy(true);
    setFailed(false);
    setMessage('Выполняем вход…');
    // Не повторяем неизвестный обмен автоматически и не сохраняем секрет в storage.
    const secret = token.current;
    token.current = '';
    try {
      const response = await fetch(`${bridge}login/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: secret }),
      });
      if (!response.ok) throw new Error();
      const issued = authenticatedSessionSchema.parse(await response.json());
      const check = await fetch(`${bridge}session/`, { cache: 'no-store' });
      if (!check.ok) throw new Error();
      const persisted = sessionResponseSchema.parse(await check.json());
      if (!persisted.account || persisted.account.id !== issued.account.id)
        throw new Error();
      setSession(persisted);
      rememberSessionExpiry(persisted.expiresAt);
      notifySessionChange();
      setMessage(
        'Вход выполнен. Можно перейти к своим историям; профиль показывает настоящий баланс.',
      );
    } catch {
      setFailed(true);
      setMessage(
        'Вход не подтверждён: ссылка могла истечь или уже использоваться, API либо cookie недоступны. Обновите страницу для проверки сессии; новый вход — только по новой ссылке.',
      );
    } finally {
      setHasToken(false);
      setBusy(false);
    }
  }

  async function logout() {
    if (!session || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch(`${bridge}logout/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': session.csrfToken,
        },
        body: '{}',
      });
      if (response.status !== 204) throw new Error();
      setSession(null);
      rememberSessionExpiry(null);
      notifySessionChange();
      setMessage(
        'Текущая сессия завершена. Другие браузеры остаются в аккаунте.',
      );
    } catch {
      setFailed(true);
      setMessage(
        'Не удалось подтвердить выход. Обновите страницу для проверки состояния сессии.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="space-y-4"
      aria-label={
        stage
          ? 'Подтверждение тестового входа'
          : 'Подтверждение локального входа'
      }
    >
      <Notice
        tone={failed ? 'danger' : 'neutral'}
        role={failed ? 'alert' : 'status'}
      >
        {message}
      </Notice>
      {session && (
        <p className="text-sm break-all">Аккаунт: {session.account.id}</p>
      )}
      <div className="flex flex-wrap gap-3">
        {hasToken && (
          <Button
            onClick={login}
            disabled={checking}
            loading={busy}
            loadingLabel="Входим"
          >
            Войти в тестовый аккаунт
          </Button>
        )}
        {session && (
          <Button
            variant="outline"
            onClick={logout}
            loading={busy}
            loadingLabel="Выходим"
          >
            Выйти из этой сессии
          </Button>
        )}
        <Link href="/" className={buttonVariants({ variant: 'ghost' })}>
          На главную
        </Link>
        {session && (
          <Link href="/my-stories/" className={buttonVariants()}>
            Мои истории
          </Link>
        )}
      </div>
    </section>
  );
}
