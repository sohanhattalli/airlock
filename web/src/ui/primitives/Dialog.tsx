import { Dialog as D } from 'radix-ui';
import { X } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../lib/cn';

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

/** A modal sheet: focus trapped, Escape closes, the title is announced. */
export function DialogContent({
  title,
  description,
  children,
  className,
  ...props
}: Omit<ComponentProps<typeof D.Content>, 'title'> & {
  title: ReactNode;
  description?: ReactNode;
}) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-[rgb(0_0_0/0.55)] data-[state=open]:animate-[fade-in_200ms_ease-out] data-[state=closed]:animate-[fade-out_140ms_ease-in]" />
      <D.Content
        className={cn(
          'surface-overlay fixed top-1/2 left-1/2 z-50 w-[min(32rem,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-sheet p-6 outline-none',
          'data-[state=open]:animate-[sheet-in_260ms_var(--ease-out-soft)] data-[state=closed]:animate-[fade-out_140ms_ease-in]',
          className,
        )}
        {...props}
      >
        <D.Title className="pr-8 text-title font-semibold text-fg">{title}</D.Title>
        {description ? (
          <D.Description className="mt-2 text-body text-fg-2">{description}</D.Description>
        ) : (
          <D.Description className="sr-only">{title}</D.Description>
        )}
        <div className="mt-5">{children}</div>
        <D.Close
          aria-label="Close"
          className="absolute top-4 right-4 grid size-8 place-items-center rounded-control text-fg-3 hover:bg-raised hover:text-fg"
        >
          <X className="size-4" aria-hidden="true" />
        </D.Close>
      </D.Content>
    </D.Portal>
  );
}
