'use client';

import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { X } from 'lucide-react';
import { useContext, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { twMerge } from 'tailwind-merge';

import { IconButton } from '../icon-button';
import { ModalContext } from '../../lib/modal-coordinator';
import { commonCopy, useCopy } from '../../lib/i18n';

export type DialogProps = Omit<BaseDialog.Root.Props, 'modal'>;

export function Dialog(props: DialogProps) {
  const coordinator = useContext(ModalContext);
  const [internalOpen, setInternalOpen] = useState(props.defaultOpen ?? false);
  const open = props.open ?? internalOpen;
  const release = useRef<(() => void) | null>(null);
  const openRef = useRef(open);

  useLayoutEffect(() => {
    openRef.current = open;
    if (open && !release.current)
      release.current = coordinator?.enter() ?? null;
  }, [coordinator, open]);
  useLayoutEffect(
    () => () => {
      release.current?.();
      release.current = null;
    },
    [coordinator],
  );

  return (
    <BaseDialog.Root
      {...props}
      modal
      onOpenChange={(next, details) => {
        props.onOpenChange?.(next, details);
        if (!details.isCanceled && props.open === undefined)
          setInternalOpen(next);
      }}
      onOpenChangeComplete={(next) => {
        if (!next && !openRef.current) {
          release.current?.();
          release.current = null;
        }
        props.onOpenChangeComplete?.(next);
      }}
    />
  );
}

export const DialogTrigger = BaseDialog.Trigger;
export const DialogClose = BaseDialog.Close;

export type DialogContentProps = {
  title: string;
  description?: ReactNode;
  leading?: ReactNode;
  align?: 'start' | 'center';
  placement?: 'center' | 'left' | 'right';
  showClose?: boolean;
  dimBackground?: boolean;
  className?: string;
  initialFocus?: BaseDialog.Popup.Props['initialFocus'];
  children?: ReactNode;
  actions?: ReactNode;
};

export function DialogContent({
  title,
  description,
  leading,
  align = 'start',
  placement = 'center',
  showClose = true,
  dimBackground = true,
  className,
  initialFocus,
  children,
  actions,
}: DialogContentProps) {
  const c = useCopy(commonCopy);
  const centered = align === 'center';
  const side = placement !== 'center';

  return (
    <BaseDialog.Portal>
      <BaseDialog.Backdrop
        className={twMerge(
          'fixed inset-0 z-50 min-h-dvh transition-opacity duration-200 ease-out data-ending-style:opacity-0 data-starting-style:opacity-0 supports-[-webkit-touch-callout:none]:absolute motion-reduce:transition-none',
          dimBackground && 'bg-[var(--color-overlay)]',
        )}
      />
      <BaseDialog.Viewport
        className={twMerge(
          'fixed inset-0 z-50 flex overflow-y-auto overscroll-contain',
          !side && 'p-[var(--space-16)]',
        )}
      >
        <BaseDialog.Popup
          aria-modal="true"
          initialFocus={initialFocus}
          className={twMerge(
            'box-border flex w-full shrink-0 flex-col border-border bg-background text-foreground shadow-[var(--shadow-floating)] transition-[opacity,translate,scale] duration-200 ease-out outline-none motion-reduce:transition-none',
            side
              ? 'h-dvh max-w-lg overflow-y-auto'
              : 'm-auto max-w-[440px] gap-[var(--space-20)] rounded-[var(--radius-lg)] border p-[var(--space-24)] data-ending-style:opacity-0 data-starting-style:opacity-0 motion-safe:data-ending-style:translate-y-[8px] motion-safe:data-ending-style:scale-[0.98] motion-safe:data-starting-style:translate-y-[8px] motion-safe:data-starting-style:scale-[0.98]',
            placement === 'right' &&
              'ml-auto border-l motion-safe:data-ending-style:translate-x-full motion-safe:data-starting-style:translate-x-full',
            placement === 'left' &&
              'mr-auto border-r motion-safe:data-ending-style:-translate-x-full motion-safe:data-starting-style:-translate-x-full',
            centered && 'relative',
            className,
          )}
        >
          <div
            className={
              side
                ? 'flex shrink-0 items-center border-b border-border px-5 py-4 sm:px-7'
                : 'flex items-start'
            }
          >
            <div
              className={twMerge(
                'flex min-w-0 flex-1 flex-col gap-[var(--space-4)]',
                centered && 'items-center gap-[var(--space-8)] text-center',
              )}
            >
              {centered && leading}
              <BaseDialog.Title
                className={twMerge(
                  'tracking-[var(--tracking-title)] [overflow-wrap:anywhere] [font:var(--type-title)]',
                  !centered && leading && 'flex items-start gap-2',
                )}
              >
                {!centered && leading && (
                  <span className="flex h-[1lh] shrink-0 items-center">
                    {leading}
                  </span>
                )}
                {title}
              </BaseDialog.Title>
              {description && (
                <BaseDialog.Description className="[overflow-wrap:anywhere] text-muted-foreground [font:var(--type-body-s)]">
                  {description}
                </BaseDialog.Description>
              )}
            </div>
            {showClose && (
              <BaseDialog.Close
                render={
                  <IconButton
                    aria-label={c('close')}
                    className={centered ? 'absolute top-4 right-4' : undefined}
                  >
                    <X strokeWidth={1.5} />
                  </IconButton>
                }
              />
            )}
          </div>
          {children}
          {actions && (
            <div className="flex flex-wrap justify-end gap-[var(--space-8)]">
              {actions}
            </div>
          )}
        </BaseDialog.Popup>
      </BaseDialog.Viewport>
    </BaseDialog.Portal>
  );
}
