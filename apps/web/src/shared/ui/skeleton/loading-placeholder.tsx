import type { ReactNode } from 'react';
import { Skeleton } from './skeleton';

export function LoadingPlaceholder({
  label,
  children,
  minHeight,
}: {
  label: string;
  children?: ReactNode;
  minHeight?: number;
}) {
  return (
    <section aria-busy="true" style={{ minHeight }}>
      <span role="status" className="sr-only">
        {label}
      </span>
      <div
        aria-hidden="true"
        className="transition-opacity delay-250 duration-100 motion-reduce:duration-[1ms] starting:opacity-0"
      >
        {children ?? (
          <div className="space-y-4">
            <Skeleton className="h-6 w-1/2" />
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        )}
      </div>
    </section>
  );
}
