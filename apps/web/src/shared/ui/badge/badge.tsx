import { clsx } from 'clsx';
import * as React from 'react';
import { twMerge } from 'tailwind-merge';

export type BadgeProps = Omit<
  React.HTMLAttributes<HTMLSpanElement>,
  'children'
> & {
  children: string;
  variant?: 'default' | 'outline' | 'accent' | 'destructive';
};

export const Badge = React.forwardRef<HTMLSpanElement, BadgeProps>(
  function Badge({ children, variant = 'default', className, ...props }, ref) {
    return (
      <span
        {...props}
        ref={ref}
        className={twMerge(
          clsx(
            'box-border inline-block min-h-[24px] max-w-full rounded-[var(--radius-sm)] px-[var(--space-8)] align-middle font-sans text-[13px]/[20px] font-medium [overflow-wrap:anywhere]',
            {
              'bg-muted py-[2px] text-foreground': variant === 'default',
              'border border-border bg-transparent py-px text-muted-foreground':
                variant === 'outline',
              'bg-[var(--color-accent-soft)] py-[2px] text-accent':
                variant === 'accent',
              'border border-destructive bg-transparent py-px text-destructive':
                variant === 'destructive',
            },
            className,
          ),
        )}
      >
        {children}
      </span>
    );
  },
);
