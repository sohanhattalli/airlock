import { Cloud, Laptop, Send } from 'lucide-react';
import { Dialog as D } from 'radix-ui';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { splitPayload, type PayloadPartKind } from '../../core/receipt';
import { detailsKeptOnDevice } from '../../core/shieldView';
import type { EntityMap } from '../../core/types';
import { AirlockCrossing } from '../components/AirlockCrossing';
import type { CrossingStage } from '../components/crossing';
import { EntityChip } from '../components/EntityChip';
import { ScrambleText } from '../components/ScrambleText';
import { cn } from '../lib/cn';
import { useCalm } from '../motion/hooks';
import { Button } from '../primitives/Button';
import { useElapsed, formatSeconds, kindOf, PART_LABEL, PART_STYLE } from './lib';

/** Splits text so every placeholder can be highlighted. */
export function PlaceholderText({ text, className }: { text: string; className?: string }) {
  const parts = text.split(/(\[[A-Z]+_\d+\])/g);
  return (
    <span className={className}>
      {parts.map((p, i) =>
        /^\[[A-Z]+_\d+\]$/.test(p) ? (
          <mark key={i} className="rounded-[4px] bg-cloud-wash px-0.5 text-cloud-ink">
            {p}
          </mark>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </span>
  );
}

/** A payload, exactly as sent, colour-coded by part, in Geist Mono. */
export function PayloadView({ payload, className }: { payload: string; className?: string }) {
  const parts = useMemo(() => splitPayload(payload), [payload]);
  return (
    <div className={cn('flex flex-col gap-3 font-mono text-caption leading-relaxed', className)}>
      {parts.map((p, i) => (
        <div key={i} className={cn('border-l-2 pl-3', PART_STYLE[p.kind])}>
          <p className="mb-1 font-sans text-caption font-medium text-fg-3">
            {PART_LABEL[p.kind]} · {p.text.length.toLocaleString('en')} characters
          </p>
          <span data-part-text={p.kind}>
            <PlaceholderText text={p.text} className="break-words whitespace-pre-wrap" />
          </span>
        </div>
      ))}
    </div>
  );
}

type Phase = 'confirm' | 'crossing';

/** The crossing stages before the answer: each starts this many ms after "Send". */
const OUT: [CrossingStage, number][] = [
  ['prepared', 0],
  ['entering', 450],
  ['checking', 1000],
  ['cleared', 1900],
  ['sent', 2500],
  ['reviewing', 3100],
];
/** After the answer arrives. The dialog closes after the last one. */
const BACK: [CrossingStage, number][] = [
  ['answered', 0],
  ['returning', 700],
  ['home', 1400],
  ['restored', 2000],
];
const CLOSE_AFTER = 3300;

/**
 * The deep review dialog: first exactly what will be sent (two zones, This device and Cloud),
 * then, on send, the airlock crossing driven by the pipeline: out through the leak check, a calm
 * working state with elapsed time, and back with the real names restored on the device.
 */
export function AirlockDialog({
  open,
  prompt,
  map,
  answered,
  failed,
  sample,
  onSend,
  onCancel,
  onClose,
}: {
  open: boolean;
  /** The exact prompt the pipeline will send (awaitingDeepConfirm.toSend.prompt). */
  prompt: string;
  map: EntityMap;
  /** The review is back (or null while it runs). */
  answered: { summary: string } | null;
  /** The review failed or ran on the device instead: close without the return trip. */
  failed: boolean;
  /** A placeholder and its real value, for the restored answer. */
  sample: { placeholder: string; value: string } | null;
  onSend: () => void;
  onCancel: () => void;
  onClose: () => void;
}) {
  const calm = useCalm();
  // The parent remounts this dialog (key) for every new request, so it always opens on "confirm".
  const [phase, setPhase] = useState<Phase>('confirm');
  const [animated, setAnimated] = useState<CrossingStage>('prepared');
  const sentAt = useRef(0);
  const ready = phase === 'crossing' && answered !== null;
  // Under reduced motion the crossing jumps straight to where the pipeline is.
  const stage: CrossingStage = calm ? (ready ? 'restored' : 'reviewing') : animated;
  const seconds = useElapsed(phase === 'crossing' && !answered);
  const parts = useMemo(() => splitPayload(prompt), [prompt]);
  const count = (k: PayloadPartKind) =>
    parts.filter((p) => p.kind === k).reduce((a, p) => a + p.text.length, 0);
  const withheld = detailsKeptOnDevice(map);

  // Out: through the chamber to the cloud, then wait there.
  useEffect(() => {
    if (phase !== 'crossing' || calm) return;
    const timers = OUT.map(([s, at]) => window.setTimeout(() => setAnimated(s), at));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [phase, calm]);

  // Back: once the review is in, the answer returns and the names are restored, then close.
  useEffect(() => {
    if (!ready) return;
    if (calm) {
      const t = window.setTimeout(onClose, 900);
      return () => window.clearTimeout(t);
    }
    const start = Math.max(0, 3100 - (performance.now() - sentAt.current));
    const timers = BACK.map(([s, at]) => window.setTimeout(() => setAnimated(s), start + at));
    timers.push(window.setTimeout(onClose, start + CLOSE_AFTER));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [ready, calm, onClose]);

  useEffect(() => {
    if (phase === 'crossing' && failed) onClose();
  }, [phase, failed, onClose]);

  const send = () => {
    sentAt.current = performance.now();
    setPhase('crossing');
    onSend();
  };

  const contractExcerpt = (parts.find((p) => p.kind === 'contract')?.text ?? '').slice(0, 160);
  const restored = stage === 'restored';
  const back = BACK.some(([s]) => s === stage);

  return (
    <D.Root
      open={open}
      onOpenChange={(o) => {
        if (o) return;
        if (phase === 'confirm') onCancel();
        else onClose();
      }}
    >
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-[rgb(0_0_0/0.6)] data-[state=open]:animate-[fade-in_200ms_ease-out]" />
        <D.Content className="surface-overlay fixed top-1/2 left-1/2 z-50 flex max-h-[92dvh] w-[min(68rem,calc(100vw-24px))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-sheet outline-none data-[state=open]:animate-[sheet-in_260ms_var(--ease-out-soft)]">
          <div className="border-b border-line px-5 py-4 sm:px-6">
            <D.Title className="text-title font-semibold text-fg">
              {phase === 'confirm' ? 'Send the masked text for the deep review?' : 'The airlock'}
            </D.Title>
            <D.Description className="mt-1 text-caption text-fg-2">
              {phase === 'confirm'
                ? 'This is exactly what leaves this computer. Original details stay on this device.'
                : back
                  ? 'The answer is back. Your browser is putting the real names in.'
                  : 'Only placeholders cross the line. The gateway checks the text once more before it leaves.'}
            </D.Description>
          </div>

          {phase === 'confirm' ? (
            <>
              <div className="grid min-h-0 flex-1 gap-0 overflow-y-auto md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:overflow-hidden">
                <Zone
                  tone="device"
                  title="This device"
                  icon={<Laptop className="size-4" aria-hidden="true" />}
                  sub="Stays here"
                >
                  <p className="text-body text-fg">
                    <span className="text-title font-semibold tabular-nums">{withheld}</span>{' '}
                    {withheld === 1 ? 'detail' : 'details'} withheld
                  </p>
                  <ul className="mt-3 flex flex-wrap gap-1.5">
                    {map.entities
                      .filter((e) => e.enabled)
                      .slice(0, 18)
                      .map((e) => (
                        <li key={e.id}>
                          <EntityChip
                            surface="dark"
                            kind={kindOf(e.type)}
                            placeholder={e.placeholder}
                          />
                        </li>
                      ))}
                  </ul>
                  <p className="mt-4 text-caption text-fg-2">
                    The names, addresses and numbers behind these placeholders never leave this
                    computer. The review comes back in placeholders and is restored here.
                  </p>
                </Zone>
                <Zone
                  tone="cloud"
                  title="Cloud"
                  icon={<Cloud className="size-4" aria-hidden="true" />}
                  sub="Gemini, through Firebase AI Logic"
                >
                  <dl className="grid grid-cols-3 gap-3">
                    <Stat label="Contract text, masked" value={count('contract')} />
                    <Stat label="Instructions" value={count('instructions')} />
                    <Stat label="Total characters" value={prompt.length} />
                  </dl>
                  <div
                    tabIndex={0}
                    aria-label="Exact text to be sent"
                    className="mt-4 max-h-[42dvh] overflow-y-auto rounded-control border border-line bg-base/60 p-3 md:max-h-[46dvh]"
                  >
                    <PayloadView payload={prompt} />
                  </div>
                </Zone>
              </div>
              <div className="flex flex-col-reverse gap-2 border-t border-line px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
                <Button variant="ghost" onClick={onCancel}>
                  Cancel
                </Button>
                <Button variant="primary" onClick={send}>
                  <Send className="size-4" aria-hidden="true" />
                  Send masked text
                </Button>
              </div>
            </>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
              <AirlockCrossing
                compact
                stage={stage}
                checkText={
                  stage === 'prepared'
                    ? 'Waiting for the masked text'
                    : stage === 'entering'
                      ? 'Sealing the chamber'
                      : stage === 'checking'
                        ? `Checking against ${withheld} masked values`
                        : stage === 'returning' || stage === 'home' || stage === 'restored'
                          ? 'Answer checked on arrival'
                          : '0 original values found'
                }
                device={
                  <div className="rounded-[12px] bg-paper px-4 py-3 font-serif text-[0.95rem] text-ink shadow-paper">
                    <p className="font-sans text-caption text-ink-muted">Kept on this device</p>
                    <p className="mt-1">
                      {withheld} {withheld === 1 ? 'detail' : 'details'}, including{' '}
                      {sample ? sample.value : 'names and numbers'}
                    </p>
                  </div>
                }
                outbound={
                  <div className="font-mono text-caption leading-5 text-fg-2">
                    <p className="text-fg-3">Outgoing · masked</p>
                    <p className="mt-1.5 line-clamp-4">
                      <PlaceholderText text={contractExcerpt} />
                    </p>
                  </div>
                }
                answer={
                  <div className="text-caption text-fg-2">
                    <p className="font-mono text-caption text-fg-3">
                      {restored ? 'Answer · restored on this device' : 'Answer · masked'}
                    </p>
                    <p className="mt-1.5 line-clamp-4 leading-[1.8]">
                      <AnswerText masked={answered?.summary ?? ''} map={map} restored={restored} />
                    </p>
                  </div>
                }
              />
              <p
                className="mt-5 text-center font-mono text-caption text-fg-2"
                role="status"
                aria-live="polite"
              >
                {back
                  ? restored
                    ? 'Restored on this device.'
                    : 'Answer received. Bringing it back through the airlock.'
                  : stage === 'reviewing'
                    ? `The cloud model is reading the masked contract · ${formatSeconds(seconds)}`
                    : 'Sending the masked text…'}
              </p>
              {!answered && (
                <div className="mt-4 flex justify-center">
                  <Button variant="ghost" size="sm" onClick={onClose}>
                    Keep reading while it works
                  </Button>
                </div>
              )}
            </div>
          )}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

/** The start of the masked answer: chips until restored, then the real values, scrambling in. */
function AnswerText({
  masked,
  map,
  restored,
}: {
  masked: string;
  map: EntityMap;
  restored: boolean;
}) {
  const text = masked.length > 150 ? `${masked.slice(0, 150).replace(/\s+\S*$/, '')}…` : masked;
  return (
    <>
      {text.split(/(\[[A-Z]+_\d+\])/g).map((part, i) => {
        const entity = map.entities.find((e) => e.placeholder === part);
        if (!entity) return <span key={i}>{part}</span>;
        return restored ? (
          <span key={i} className="rounded-[4px] bg-accent-wash px-1 font-medium text-fg">
            <ScrambleText text={entity.value} glyphs="abcdefghijklmnopqrstuvwxyz" />
          </span>
        ) : (
          <EntityChip key={i} surface="dark" kind={kindOf(entity.type)} placeholder={part} />
        );
      })}
    </>
  );
}

function Zone({
  tone,
  title,
  sub,
  icon,
  children,
}: {
  tone: 'device' | 'cloud';
  title: string;
  sub: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className={cn(
        'flex flex-col p-5 sm:p-6 md:min-h-0 md:overflow-y-auto',
        tone === 'device' ? 'bg-accent-wash/40' : 'border-t border-line md:border-t-0 md:border-l',
      )}
    >
      <p
        className={cn(
          'flex items-center gap-2 font-mono text-caption',
          tone === 'device' ? 'text-accent-ink' : 'text-cloud-ink',
        )}
      >
        {icon}
        {title}
      </p>
      <p className="mb-4 text-caption text-fg-2">{sub}</p>
      {children}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt className="text-caption text-fg-3">{label}</dt>
      <dd className="text-title font-semibold text-fg tabular-nums">
        {value.toLocaleString('en')}
      </dd>
    </div>
  );
}
