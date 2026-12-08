import type { ReactNode } from 'react';

import { Skeleton } from '@/shared/ui/skeleton';

export function MetadataLoading({ children }: { children: ReactNode }) {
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
