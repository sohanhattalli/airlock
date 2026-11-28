import { cn } from '../lib/cn';
import { CHIPS, type ChipKind } from '../theme/palette';
import type { ReactNode } from 'react';
import { chipA11y, chipText } from './chips';

/**
 * A placeholder chip. Its text names the type, so colour is never the only signal; the
 * accessible name says what was hidden. `surface` picks the paper or dark-surface treatment.
 */
export function EntityChip({
  kind,
  placeholder,
  surface = 'paper',
  className,
}: {
  kind: ChipKind;
  placeholder: string;
  surface?: 'paper' | 'dark';
  className?: string;
}) {
  const v = (part: 'bg' | 'line' | 'ink') => `var(--chip-${kind}-${part})`;
  const style =
    surface === 'paper'
      ? { background: v('bg'), boxShadow: `inset 0 0 0 1px ${v('line')}`, color: v('ink') }
      : {
          background: `color-mix(in srgb, ${v('line')} 14%, transparent)`,
          boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${v('line')} 38%, transparent)`,
          color: `var(--chip-${kind}-on-surface)`,
        };
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-[7px] px-1.5 py-px align-baseline font-mono text-[length:max(0.8em,0.8125rem)] leading-[1.45] font-medium tracking-[0.01em] whitespace-nowrap',
        className,
      )}
      style={style}
      {...chipA11y(CHIPS[kind].label, chipText(placeholder))}
    >
      <Bracketed>{chipText(placeholder)}</Bracketed>
    </span>
  );
}

/**
 * The chip's text with the placeholder's brackets around it, visually hidden. They are not seen
 * but are copied, so a copied passage reads "[PERSON_1]", exactly as it is sent.
 */
export function Bracketed({ children }: { children: ReactNode }) {
  return (
    <>
      <span className="sr-only">[</span>
      {children}
      <span className="sr-only">]</span>
    </>
  );
}
