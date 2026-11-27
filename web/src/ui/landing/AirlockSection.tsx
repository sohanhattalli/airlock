import { Pause, Play } from 'lucide-react';
import { useState } from 'react';
import { AirlockCrossing } from '../components/AirlockCrossing';
import { CROSSING_STAGES, type CrossingStage } from '../components/crossing';
import { EntityChip } from '../components/EntityChip';
import { MaskedValue } from '../components/MaskedValue';
import { ScrambleText } from '../components/ScrambleText';
import { Tooltip } from '../primitives/Tooltip';
import { cn } from '../lib/cn';
import { useLoop } from '../motion/useLoop';
import { Section } from './Section';

// Fictional, from shared/fixtures/tenancy-dubai.txt. Canned: no model is called here.
const ROWS = [
  { label: 'Landlord', value: 'Khalid Al Mansoori', kind: 'person', placeholder: '[PERSON_1]' },
  { label: 'Tenant', value: 'Priya Venkataraman', kind: 'person', placeholder: '[PERSON_2]' },
  { label: 'Emirates ID', value: '784-1979-0000001-2', kind: 'id', placeholder: '[ID_1]' },
] as const;

// Step 0 is the raw document; steps 1–6 mask the three rows; steps 7–16 are the stages after
// "masking", in order. Times are when each step starts, in ms.
const MARKS: readonly number[] = [
  500, 800, 1100, 1400, 1700, 2000, 2600, 3300, 3900, 4900, 5400, 6000, 7600, 8300, 9000, 9700,
];
const PERIOD = 13_000;
/** Reduced motion and the "Review" jump both rest here: the masked answer in the cloud. */
const ANSWERED = 13;

const stageAt = (step: number): CrossingStage =>
  step < 7 ? 'masking' : (CROSSING_STAGES[step - 6] ?? 'restored');

const STEPS = [
  {
    title: 'Mask',
    where: 'ONLY_ON_DEVICE',
    body: 'Names, ID numbers and addresses become placeholders on this computer.',
    from: 0,
    jump: 7,
  },
  {
    title: 'Check',
    where: 'Gateway leak check',
    body: 'Nothing leaves while any original value is still in the text.',
    from: 8,
    jump: 10,
  },
  {
    title: 'Review',
    where: 'ONLY_IN_CLOUD',
    body: 'The cloud model reads the clauses and answers in placeholders.',
    from: 11,
    jump: ANSWERED,
  },
  {
    title: 'Restore',
    where: 'In your browser',
    body: 'The real names go back into the answer, on this computer.',
    from: 14,
    jump: 16,
  },
] as const;

/**
 * The airlock crossing, full width: the whole round trip on canned data, with a step list that
 * explains each stage, lets people jump to one, and pauses the loop.
 */
export function AirlockSection() {
  const [manual, setManual] = useState<number | null>(null);
  const {
    ref,
    step: loopStep,
    calm,
  } = useLoop<HTMLDivElement>(MARKS, PERIOD, ANSWERED, manual === null);
  const step = manual ?? loopStep;
  const stage = stageAt(step);
  const active = STEPS.findLastIndex((s) => step >= s.from);
  const restored = stage === 'restored';

  const name = (i: 0 | 1) =>
    restored ? (
      <span className="rounded-[4px] bg-accent-wash px-1 font-medium text-fg shadow-[inset_0_-1px_0_var(--accent-ink)]">
        <ScrambleText text={ROWS[i].value} glyphs="abcdefghijklmnopqrstuvwxyz" />
      </span>
    ) : (
      <EntityChip surface="dark" kind="person" placeholder={ROWS[i].placeholder} />
    );

  return (
    <Section
      id="airlock"
      eyebrow="The airlock"
      title="Only placeholders cross the line."
      action={
        !calm && (
          <PauseButton
            paused={manual !== null}
            onToggle={() => setManual(manual === null ? step : null)}
          />
        )
      }
      lead="When you ask for the deep review, Airlock masks the contract on your computer, checks the outgoing text at the boundary and sends only placeholders to the cloud model. The answer comes back the same way, and your browser puts the real names back in."
    >
      <div ref={ref}>
        <AirlockCrossing
          stage={stage}
          checkText={
            stage === 'masking' || stage === 'prepared'
              ? 'Waiting for the masked text'
              : stage === 'entering'
                ? 'Sealing the chamber'
                : stage === 'checking'
                  ? 'Checking against 3 masked values'
                  : stage === 'returning' || stage === 'home' || stage === 'restored'
                    ? 'Answer checked on arrival'
                    : '0 original values found'
          }
          device={
            <div className="rounded-[12px] bg-paper px-4 py-3 font-serif text-[0.95rem] text-ink shadow-paper">
              <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3">
                {ROWS.map((row, i) => (
                  <div key={row.label} className="contents">
                    <dt className="flex h-8 items-center text-ink-muted">{row.label}</dt>
                    <dd className="flex h-8 min-w-0 items-center">
                      <MaskedValue
                        value={row.value}
                        kind={row.kind}
                        placeholder={row.placeholder}
                        state={step > i * 2 + 1 ? 'masked' : step > i * 2 ? 'detected' : 'raw'}
                        truncate
                      />
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          }
          outbound={
            <div className="font-mono text-caption leading-5 text-fg-2">
              <p className="text-fg-3">Outgoing · masked</p>
              <p className="mt-1.5 flex flex-wrap items-center gap-1">
                Landlord <EntityChip surface="dark" kind="person" placeholder="[PERSON_1]" />
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-1">
                Tenant <EntityChip surface="dark" kind="person" placeholder="[PERSON_2]" />
                <EntityChip surface="dark" kind="id" placeholder="[ID_1]" />
              </p>
              <p className="mt-1.5">10.1 The Landlord may end it on 14 days’ notice.</p>
            </div>
          }
          answer={
            <div className="text-caption text-fg-2">
              <p className="font-mono text-caption text-fg-3">
                Answer · <span className="text-sev-high">1 high</span>
              </p>
              <p className="mt-1.5 leading-[1.7]">
                A one-year lease between {name(0)} and {name(1)}. The landlord can end it on 14
                days’ notice.
              </p>
            </div>
          }
        />
      </div>

      <div className="mt-6">
        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s.title}>
              <button
                type="button"
                aria-current={i === active ? 'step' : undefined}
                onClick={() => setManual(s.jump)}
                className={cn(
                  'flex h-full w-full flex-col justify-start rounded-card border p-4 text-left transition-colors duration-200',
                  i === active
                    ? 'border-line-strong bg-raised'
                    : 'border-line bg-transparent hover:bg-raised/60',
                )}
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span
                    className={cn(
                      'text-body font-semibold',
                      i === active ? 'text-fg' : 'text-fg-2',
                    )}
                  >
                    {i + 1}. {s.title}
                  </span>
                  <span className="font-mono text-caption text-fg-3">{s.where}</span>
                </span>
                <span className="mt-1.5 block text-caption text-fg-2">{s.body}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </Section>
  );
}

/** The loop's pause control: a small icon button beside the section title. */
function PauseButton({ paused, onToggle }: { paused: boolean; onToggle: () => void }) {
  const label = paused ? 'Play the animation' : 'Pause the animation';
  return (
    <Tooltip label={label}>
      <button
        type="button"
        onClick={onToggle}
        aria-label={label}
        className="inline-flex size-9 items-center justify-center rounded-full border border-line text-fg-2 transition-colors hover:border-line-strong hover:bg-raised hover:text-fg"
      >
        {paused ? (
          <Play className="size-4" aria-hidden="true" />
        ) : (
          <Pause className="size-4" aria-hidden="true" />
        )}
      </button>
    </Tooltip>
  );
}
