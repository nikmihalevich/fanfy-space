'use client';

import {
  ReceiptText,
  Gift,
  LogIn,
  LogOut,
  BookOpen,
  ShieldCheck,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { workspaceSchema } from '@fanfy/api-contracts/authoring';
import type { AuthenticatedSession } from '@fanfy/api-contracts/session';
import { authoringRequest } from '@/shared/api';
import { GoogleLoginButton } from '@/features/account-access';
import { buyCopy, BuyChaptersLink } from '@/features/buy-chapters';
import { usePrivateResource } from '@/shared/lib/private-resource';
import {
  notifySessionChange,
  rememberSessionExpiry,
  useLocalLoginAvailable,
  useGoogleLoginAvailable,
} from '@/shared/lib/session-events';
import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { Button, buttonVariants } from '@/shared/ui/button';
import { Notice } from '@/shared/ui/notice';
import { NavigationLink } from '@/shared/ui/navigation-link';
import { Separator } from '@/shared/ui/separator';
import { LoadingPlaceholder } from '@/shared/ui/skeleton';
import { profileCopy } from './profile-copy';

async function loadBalance(signal: AbortSignal, session: AuthenticatedSession) {
  const workspace = await authoringRequest('workspace/', workspaceSchema, {
    signal,
  });
  if (workspace.accountId !== session.account.id)
    throw new Error('Сессия изменилась.');
  return workspace.balance;
}
const noContent = {
  parse(value: unknown) {
    if (value !== null) throw new Error('Некорректный ответ выхода.');
    return null;
  },
};

export function ProfileSession({ close }: { close: () => void }) {
  const t = useCopy(profileCopy);
  const sales = useCopy(buyCopy);
  const c = useCopy(commonCopy);
  const loginAvailable = useLocalLoginAvailable();
  const google = useGoogleLoginAvailable();
  const { resource, refresh, contentRef } = usePrivateResource(loadBalance);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function logout() {
    if (resource.status !== 'ready' || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await authoringRequest('logout/', noContent, {
        method: 'POST',
        body: {},
        csrf: resource.session.csrfToken,
      });
      rememberSessionExpiry(null);
      notifySessionChange();
      close();
    } catch {
      setFailed(true);
      notifySessionChange();
    } finally {
      setBusy(false);
    }
  }
  if (resource.status === 'loading')
    return (
      <LoadingPlaceholder
        label={t('checking')}
        minHeight={resource.reservedHeight}
      />
    );
  if (resource.status === 'error')
    return (
      <>
        <Notice role="alert">{t('checkError')}</Notice>
        <Button variant="outline" onClick={() => void refresh()}>
          {c('retry')}
        </Button>
      </>
    );
  if (resource.status === 'anonymous')
    return (
      <>
        <p className="font-medium">{t('guest')}</p>
        <div className="space-y-1 rounded-[var(--radius-md)] bg-muted p-3">
          <p className="flex items-center gap-2 font-semibold">
            <Gift aria-hidden className="size-4 shrink-0" />
            {t('gift')}
          </p>
          <p className="text-sm text-muted-foreground">{t('invitation')}</p>
        </div>
        {google ? (
          <GoogleLoginButton />
        ) : loginAvailable ? (
          <Link href="/dev/login/" className={buttonVariants()}>
            <LogIn aria-hidden="true" className="size-4" />
            {t('signIn')}
          </Link>
        ) : (
          <Button disabled leadingIcon={<LogIn />}>
            {t('signIn')}
          </Button>
        )}
        {!loginAvailable && !google && (
          <p className="text-sm text-muted-foreground">
            {t('loginUnavailable')}
          </p>
        )}
      </>
    );
  if (resource.status !== 'ready') return null;
  return (
    <div ref={contentRef} className="flex flex-col gap-[var(--space-16)]">
      {resource.session.account.email && (
        <p className="font-medium wrap-anywhere">
          {resource.session.account.email}
        </p>
      )}
      <Separator decorative />
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] bg-muted p-3">
        <dl>
          <dt className="text-sm text-muted-foreground">{t('remaining')}</dt>
          <dd className="text-xl font-semibold tabular-nums">
            {resource.data.availableChapters}
          </dd>
        </dl>
        <BuyChaptersLink balance onFollow={close} />
      </div>
      <NavigationLink
        href="/purchases/"
        onClick={close}
        prefetch={false}
        className={buttonVariants({ variant: 'outline' })}
      >
        <ReceiptText aria-hidden className="size-4" />
        {sales('history')}
      </NavigationLink>
      <Link
        href="/my-stories/"
        className={buttonVariants({ variant: 'outline' })}
      >
        <BookOpen aria-hidden="true" className="size-4" />
        {c('myStories')}
      </Link>
      {resource.session.account.canAccessAdmin && (
        <Link
          href="/admin/"
          target="_blank"
          rel="noopener noreferrer"
          prefetch={false}
          className={buttonVariants({ variant: 'outline' })}
        >
          <ShieldCheck aria-hidden="true" className="size-4" />
          {t('adminPanel')}
        </Link>
      )}
      <Separator decorative />
      <Button
        variant="ghost"
        leadingIcon={<LogOut />}
        className="justify-start"
        loading={busy}
        onClick={() => void logout()}
      >
        {t('signOut')}
      </Button>
      {failed && <Notice role="alert">{t('logoutError')}</Notice>}
    </div>
  );
}
