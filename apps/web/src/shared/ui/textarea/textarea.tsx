import { clsx } from 'clsx';
import * as React from 'react';
import { twMerge } from 'tailwind-merge';

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  function Textarea({ className, ...props }, ref) {
    return (
      <textarea
        {...props}
        ref={ref}
        className={twMerge(
          clsx(
            'box-border h-[80px] w-full min-w-0 resize-y overflow-auto rounded-[var(--radius-md)] border border-border bg-background px-[12px] py-[8px] font-sans text-[14px]/[20px] font-normal text-foreground placeholder:text-muted-foreground placeholder:opacity-100 focus:border-accent focus:shadow-[var(--shadow-focus)] focus:outline-2 focus:outline-transparent disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground disabled:opacity-50 aria-[invalid=true]:border-destructive aria-[invalid=true]:focus:border-destructive',
            'pointer-coarse:text-base',
            className,
          ),
        )}
      />
    );
  },
);
