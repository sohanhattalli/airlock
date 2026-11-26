import { Popover as P } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';

export const Popover = P.Root;
export const PopoverTrigger = P.Trigger;
export const PopoverClose = P.Close;

/** Popover panel on the overlay layer, portalled, with a short fade and rise from its side. */
export function PopoverContent({
  className,
  sideOffset = 10,
  align = 'end',
  ...props
}: ComponentProps<typeof P.Content>) {
  return (
    <P.Portal>
      <P.Content
        sideOffset={sideOffset}
        align={align}
        collisionPadding={16}
        className={cn(
          'surface-overlay z-50 w-[min(22rem,calc(100vw-32px))] rounded-card p-4 text-fg outline-none',
          'data-[state=open]:animate-[pop-in_200ms_var(--ease-out-soft)] data-[state=closed]:animate-[pop-out_120ms_ease-in]',
          className,
        )}
        {...props}
      />
    </P.Portal>
  );
}
