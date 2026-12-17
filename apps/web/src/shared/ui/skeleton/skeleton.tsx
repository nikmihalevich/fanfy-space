import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export type SkeletonProps = {
  className?: string;
};

export function Skeleton({ className }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={twMerge(
        clsx(
          'rounded-[var(--radius-xs)] bg-muted motion-safe:animate-pulse',
          className,
        ),
      )}
    />
  );
}
