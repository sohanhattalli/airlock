import { Tooltip as T } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export const TooltipProvider = T.Provider;

/** A short text tooltip on hover and keyboard focus. Never the only place information lives. */
export function Tooltip({
  label,
  children,
  side = 'top',
  className,
}: {
  label: ReactNode;
  children: ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
  className?: string;
}) {
  return (
    <T.Root delayDuration={250}>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content
          side={side}
          sideOffset={8}
          collisionPadding={12}
          className={cn(
            'surface-overlay z-50 max-w-64 rounded-control px-2.5 py-1.5 text-caption text-fg',
            'data-[state=delayed-open]:animate-[pop-in_160ms_var(--ease-out-soft)]',
            className,
          )}
        >
          {label}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}
