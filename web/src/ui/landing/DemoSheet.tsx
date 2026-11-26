import { CloudUpload } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { DocumentSheet } from '../components/DocumentSheet';
import { EntityChip } from '../components/EntityChip';
import { MaskedValue, type MaskState } from '../components/MaskedValue';
import { useLoop } from '../motion/useLoop';
import { fade, spring } from '../motion/presets';
import { HERO_CLAUSE, HERO_ROWS } from './demoData';

// Timeline: each row is detected, then masked, 450 ms apart in reading order; then the ticket.
const FIRST = 900;
const GAP = 450;
const MARKS: readonly number[] = [
  ...HERO_ROWS.flatMap((_, i) => [FIRST + i * GAP, FIRST + i * GAP + 280]),
  FIRST + HERO_ROWS.length * GAP + 500,
];
const PERIOD = 9400;
const TICKET_STEP = HERO_ROWS.length * 2 + 1;

const stateOf = (i: number, step: number): MaskState =>
  step > i * 2 + 1 ? 'masked' : step > i * 2 ? 'detected' : 'raw';

/**
 * The hero's live demo: a fictional contract on paper whose personal details resolve into
 * placeholder chips in reading order, followed by the "sent to cloud" ticket. Canned data only.
 */
export function DemoSheet() {
  const { ref, step } = useLoop<HTMLDivElement>(MARKS, PERIOD);
  const masked = HERO_ROWS.filter((_, i) => stateOf(i, step) === 'masked').length;
  const done = masked === HERO_ROWS.length;
  const ticket = step >= TICKET_STEP;

  return (
    <div ref={ref} className="relative pb-20 sm:pb-16">
      <div
        aria-hidden="true"
        className="lamp pointer-events-none absolute -inset-x-24 -inset-y-20"
      />
      <DocumentSheet
        label="Example: a fictional tenancy agreement being masked"
        className="px-6 pt-6 pb-16 sm:px-9 sm:pt-8 sm:pb-14"
      >
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b border-[rgb(26_28_30/0.1)] pb-4">
          <div>
            <p className="text-title font-semibold tracking-[-0.01em]">Tenancy Agreement</p>
            <p className="mt-0.5 font-mono text-[0.75rem] text-ink-muted">Fictional sample</p>
          </div>
          <p
            className="flex h-6 w-[16.5rem] max-w-full items-center gap-2 font-mono text-[0.75rem] text-ink-muted"
            aria-live="off"
          >
            <span
              aria-hidden="true"
              className="size-1.5 rounded-full transition-colors duration-300"
              style={{ background: done ? 'var(--accent-on-paper)' : 'var(--ink-muted)' }}
            />
            {done
              ? `${masked} details masked on this device`
              : masked > 0
                ? `Masking on this device · ${masked} of ${HERO_ROWS.length}`
                : 'Reading on this device'}
          </p>
        </div>

        <p className="mt-5 font-sans text-[0.75rem] font-medium tracking-[0.08em] text-ink-muted uppercase">
          1. Parties
        </p>
        <dl className="mt-2 grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-4 text-[0.98rem] sm:grid-cols-[8.5rem_minmax(0,1fr)]">
          {HERO_ROWS.map((row, i) => (
            <div key={row.label} className="contents">
              <dt className="flex h-9 items-center text-ink-muted">{row.label}</dt>
              <dd className="flex h-9 min-w-0 items-center overflow-hidden">
                <MaskedValue
                  value={row.value}
                  kind={row.kind}
                  placeholder={row.placeholder}
                  state={stateOf(i, step)}
                  truncate
                />
              </dd>
            </div>
          ))}
        </dl>

        <p className="mt-5 font-sans text-[0.75rem] font-medium tracking-[0.08em] text-ink-muted uppercase">
          4. Rent
        </p>
        <p className="mt-2 text-[0.98rem] leading-[1.6]">{HERO_CLAUSE}</p>
      </DocumentSheet>

      <AnimatePresence>
        {ticket && (
          <motion.div
            key="ticket"
            className="surface-overlay absolute right-4 bottom-0 left-4 rounded-card p-4 sm:left-auto sm:w-[22rem]"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0, transition: spring.gentle }}
            exit={{ opacity: 0, y: 6, transition: fade.out }}
          >
            <p className="flex items-center gap-2 text-caption font-medium whitespace-nowrap text-fg">
              <CloudUpload className="size-4 text-cloud-ink" aria-hidden="true" />
              Sent to the cloud
              <span className="ml-auto font-mono text-[0.75rem] text-cloud-ink">
                placeholders only
              </span>
            </p>
            <p className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-1.5 font-mono text-[0.75rem] leading-6 text-fg-2">
              <EntityChip surface="dark" kind="person" placeholder="[PERSON_2]" /> pays
              <EntityChip surface="dark" kind="person" placeholder="[PERSON_1]" />
              <span className="text-fg">AED 96,000</span> a year
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
