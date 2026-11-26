import { Cloud, Laptop, ReceiptText, ShieldCheck, Wifi, WifiOff } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { ReactNode } from 'react';
import { EntityChip } from '../components/EntityChip';
import { LitCard } from '../components/LitCard';
import { MaskedValue } from '../components/MaskedValue';
import { cn } from '../lib/cn';
import { fade, spring } from '../motion/presets';
import { useLoop } from '../motion/useLoop';
import { BENTO_SENTENCE } from './demoData';
import { Section } from './Section';

/** "How it works": four cards, each with a small live illustration of one guarantee. */
export function HowItWorks() {
  return (
    <Section
      id="how"
      eyebrow="How it works"
      title="Everything that identifies you stays on this computer."
      lead="Airlock splits the work between Gemini Nano, running inside Chrome, and Gemini in the cloud. The line between them is the airlock: only placeholders cross it."
    >
      <div className="grid gap-4 md:grid-cols-6">
        <Card
          className="md:col-span-4"
          icon={<ShieldCheck className="size-4" />}
          title="Masked on this device"
          body="The on-device model finds names, ID numbers, addresses and account details and swaps each for a placeholder. You check every one before anything moves."
        >
          <MaskingDemo />
        </Card>
        <Card
          className="md:col-span-2"
          icon={<Cloud className="size-4" />}
          title="Reviewed without your identity"
          body="The cloud model reads the clauses, not the people. Payment terms, dates and notice periods stay visible because the review needs them."
        >
          <CrossingDemo />
        </Card>
        <Card
          className="md:col-span-2"
          icon={<ReceiptText className="size-4" />}
          title="A receipt of what was sent"
          body="Every model call is logged: where it ran and the exact text that left, character for character."
        >
          <ReceiptDemo />
        </Card>
        <Card
          className="md:col-span-4"
          icon={<WifiOff className="size-4" />}
          title="Works offline"
          body="Masking and the quick read run on the device, so they keep working with the network off. The deep review waits for a connection, or runs as a labelled lite review on the device."
        >
          <OfflineDemo />
        </Card>
      </div>
    </Section>
  );
}

function Card({
  icon,
  title,
  body,
  children,
  className,
}: {
  icon: ReactNode;
  title: string;
  body: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <LitCard className="flex flex-col p-6 sm:p-7">
        <div
          className="relative h-44 overflow-hidden rounded-[10px] border border-line bg-base/60"
          aria-hidden="true"
        >
          {children}
        </div>
        <h3 className="mt-6 flex items-center gap-2 text-title font-semibold text-fg">
          <span className="text-fg-3" aria-hidden="true">
            {icon}
          </span>
          {title}
        </h3>
        <p className="mt-2 max-w-[52ch] text-body text-fg-2">{body}</p>
      </LitCard>
    </div>
  );
}

// ---------- 1. Masking: a strip of paper whose names decrypt into chips ----------

const MASK_MARKS: readonly number[] = [700, 950, 1350, 1600, 2000, 2250];
const MASK_PERIOD = 6200;
/** For each part of the sentence, its position among the entities (reading order). */
const ENTITY_INDEX = BENTO_SENTENCE.map((part, i) =>
  typeof part === 'string'
    ? -1
    : BENTO_SENTENCE.slice(0, i).filter((p) => typeof p !== 'string').length,
);

function MaskingDemo() {
  const { ref, step } = useLoop<HTMLDivElement>(MASK_MARKS, MASK_PERIOD);
  return (
    <div ref={ref} className="lamp absolute inset-0 flex items-center justify-center px-5">
      <p className="w-full max-w-[34rem] rounded-[12px] bg-paper px-5 py-4 font-serif text-[0.98rem] leading-[1.9] text-ink shadow-paper">
        {BENTO_SENTENCE.map((part, i) => {
          if (typeof part === 'string') return <span key={i}>{part}</span>;
          const n = ENTITY_INDEX[i] ?? 0;
          const state = step > n * 2 + 1 ? 'masked' : step > n * 2 ? 'detected' : 'raw';
          return (
            <MaskedValue
              key={i}
              value={part.value}
              kind={part.kind}
              placeholder={part.placeholder}
              state={state}
            />
          );
        })}
      </p>
    </div>
  );
}

// ---------- 2. The airlock crossing ----------

const CROSS_MARKS: readonly number[] = [400, 1500, 2600];
const CROSS_PERIOD = 4600;

function CrossingDemo() {
  const { ref, step } = useLoop<HTMLDivElement>(CROSS_MARKS, CROSS_PERIOD, 3);
  const open = step === 1 || step === 2;
  // The packet is 44% of the box wide; 109% of its own width carries it from 4% to 52%.
  const x = step === 0 ? '0%' : step === 1 ? '55%' : '109%';
  return (
    <div ref={ref} className="absolute inset-0">
      <div className="absolute inset-y-0 left-0 w-1/2 bg-accent-wash" />
      <div className="absolute inset-y-0 right-0 w-1/2 bg-cloud-wash" />
      <p className="absolute top-3 left-3 flex items-center gap-1.5 font-mono text-[0.6875rem] text-accent-ink">
        <Laptop className="size-3.5" /> This device
      </p>
      <p className="absolute top-3 right-3 flex items-center gap-1.5 font-mono text-[0.6875rem] text-cloud-ink">
        Cloud <Cloud className="size-3.5" />
      </p>
      {/* The boundary: two door leaves that part while the packet passes. */}
      <motion.span
        className="absolute top-0 left-1/2 h-1/2 w-px -translate-x-1/2 bg-line-strong"
        animate={{ scaleY: open ? 0.35 : 1 }}
        style={{ originY: 0 }}
        transition={spring.snappy}
      />
      <motion.span
        className="absolute bottom-0 left-1/2 h-1/2 w-px -translate-x-1/2 bg-line-strong"
        animate={{ scaleY: open ? 0.35 : 1 }}
        style={{ originY: 1 }}
        transition={spring.snappy}
      />
      <motion.div
        className="surface-overlay absolute top-[38%] left-[4%] w-[44%] rounded-[10px] p-2.5"
        animate={{ x }}
        transition={step === 0 ? { duration: 0 } : spring.gentle}
      >
        <p className="flex flex-wrap items-center gap-1 font-mono text-[0.6875rem] leading-5 text-fg-2">
          <EntityChip surface="dark" kind="person" placeholder="[PERSON_2]" /> pays
          <span className="text-fg">AED 96,000</span>
        </p>
      </motion.div>
    </div>
  );
}

// ---------- 3. The receipt printing line by line ----------

const RECEIPT = [
  ['mask', 'on device'],
  ['quick read', 'on device'],
  ['deep review', 'cloud · masked'],
  ['leak check', 'passed'],
] as const;
const RECEIPT_MARKS: readonly number[] = [500, 1000, 1500, 2000];
const RECEIPT_PERIOD = 5200;

function ReceiptDemo() {
  const { ref, step } = useLoop<HTMLDivElement>(RECEIPT_MARKS, RECEIPT_PERIOD);
  return (
    <div ref={ref} className="absolute inset-0 flex justify-center pt-4">
      <div className="surface-overlay w-[86%] rounded-t-[10px] border-b-0 px-4 pt-3 font-mono text-[0.6875rem] text-fg-2">
        <p className="flex justify-between border-b border-dashed border-line-strong pb-2 text-fg-3">
          <span>Receipt</span>
          <span>4 calls</span>
        </p>
        <ul className="mt-1">
          {RECEIPT.map(([what, where], i) => (
            <motion.li
              key={what}
              className="flex h-7 items-center justify-between"
              initial={false}
              animate={{ opacity: step > i ? 1 : 0, y: step > i ? 0 : 4 }}
              transition={step > i ? fade.in : { duration: 0 }}
            >
              <span className="text-fg">{what}</span>
              <span
                className={cn(
                  where.startsWith('cloud') ? 'text-cloud-ink' : 'text-accent-ink',
                  what === 'leak check' && 'text-fg-2',
                )}
              >
                {where}
              </span>
            </motion.li>
          ))}
        </ul>
      </div>
    </div>
  );
}

// ---------- 4. Offline: the network drops and the quick read still appears ----------

const OFFLINE_MARKS: readonly number[] = [900, 1700, 2200, 2700];
const OFFLINE_PERIOD = 6000;
const QUICK = [
  'Tenancy agreement, 12 months',
  'Rent AED 96,000 a year',
  'Landlord may end it on 14 days’ notice',
];

function OfflineDemo() {
  const { ref, step } = useLoop<HTMLDivElement>(OFFLINE_MARKS, OFFLINE_PERIOD);
  const offline = step >= 1;
  return (
    <div ref={ref} className="absolute inset-0 grid grid-cols-[auto_1fr] items-center gap-6 px-6">
      <div className="grid size-14 place-items-center rounded-full border border-line bg-raised">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={offline ? 'off' : 'on'}
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
            transition={fade.in}
            className={offline ? 'text-sev-medium' : 'text-fg-2'}
          >
            {offline ? <WifiOff className="size-5" /> : <Wifi className="size-5" />}
          </motion.span>
        </AnimatePresence>
      </div>
      <div>
        <p className="font-mono text-[0.6875rem] text-fg-3">Quick read · on device</p>
        <ul className="mt-2 space-y-1.5">
          {QUICK.map((line, i) => (
            <motion.li
              key={line}
              className="flex items-center gap-2 text-caption text-fg"
              initial={false}
              animate={{ opacity: step > i + 1 ? 1 : 0, x: step > i + 1 ? 0 : -6 }}
              transition={step > i + 1 ? fade.in : { duration: 0 }}
            >
              <span className="size-1 shrink-0 rounded-full bg-accent" />
              {line}
            </motion.li>
          ))}
        </ul>
      </div>
    </div>
  );
}
