import {
  Copy,
  Cpu,
  Crosshair,
  ListPlus,
  MessageCircleQuestion,
  OctagonAlert,
  RotateCcw,
} from 'lucide-react';
import type { DeepReview, Flag, Severity } from '../../core/types';
import { cn } from '../lib/cn';
import { Button } from '../primitives/Button';
import { LEGAL_LINE } from '../shell/Footer';
import { useCopy, allQuestions } from './lib';

const SEVERITY: Record<Severity, { title: string; dot: string; text: string }> = {
  high: { title: 'High', dot: 'bg-sev-high', text: 'text-sev-high' },
  medium: { title: 'Medium', dot: 'bg-sev-medium', text: 'text-sev-medium' },
  low: { title: 'Low', dot: 'bg-sev-low', text: 'text-sev-low' },
};

/**
 * The deep (or lite) review, already unmasked: summary, hidden-instruction warnings, flags by
 * severity, what seems missing, points to raise. Model output is rendered as text only.
 */
export function ReviewResults({
  review,
  located,
  onShow,
  onRunFull,
  canRunFull,
}: {
  review: DeepReview;
  /** Flag indexes that have a highlight in the document. */
  located: ReadonlySet<number>;
  onShow: (flag: number) => void;
  onRunFull: () => void;
  canRunFull: boolean;
}) {
  const copy = useCopy();
  const indexed = review.flags.map((f, i) => ({ f, i }));
  // Only flags the deterministic detector confirmed (core/deepReview.ts checkInjectionFlags).
  const injections = indexed.filter(({ f }) => f.injection === true);
  const others = indexed.filter(({ f }) => f.injection !== true);
  const questions = allQuestions(review);

  return (
    <div className="flex flex-col gap-6">
      {review.replay && (
        <p className="rounded-control border border-dashed border-line-strong px-3 py-2 font-mono text-caption text-fg-2">
          Replay (development only): {review.replay}. No cloud call was made.
        </p>
      )}
      {review.lite && (
        <div className="rounded-card border border-line-strong bg-raised p-4" role="note">
          <p className="flex items-center gap-2 text-body font-semibold text-fg">
            <Cpu className="size-4 text-accent-ink" aria-hidden="true" />
            Lite review on this device
          </p>
          <p className="mt-1 text-caption text-fg-2">
            {review.liteReason ??
              'The cloud review was not available, so a shorter review ran here.'}{' '}
            It checks one section at a time and lists at most six points.
          </p>
          {canRunFull && (
            <Button size="sm" variant="secondary" className="mt-3" onClick={onRunFull}>
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Run full review
            </Button>
          )}
        </div>
      )}

      <section aria-labelledby="summary-title">
        <h3 id="summary-title" className="text-caption font-medium text-fg-3">
          Summary
        </h3>
        <p className="mt-2 text-body text-fg">{review.summary}</p>
      </section>

      {injections.length > 0 && (
        <section
          aria-labelledby="injection-title"
          className="rounded-card border border-sev-high bg-[color-mix(in_srgb,var(--sev-high)_9%,var(--surface-raised))] p-5"
        >
          <h3
            id="injection-title"
            className="flex items-center gap-2 text-title font-semibold text-fg"
          >
            <OctagonAlert className="size-5 shrink-0 text-sev-high" aria-hidden="true" />
            Hidden instruction found in this contract
          </h3>
          <p className="mt-2 text-body text-fg-2">
            {injections.length === 1
              ? 'This text speaks'
              : `These ${injections.length} passages speak`}{' '}
            to AI or review software, not to you. Airlock treated{' '}
            {injections.length === 1 ? 'it' : 'them'} as data and did not follow{' '}
            {injections.length === 1 ? 'it' : 'them'}. Someone may have tried to steer an automated
            review, which is worth asking about.
          </p>
          <ul className="mt-4 flex flex-col gap-3">
            {injections.map(({ f, i }) => (
              <li key={i}>
                <FlagCard
                  flag={f}
                  index={i}
                  located={located.has(i)}
                  onShow={onShow}
                  copy={copy}
                  warning
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      {(['high', 'medium', 'low'] as const).map((sev) => {
        const group = others.filter(({ f }) => f.severity === sev);
        if (group.length === 0) return null;
        return (
          <section key={sev} aria-labelledby={`sev-${sev}`}>
            <h3
              id={`sev-${sev}`}
              className="flex items-center gap-2 text-caption font-medium text-fg"
            >
              <span aria-hidden="true" className={cn('size-2 rounded-full', SEVERITY[sev].dot)} />
              {SEVERITY[sev].title} <span className="text-fg-3">({group.length})</span>
            </h3>
            <ul className="mt-3 flex flex-col gap-3">
              {group.map(({ f, i }) => (
                <li key={i}>
                  <FlagCard
                    flag={f}
                    index={i}
                    located={located.has(i)}
                    onShow={onShow}
                    copy={copy}
                  />
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      {review.flags.length === 0 && (
        <p className="rounded-card border border-line p-4 text-body text-fg-2">
          No clause stood out in this review. The whole document is still there to read.
        </p>
      )}

      {review.missingClauses.length > 0 && (
        <section aria-labelledby="missing-title">
          <h3
            id="missing-title"
            className="flex items-center gap-2 text-caption font-medium text-fg"
          >
            <ListPlus className="size-4 text-fg-3" aria-hidden="true" />
            What seems to be missing
          </h3>
          <ul className="mt-3 flex flex-col gap-4">
            {review.missingClauses.map((m, i) => (
              <li key={i} className="text-body text-fg-2">
                <LeadText text={m} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {review.negotiationPoints.length > 0 && (
        <section aria-labelledby="points-title">
          <h3
            id="points-title"
            className="flex items-center gap-2 text-caption font-medium text-fg"
          >
            <MessageCircleQuestion className="size-4 text-fg-3" aria-hidden="true" />
            Points you could raise
          </h3>
          <ul className="mt-3 flex flex-col gap-4">
            {review.negotiationPoints.map((m, i) => (
              <li key={i} className="text-body text-fg-2">
                <LeadText text={m} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {questions && (
        <div>
          <Button variant="secondary" onClick={() => void copy(questions, 'Questions copied')}>
            <Copy className="size-4" aria-hidden="true" />
            Copy all questions
          </Button>
        </div>
      )}
      <p className="text-caption text-fg-2">{LEGAL_LINE}</p>
    </div>
  );
}

function FlagCard({
  flag,
  index,
  located,
  onShow,
  copy,
  warning = false,
}: {
  flag: Flag;
  index: number;
  located: boolean;
  onShow: (flag: number) => void;
  copy: (text: string, done?: string) => Promise<void>;
  warning?: boolean;
}) {
  const sev = SEVERITY[flag.severity];
  return (
    <article
      aria-label={`${sev.title} severity point`}
      className={cn('rounded-card p-4 sm:p-5', warning ? 'bg-overlay/70' : 'surface')}
    >
      <blockquote className="border-l-2 border-line-strong pl-3 font-serif text-doc text-fg">
        {flag.clauseQuote}
      </blockquote>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        {!warning && (
          <span className={cn('font-mono text-caption', sev.text)}>{sev.title} severity</span>
        )}
        {flag.quoteRepaired && (
          <span className="text-caption text-fg-3">Quote matched to nearest sentence</span>
        )}
        {!flag.quoteVerified && !flag.quoteRepaired && (
          <span className="text-caption text-sev-medium">Quote could not be matched</span>
        )}
        {located && (
          <Button variant="quiet" size="sm" className="h-auto px-0" onClick={() => onShow(index)}>
            <Crosshair className="size-3.5" aria-hidden="true" />
            Show in document
          </Button>
        )}
      </div>
      <p className="mt-3 text-body text-fg-2">{flag.why}</p>
      {flag.askBeforeSigning.trim() !== '' && (
        <div className="mt-3 flex items-start justify-between gap-3 rounded-control bg-raised px-3 py-2.5">
          <p className="text-body text-fg">
            <span className="block text-caption text-fg-3">Ask before signing</span>
            {flag.askBeforeSigning}
          </p>
          <button
            type="button"
            onClick={() => void copy(flag.askBeforeSigning, 'Question copied')}
            aria-label="Copy this question"
            className="grid size-8 shrink-0 place-items-center rounded-control text-fg-3 hover:bg-overlay hover:text-fg"
          >
            <Copy className="size-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </article>
  );
}

/** "Deposit return: how and when..." with the lead phrase (before the first colon) in bold. */
function LeadText({ text }: { text: string }) {
  const at = text.indexOf(':');
  if (at <= 0 || at > 90) return <span className="text-fg">{text}</span>;
  return (
    <>
      <span className="font-semibold text-fg">{text.slice(0, at + 1)}</span>
      {text.slice(at + 1)}
    </>
  );
}
