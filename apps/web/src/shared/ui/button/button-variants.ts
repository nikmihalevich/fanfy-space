import { cn } from '../../lib/classnames';
import { cva } from 'class-variance-authority';

const variants = {
  primary:
    'bg-primary text-primary-foreground hover:not-disabled:bg-primary-hover',
  accent:
    'bg-accent-solid text-accent-foreground hover:not-disabled:bg-accent-hover',
  outline:
    'border-border bg-background text-foreground hover:not-disabled:bg-muted-hover focus-visible:border-accent',
  ghost:
    'bg-transparent text-foreground hover:not-disabled:bg-muted-hover focus-visible:bg-background',
  destructive:
    'bg-destructive text-destructive-foreground hover:not-disabled:bg-destructive-hover',
};

const sizes = {
  default: 'min-h-11 px-4 py-2 text-sm',
  small: 'min-h-11 px-3 py-2 text-sm',
  large: 'min-h-12 px-6 py-3 text-base',
  'extra-small': 'min-h-11 rounded-lg px-2.5 py-2 text-sm',
};

const classes = cva(
  'interaction-transition box-border inline-flex cursor-pointer items-center justify-center gap-2 rounded-[var(--radius-md)] border border-transparent text-center font-medium focus-visible:shadow-[var(--shadow-focus)] focus-visible:outline-2 focus-visible:outline-transparent disabled:cursor-not-allowed disabled:opacity-50 disabled:data-[loading=true]:opacity-80 [&[hidden]]:hidden',
  {
    variants: { variant: variants, size: sizes },
    defaultVariants: { variant: 'primary', size: 'default' },
  },
);

export type ButtonVariant = keyof typeof variants;
export type ButtonSize = keyof typeof sizes;

export function buttonVariants({
  variant = 'primary',
  size = 'default',
  className,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
} = {}) {
  return cn(classes({ variant, size }), className);
}
