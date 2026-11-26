import { Slot } from 'radix-ui';
import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '../lib/cn';

type Variant = 'primary' | 'secondary' | 'ghost' | 'quiet';
type Size = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  /** Renders the child element (for example a router Link) with button styling. */
  asChild?: boolean;
  /** Shows a spinner and marks the button busy; it stays focusable but ignores clicks. */
  loading?: boolean;
}

const VARIANTS: Record<Variant, string> = {
  primary:
    'bg-accent text-on-accent font-semibold shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_1px_2px_rgb(0_0_0/0.4),0_10px_24px_-10px_color-mix(in_srgb,var(--accent)_55%,transparent)] hover:brightness-[1.06] active:brightness-95',
  secondary:
    'surface text-fg font-medium hover:border-line-strong hover:bg-overlay active:bg-raised',
  ghost:
    'text-fg-2 font-medium hover:text-fg hover:bg-[color-mix(in_srgb,var(--text-primary)_6%,transparent)]',
  quiet: 'text-fg-2 font-medium underline-offset-4 hover:text-fg hover:underline',
};

const SIZES: Record<Size, string> = {
  sm: 'h-8 px-3 text-caption gap-1.5',
  md: 'h-10 px-4 text-body gap-2',
  lg: 'h-12 px-5 text-body gap-2.5',
};

/** The one button: four variants, three sizes, a visible focus ring and a loading state. */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    asChild,
    loading,
    className,
    children,
    disabled,
    onClick,
    type,
    ...rest
  },
  ref,
) {
  const Comp = asChild ? Slot.Root : 'button';
  return (
    <Comp
      ref={ref}
      className={cn(
        'relative inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-control transition-[filter,background-color,border-color,color,transform] duration-150 ease-out-soft',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-ink',
        'disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:brightness-100',
        'active:translate-y-px',
        VARIANTS[variant],
        SIZES[size],
        loading && 'cursor-progress',
        className,
      )}
      {...rest}
      disabled={disabled}
      aria-busy={loading || undefined}
      onClick={loading ? (e) => e.preventDefault() : onClick}
      {...(asChild ? {} : { type: type ?? 'button' })}
    >
      {asChild ? (
        children
      ) : (
        <>
          {loading && (
            <span
              aria-hidden="true"
              className="size-3.5 animate-spin rounded-full border-2 border-current border-r-transparent"
            />
          )}
          {children}
        </>
      )}
    </Comp>
  );
});
