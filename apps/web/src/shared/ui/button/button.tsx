import type { ComponentProps } from 'react';
import type { ReactNode } from 'react';
import { LoaderCircle } from 'lucide-react';

import { commonCopy, Text } from '../../lib/i18n';
import { buttonVariants } from './button-variants';
import type { ButtonSize, ButtonVariant } from './button-variants';

export type ButtonProps = ComponentProps<'button'> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  loadingLabel?: string;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
};

export function Button({
  type = 'button',
  variant,
  size,
  loading = false,
  loadingLabel,
  disabled,
  className,
  children,
  leadingIcon,
  trailingIcon,
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading ? true : props['aria-busy']}
      data-loading={loading || undefined}
      className={buttonVariants({ variant, size, className })}
    >
      {loading && (
        <span
          aria-hidden="true"
          className="inline-flex size-4 shrink-0 [&_svg]:size-full"
        >
          <LoaderCircle
            className="animate-spin motion-reduce:animate-none"
            strokeWidth={2.25}
          />
        </span>
      )}
      {!loading && leadingIcon && (
        <span
          aria-hidden="true"
          className="inline-flex size-4 shrink-0 [&_svg]:size-full"
        >
          {leadingIcon}
        </span>
      )}
      {children}
      {!loading && trailingIcon && (
        <span
          aria-hidden="true"
          className="inline-flex size-4 shrink-0 [&_svg]:size-full"
        >
          {trailingIcon}
        </span>
      )}
      {loading && (
        <span className="sr-only">
          {' '}
          — {loadingLabel ?? <Text catalog={commonCopy} id="loadingShort" />}
        </span>
      )}
    </button>
  );
}
