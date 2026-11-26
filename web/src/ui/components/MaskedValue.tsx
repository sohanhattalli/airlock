import { motion } from 'motion/react';
import { cn } from '../lib/cn';
import { useCalm } from '../motion/hooks';
import { spring } from '../motion/presets';
import { CHIPS, type ChipKind } from '../theme/palette';
import DecryptedText from '../vendor/reactbits/DecryptedText';
import { chipText } from './chips';
import { EntityChip } from './EntityChip';

export type MaskState = 'raw' | 'detected' | 'masked';

const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_';

/**
 * The decrypt moment for one detected value. raw: the original text. detected: a tinted sweep
 * marks it. masked: it resolves into its placeholder chip, the label decrypting letter by letter.
 * Under reduced motion every change is an instant swap. The value keeps its start position, so
 * the change never shifts anything before it.
 */
export function MaskedValue({
  value,
  kind,
  placeholder,
  state,
  truncate = false,
  className,
}: {
  value: string;
  kind: ChipKind;
  placeholder: string;
  state: MaskState;
  /** Clip a long original value with an ellipsis instead of letting it wrap. */
  truncate?: boolean;
  className?: string;
}) {
  const calm = useCalm();
  const label = chipText(placeholder);
  return (
    <span
      className={cn(
        'relative inline-grid align-baseline',
        truncate && 'min-w-0 max-w-full grid-cols-[minmax(0,auto)]',
        className,
      )}
    >
      {/* One grid cell holds either state, so the swap never moves anything. The chip scales in
          at full opacity (no half-transparent frame); the decrypting label carries the motion. */}
      {state === 'masked' ? (
        <motion.span
          key="chip"
          className="col-start-1 row-start-1 origin-left"
          initial={calm ? false : { scale: 0.92 }}
          animate={{ scale: 1, transition: calm ? { duration: 0 } : spring.snappy }}
        >
          {calm ? (
            <EntityChip kind={kind} placeholder={placeholder} />
          ) : (
            <span
              className="inline-flex items-center rounded-[7px] px-1.5 py-px align-baseline font-mono text-[0.8em] leading-[1.45] font-medium tracking-[0.01em] whitespace-nowrap"
              style={{
                background: `var(--chip-${kind}-bg)`,
                boxShadow: `inset 0 0 0 1px var(--chip-${kind}-line)`,
                color: `var(--chip-${kind}-ink)`,
              }}
            >
              <span className="sr-only">
                {CHIPS[kind].label} hidden as {label}
              </span>
              <DecryptedText
                text={label}
                animateOn="view"
                sequential
                speed={38}
                characters={GLYPHS}
                aria-hidden="true"
              />
            </span>
          )}
        </motion.span>
      ) : (
        <span
          key="raw"
          className={cn(
            'relative col-start-1 row-start-1 whitespace-nowrap',
            truncate && 'overflow-hidden text-ellipsis',
          )}
        >
          <motion.span
            aria-hidden="true"
            className="absolute -inset-x-1 inset-y-0 origin-left rounded-[5px]"
            style={{ background: `var(--chip-${kind}-bg)` }}
            initial={false}
            animate={{
              scaleX: state === 'detected' ? 1 : 0,
              opacity: state === 'detected' ? 1 : 0,
              transition: calm ? { duration: 0 } : { duration: 0.32, ease: [0.22, 1, 0.36, 1] },
            }}
          />
          <span className="relative">{value}</span>
        </span>
      )}
    </span>
  );
}
