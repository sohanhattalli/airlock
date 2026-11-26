import { Switch as S } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';

/** A labelled on/off switch (Radix). Pass aria-label or wrap it in a <label>. */
export function Switch({ className, ...props }: ComponentProps<typeof S.Root>) {
  return (
    <S.Root
      className={cn(
        'relative inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full border border-line-strong bg-overlay transition-colors duration-150',
        'data-[state=checked]:border-transparent data-[state=checked]:bg-accent',
        'disabled:cursor-not-allowed disabled:opacity-45',
        className,
      )}
      {...props}
    >
      <S.Thumb className="block size-[18px] translate-x-[2px] rounded-full bg-fg shadow-[0_1px_2px_rgb(0_0_0/0.4)] transition-transform duration-200 ease-out-soft data-[state=checked]:translate-x-[18px] data-[state=checked]:bg-on-accent" />
    </S.Root>
  );
}
