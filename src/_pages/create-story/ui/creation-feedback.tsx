'use client';

import { CloudOff } from 'lucide-react';
import type { ReactNode } from 'react';

import { commonCopy, useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { Skeleton } from '@/shared/ui/skeleton';

import { formCopy } from '../config/form-copy';

export function CreationLoading({ children }: { children: ReactNode }) {
  return (
    <section aria-busy="true" className="space-y-5">
      <p role="status" className="text-sm text-muted-foreground">
        {children}
      </p>
      <div className="space-y-5 rounded-2xl border border-border bg-background p-5 sm:p-6">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    </section>
  );
}

export function CreationError({ retry }: { retry: () => void }) {
  const c = useCopy(commonCopy);
  const t = useCopy(formCopy);
  return (
    <section className="rounded-2xl border border-border bg-background px-5 sm:px-8">
      <p role="alert" className="sr-only">
        {c('loadError')}
      </p>
      <EmptyState
        icon={<CloudOff />}
        title={t('sessionError')}
        description={c('loadError')}
        className="mx-auto max-w-lg py-12 sm:py-16"
        action={
          <Button variant="outline" onClick={retry}>
            {c('retry')}
          </Button>
        }
      />
    </section>
  );
}
