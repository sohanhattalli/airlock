import { Cloud, Laptop, ShieldAlert } from 'lucide-react';
import { motion } from 'motion/react';
import { cn } from '../lib/cn';
import { useEntrance } from '../motion/hooks';
import { staggered } from '../motion/presets';
import { Section } from './Section';

type Lane = 'device' | 'prefer' | 'cloud' | 'cloud-lite';

const STEPS: { step: string; mode: string; lane: Lane; why: string }[] = [
  {
    step: 'Mask',
    mode: 'ONLY_ON_DEVICE',
    lane: 'device',
    why: 'Raw text must never reach the cloud, so there is no fallback. If the device model is missing, the step fails instead of sending.',
  },
  {
    step: 'Quick read',
    mode: 'PREFER_ON_DEVICE',
    lane: 'prefer',
    why: 'Instant and free on the device. Where the model is missing, the cloud receives masked text only.',
  },
  {
    step: 'Deep review',
    mode: 'ONLY_IN_CLOUD',
    lane: 'cloud-lite',
    why: 'Needs reasoning over the whole document. Offline, Airlock runs its own lite review on the device and labels it.',
  },
  {
    step: 'Follow-up chat',
    mode: 'ONLY_IN_CLOUD',
    lane: 'cloud',
    why: 'The device model answers one prompt at a time, so conversation runs in the cloud, on masked text.',
  },
];

/** The hybrid design: each step, where it runs, its fixed inference mode and one reason. */
export function HybridDiagram() {
  const item = useEntrance('surface');
  return (
    <Section
      id="hybrid"
      eyebrow="The hybrid design"
      title="One SDK. Each step runs where it belongs."
      lead="Every model call goes through Firebase AI Logic's hybrid inference, with the mode fixed in code for each step. One gateway makes every call and refuses any prompt that still contains an original value."
    >
      <div className="surface overflow-hidden rounded-card">
        <div className="hidden grid-cols-[minmax(0,13rem)_minmax(0,1fr)_minmax(0,1fr)] border-b border-line px-6 py-3 font-mono text-[0.75rem] md:grid">
          <span className="text-fg-3">Step and mode</span>
          <span className="flex items-center gap-1.5 text-accent-ink">
            <Laptop className="size-3.5" aria-hidden="true" /> This device
          </span>
          <span className="flex items-center gap-1.5 pl-6 text-cloud-ink">
            <Cloud className="size-3.5" aria-hidden="true" /> Cloud, masked text only
          </span>
        </div>
        <motion.ol
          initial="hidden"
          whileInView="shown"
          viewport={{ once: true, amount: 0.3 }}
          variants={staggered(0.06)}
          className="divide-y divide-line"
        >
          {STEPS.map((s) => (
            <motion.li
              key={s.step}
              variants={item}
              className="grid gap-4 px-6 py-6 md:grid-cols-[minmax(0,13rem)_minmax(0,2fr)] md:items-center"
            >
              <div>
                <p className="text-title font-semibold text-fg">{s.step}</p>
                <p className="mt-1 font-mono text-[0.75rem] text-fg-3">{s.mode}</p>
              </div>
              <div>
                <Lanes lane={s.lane} />
                <p className="mt-3 max-w-[64ch] text-caption text-fg-2">{s.why}</p>
              </div>
            </motion.li>
          ))}
        </motion.ol>
        <p className="flex items-start gap-2 border-t border-line bg-base/40 px-6 py-4 text-caption text-fg-2">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-accent-ink" aria-hidden="true" />
          Before any cloud call, the gateway checks the outgoing text against every value it masked
          and refuses to send if one is still there.
        </p>
      </div>
    </Section>
  );
}

/** Two lanes split by the airlock line; a bar shows where the step runs. */
function Lanes({ lane }: { lane: Lane }) {
  const bar =
    'flex h-8 items-center rounded-[8px] px-3 font-mono text-[0.6875rem] whitespace-nowrap';
  const device = cn(
    bar,
    'bg-accent-wash text-accent-ink shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--accent-ink)_35%,transparent)]',
  );
  const cloud = cn(
    bar,
    'bg-cloud-wash text-cloud-ink shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--cloud-ink)_35%,transparent)]',
  );
  const ghost = cn(bar, 'border border-dashed text-fg-3');
  return (
    <div className="relative grid grid-cols-2 gap-6">
      <span
        aria-hidden="true"
        className="absolute inset-y-[-6px] left-1/2 w-px -translate-x-1/2 bg-line-strong"
      />
      <div>
        <p className="mb-1.5 font-mono text-[0.6875rem] text-accent-ink md:hidden">This device</p>
        {lane === 'device' && <div className={device}>runs here</div>}
        {lane === 'prefer' && <div className={device}>runs here first</div>}
        {lane === 'cloud-lite' && (
          <div className={cn(ghost, 'border-accent-ink/40')}>lite, offline</div>
        )}
        {lane === 'cloud' && <div className={cn(ghost, 'border-line-strong')}>not on device</div>}
      </div>
      <div>
        <p className="mb-1.5 font-mono text-[0.6875rem] text-cloud-ink md:hidden">Cloud</p>
        {lane === 'device' && <div className={cn(ghost, 'border-line-strong')}>never</div>}
        {lane === 'prefer' && <div className={cn(ghost, 'border-cloud-ink/40')}>fallback</div>}
        {(lane === 'cloud' || lane === 'cloud-lite') && <div className={cloud}>runs here</div>}
      </div>
    </div>
  );
}
