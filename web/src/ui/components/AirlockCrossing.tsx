import { Check, Cloud, Laptop } from 'lucide-react';
import { LayoutGroup, motion } from 'motion/react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { spring } from '../motion/presets';
import type { CrossingStage } from './crossing';

type Place = 'device' | 'chamber' | 'cloud' | null;

const PLACE: Record<CrossingStage, Place> = {
  masking: null,
  prepared: 'device',
  entering: 'chamber',
  checking: 'chamber',
  cleared: 'chamber',
  sent: 'cloud',
  reviewing: 'cloud',
  answered: 'cloud',
  returning: 'chamber',
  home: 'device',
  restored: 'device',
};

const OUTER_OPEN: ReadonlySet<CrossingStage> = new Set([
  'prepared',
  'entering',
  'returning',
  'home',
]);
const INNER_OPEN: ReadonlySet<CrossingStage> = new Set([
  'cleared',
  'sent',
  'answered',
  'returning',
]);
const ANSWER: ReadonlySet<CrossingStage> = new Set(['answered', 'returning', 'home', 'restored']);
const CLEARED: ReadonlySet<CrossingStage> = new Set([
  'cleared',
  'sent',
  'reviewing',
  'answered',
  'returning',
  'home',
  'restored',
]);

/**
 * The airlock crossing: This device | chamber | Cloud, with one packet that travels between
 * them (a shared layoutId, so the move is a transform). Side by side from 768 px, stacked
 * below. Every slot has a fixed height and packets align to its top, so nothing shifts.
 * Purely visual: pass the meaning to assistive technology elsewhere (the caller's step list).
 */
export function AirlockCrossing({
  stage,
  device,
  outbound,
  answer,
  checkText,
  className,
  compact = false,
}: {
  stage: CrossingStage;
  /** What sits on the device side above the packet, such as the document being masked. */
  device: ReactNode;
  /** The packet going out: masked text only. */
  outbound: ReactNode;
  /** The packet coming back; the caller restores details in it when stage is "restored". */
  answer: ReactNode;
  /** The chamber's status line, for example "3 masked values checked". */
  checkText: string;
  className?: string;
  /** Below 768 px: hide the device card and sub-labels and shorten the slots (the deep review dialog). */
  compact?: boolean;
}) {
  const at = PLACE[stage];
  const pad = compact ? 'p-3 sm:p-6' : 'p-5 sm:p-6';
  const packet = (place: Place) =>
    at === place ? (
      <motion.div
        layoutId="airlock-packet"
        transition={{ layout: spring.gentle }}
        className={cn(
          'surface-overlay w-[16rem] max-w-full rounded-control p-3',
          compact && 'max-md:w-full max-md:p-2.5',
        )}
      >
        <motion.div layout="position">{ANSWER.has(stage) ? answer : outbound}</motion.div>
      </motion.div>
    ) : null;

  const cloudStatus =
    stage === 'reviewing'
      ? 'Reviewing the masked text'
      : stage === 'answered'
        ? 'Answer ready, still masked'
        : stage === 'sent'
          ? 'Receiving placeholders'
          : 'Sees placeholders only';

  return (
    <LayoutGroup id="airlock">
      <div
        aria-hidden="true"
        className={cn(
          'surface grid overflow-hidden rounded-card md:grid-cols-[minmax(0,1fr)_18rem_minmax(0,1fr)]',
          className,
        )}
      >
        {/* This device */}
        <div className={cn('flex flex-col gap-4', pad, compact && 'max-md:gap-2')}>
          <ZoneLabel
            icon={<Laptop className="size-3.5" />}
            tone="device"
            title="This device"
            sub="Gemini Nano in Chrome"
            compact={compact}
          />
          <div className={cn('flex-1', compact && 'max-md:hidden')}>{device}</div>
          <Slot compact={compact}>{packet('device')}</Slot>
        </div>

        {/* The chamber */}
        <div
          className={cn(
            'relative flex flex-col gap-4 border-dashed border-line-strong transition-colors duration-500 max-md:border-y md:border-x',
            pad,
            compact && 'max-md:gap-2',
            CLEARED.has(stage) && stage !== 'restored' ? 'bg-accent-wash' : 'bg-base/50',
          )}
        >
          <Door side="outer" open={OUTER_OPEN.has(stage)} />
          <Door side="inner" open={INNER_OPEN.has(stage)} />
          <ZoneLabel
            tone="neutral"
            title="The airlock"
            sub="Leak check before anything leaves"
            compact={compact}
          />
          <p
            className={cn(
              'flex min-h-5 flex-1 items-end gap-1.5 font-mono text-caption transition-colors',
              CLEARED.has(stage) ? 'text-accent-ink' : 'text-fg-3',
            )}
          >
            {CLEARED.has(stage) && <Check className="size-3.5 shrink-0" />}
            {checkText}
          </p>
          <Slot compact={compact}>
            {stage === 'checking' && (
              <span className="pointer-events-none absolute inset-x-2 top-0 z-10 h-px animate-[airlock-scan_1.4s_ease-in-out_both] bg-accent opacity-0 shadow-[0_0_12px_var(--accent)]" />
            )}
            {packet('chamber')}
          </Slot>
        </div>

        {/* Cloud */}
        <div className={cn('flex flex-col gap-4', pad, compact && 'max-md:gap-2')}>
          <ZoneLabel
            icon={<Cloud className="size-3.5" />}
            tone="cloud"
            title="Cloud"
            sub="Gemini, through Firebase AI Logic"
            compact={compact}
          />
          <p className="flex flex-1 items-end gap-2 font-mono text-caption text-cloud-ink">
            {stage === 'reviewing' && <Dots />}
            {cloudStatus}
          </p>
          <Slot compact={compact}>{packet('cloud')}</Slot>
        </div>
      </div>
    </LayoutGroup>
  );
}

function ZoneLabel({
  icon,
  title,
  sub,
  tone,
  compact = false,
}: {
  icon?: ReactNode;
  title: string;
  sub: string;
  tone: 'device' | 'cloud' | 'neutral';
  compact?: boolean;
}) {
  return (
    <div>
      <p
        className={cn(
          'flex items-center gap-1.5 font-mono text-caption',
          tone === 'device' && 'text-accent-ink',
          tone === 'cloud' && 'text-cloud-ink',
          tone === 'neutral' && 'text-fg',
        )}
      >
        {icon}
        {title}
      </p>
      <p className={cn('mt-0.5 text-caption text-fg-2', compact && 'max-md:hidden')}>{sub}</p>
    </div>
  );
}

/** A fixed-height place for the packet; packets align to its top so a content swap never shifts. */
function Slot({ children, compact = false }: { children: ReactNode; compact?: boolean }) {
  return (
    <div
      className={cn(
        'relative flex h-[9.75rem] items-start justify-center',
        compact && 'max-md:h-[7rem]',
      )}
    >
      {children}
    </div>
  );
}

/**
 * One chamber door: two leaves with a seam between them. Open, they retract into the frame and
 * leave short stubs, so the boundary stays visible.
 */
function Door({ side, open }: { side: 'outer' | 'inner'; open: boolean }) {
  const leaf = cn(
    'flex-1 rounded-full transition-colors duration-300',
    open
      ? 'bg-fg-3'
      : 'bg-fg-2 shadow-[0_0_10px_color-mix(in_srgb,var(--text-secondary)_35%,transparent)]',
  );
  const scale = open ? 0.14 : 1;
  return (
    <div
      className={cn(
        'absolute z-10 flex gap-1.5',
        'max-md:inset-x-5 max-md:h-1 max-md:flex-row',
        'md:inset-y-5 md:w-1 md:flex-col',
        side === 'outer' ? 'max-md:-top-0.5 md:-left-0.5' : 'max-md:-bottom-0.5 md:-right-0.5',
      )}
    >
      <motion.span
        className={cn(leaf, 'max-md:origin-left md:origin-top')}
        animate={{ scale }}
        transition={spring.snappy}
      />
      <motion.span
        className={cn(leaf, 'max-md:origin-right md:origin-bottom')}
        animate={{ scale }}
        transition={spring.snappy}
      />
    </div>
  );
}

/** Three dots pulsing in turn while the cloud model works (CSS, opacity only). */
function Dots() {
  return (
    <span className="flex gap-1" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="size-1 animate-[airlock-dot_1.1s_ease-in-out_infinite] rounded-full bg-cloud opacity-25"
          style={{ animationDelay: `${i * 0.18}s` }}
        />
      ))}
    </span>
  );
}
