import { Dialog as D } from 'radix-ui';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

/**
 * A panel that slides in from the right (a bottom sheet below 640 px). Radix Dialog underneath:
 * focus is trapped, Escape closes it and focus returns to the control that opened it.
 */
export function Drawer({
  open,
  onOpenChange,
  title,
  description,
  children,
  className,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-[rgb(0_0_0/0.5)] data-[state=closed]:animate-[fade-out_140ms_ease-in] data-[state=open]:animate-[fade-in_200ms_ease-out]" />
        <D.Content
          className={cn(
            'surface-overlay fixed z-50 flex flex-col outline-none',
            'inset-x-0 bottom-0 max-h-[88dvh] rounded-t-sheet sm:inset-y-0 sm:right-0 sm:left-auto sm:max-h-none sm:w-[min(36rem,100vw)] sm:rounded-none sm:rounded-l-sheet',
            'data-[state=open]:animate-[drawer-in_280ms_var(--ease-out-soft)] data-[state=closed]:animate-[fade-out_140ms_ease-in]',
            className,
          )}
        >
          <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
            <div>
              <D.Title className="text-title font-semibold text-fg">{title}</D.Title>
              {description ? (
                <D.Description className="mt-1 text-caption text-fg-2">{description}</D.Description>
              ) : (
                <D.Description className="sr-only">{title}</D.Description>
              )}
            </div>
            <D.Close
              aria-label="Close"
              className="grid size-8 shrink-0 place-items-center rounded-control text-fg-3 hover:bg-raised hover:text-fg"
            >
              <X className="size-4" aria-hidden="true" />
            </D.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6">{children}</div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
