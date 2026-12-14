import { clsx } from 'clsx';
import * as React from 'react';
import { twMerge } from 'tailwind-merge';

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  function Input({ className, ...props }, ref) {
    return (
      <input
        {...props}
        ref={ref}
        className={twMerge(
          clsx(
            'box-border h-[36px] w-full min-w-0 rounded-[var(--radius-md)] border border-border bg-background px-[12px] font-sans text-[14px]/[20px] font-normal text-foreground placeholder:text-muted-foreground placeholder:opacity-100 hover:not-disabled:not-focus:border-dot focus:border-accent focus:shadow-[var(--shadow-focus)] focus:outline-2 focus:outline-transparent disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground disabled:opacity-50 aria-[invalid=true]:border-destructive aria-[invalid=true]:hover:border-destructive aria-[invalid=true]:focus:border-destructive [&[readonly]]:bg-muted',
            'pointer-coarse:min-h-11 pointer-coarse:text-base',
            className,
          ),
        )}
      />
    );
  },
);
