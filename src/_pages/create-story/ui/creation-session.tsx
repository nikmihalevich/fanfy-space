'use client';

import { useEffect } from 'react';
import { KeyRound } from 'lucide-react';

import { ApiError, getAccount } from '@/shared/api';
import { useCopy } from '@/shared/lib/i18n';
import { useResource } from '@/shared/lib/use-resource';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';

import { CreationForm } from './creation-form';
import { CreationError, CreationLoading } from './creation-feedback';
import { formCopy } from '../config/form-copy';

export function CreationSession() {
  const t = useCopy(formCopy);
  const { resource, retry } = useResource(getAccount);
  useEffect(() => {
    window.addEventListener('focus', retry);
    return () => window.removeEventListener('focus', retry);
  }, [retry]);
  if (resource.status === 'loading')
    return <CreationLoading>{t('sessionLoading')}</CreationLoading>;
  if (resource.status === 'error') {
    if (resource.error instanceof ApiError && resource.error.status === 401) {
      return (
        <section className="space-y-4 rounded-2xl border border-border bg-background p-6 sm:p-8">
          <EmptyState
            icon={<KeyRound />}
            title={t('sessionRequired')}
            description={t('sessionHint')}
            className="mx-auto max-w-lg py-6"
            action={
              <Button variant="outline" onClick={retry}>
                {t('checkSession')}
              </Button>
            }
          />
          <p className="border-t border-border pt-4 text-sm text-muted-foreground">
            {t('localSession')} <code>npm run backend:session</code>.{' '}
            {t('noLogin')}
          </p>
        </section>
      );
    }
    return <CreationError retry={retry} />;
  }
  return (
    <CreationForm
      key={resource.data.id}
      accountId={resource.data.id}
      invalidateSession={retry}
    />
  );
}
