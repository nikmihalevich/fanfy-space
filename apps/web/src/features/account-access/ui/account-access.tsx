'use client';

import Link from 'next/link';
import { KeyRound } from 'lucide-react';
import { useCopy } from '@/shared/lib/i18n';
import { useLocalLoginAvailable } from '@/shared/lib/session-events';
import { Button, buttonVariants } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { accessCopy } from '../config/messages';
import { LoadingPlaceholder } from '@/shared/ui/skeleton';
import { GoogleLoginButton } from './google-login';

export function AccountAccess({
  status,
  retry,
}: {
  status: 'loading' | 'anonymous' | 'error';
  retry: () => void;
}) {
  const t = useCopy(accessCopy);
  const loginAvailable = useLocalLoginAvailable();
  if (status === 'loading') return <LoadingPlaceholder label={t('checking')} />;
  return (
    <section className="rounded-2xl border border-border bg-background px-5 sm:px-8">
      <EmptyState
        icon={<KeyRound />}
        title={t(status === 'anonymous' ? 'title' : 'error')}
        description={t(status === 'anonymous' ? 'hint' : 'errorHint')}
        className="mx-auto max-w-lg py-12"
        action={
          <div className="flex flex-wrap justify-center gap-3">
            {status === 'anonymous' && <GoogleLoginButton />}
            {status === 'anonymous' && loginAvailable && (
              <Link href="/dev/login/" className={buttonVariants()}>
                {t('login')}
              </Link>
            )}
            <Button variant="outline" onClick={retry}>
              {t('retry')}
            </Button>
          </div>
        }
      />
    </section>
  );
}
