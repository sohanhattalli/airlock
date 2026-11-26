import { Accordion as A } from 'radix-ui';
import { Plus } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../lib/cn';

/** Accessible accordion root (Radix): arrow keys move between headers, Enter and Space toggle. */
export function Accordion({ className, ...props }: ComponentProps<typeof A.Root>) {
  return (
    <A.Root className={cn('divide-y divide-line border-y border-line', className)} {...props} />
  );
}

/** One question and its answer; the height animates with a CSS grid row, so nothing shifts outside. */
export function AccordionItem({
  value,
  question,
  children,
}: {
  value: string;
  question: ReactNode;
  children: ReactNode;
}) {
  return (
    <A.Item value={value} className="group">
      <A.Header className="m-0">
        <A.Trigger className="flex w-full items-center justify-between gap-6 py-5 text-left text-title font-medium text-fg transition-colors hover:text-fg focus-visible:outline-offset-4 [&[data-state=open]>svg]:rotate-45">
          {question}
          <Plus
            aria-hidden="true"
            className="size-5 shrink-0 text-fg-3 transition-transform duration-200 ease-out-soft"
          />
        </A.Trigger>
      </A.Header>
      <A.Content className="overflow-hidden data-[state=closed]:animate-[collapse_180ms_ease-in] data-[state=open]:animate-[expand_240ms_var(--ease-out-soft)]">
        <div className="max-w-[62ch] pb-6 text-body text-fg-2">{children}</div>
      </A.Content>
    </A.Item>
  );
}
