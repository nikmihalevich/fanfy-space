'use client';

import { Popover as BasePopover } from '@base-ui/react/popover';
import { twMerge } from 'tailwind-merge';

export function Popover(props: Omit<BasePopover.Root.Props, 'modal'>) {
  return <BasePopover.Root {...props} modal={false} />;
}

export const PopoverTrigger = BasePopover.Trigger;
export const PopoverTitle = BasePopover.Title;
export const PopoverDescription = BasePopover.Description;
export const PopoverClose = BasePopover.Close;

type PopoverContentProps = Omit<BasePopover.Popup.Props, 'className'> & {
  className?: string;
  side?: BasePopover.Positioner.Props['side'];
  align?: BasePopover.Positioner.Props['align'];
  sideOffset?: number;
};

export function PopoverContent({
  className,
  side = 'bottom',
  align = 'start',
  sideOffset = 4,
  ...props
}: PopoverContentProps) {
  return (
    <BasePopover.Portal>
      <BasePopover.Positioner
        side={side}
        align={align}
        sideOffset={sideOffset}
        collisionPadding={8}
        className="z-50 max-w-[var(--available-width)] outline-none"
      >
        <BasePopover.Popup
          {...props}
          className={twMerge(
            'box-border max-h-[var(--available-height)] w-[320px] max-w-[var(--available-width)] origin-[var(--transform-origin)] overflow-y-auto rounded-[var(--radius-md)] border border-border bg-background p-[var(--space-16)] [overflow-wrap:anywhere] text-foreground shadow-[var(--shadow-floating)] transition-[opacity,scale] duration-150 ease-out outline-none [font:var(--type-body-s)] data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0 motion-reduce:transition-none',
            className,
          )}
        />
      </BasePopover.Positioner>
    </BasePopover.Portal>
  );
}
