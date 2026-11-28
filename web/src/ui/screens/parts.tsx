import {
  AlertTriangle,
  ArrowLeft,
  Cloud,
  Keyboard,
  Laptop,
  RotateCcw,
  Shield,
  ShieldHalf,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { Route, ShieldLevel } from '../../core/types';
import { cn } from '../lib/cn';
import { Button } from '../primitives/Button';
import { Dialog, DialogContent } from '../primitives/Dialog';
import { explainError, type CloudActivity } from '../session/errors';
import { routeLabel, SHIELD_TEXT, useShortcut } from './lib';

/** Grey shimmer bars standing in for content that is on its way. */
export function Skeleton({ className, paper = false }: { className?: string; paper?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn('skeleton block h-3', paper && 'skeleton-paper', className)}
    />
  );
}

/** Several skeleton lines of decreasing width, for a paragraph still loading. */
export function SkeletonLines({ lines = 3, paper = false }: { lines?: number; paper?: boolean }) {
  const widths = ['w-full', 'w-[92%]', 'w-[78%]', 'w-[86%]', 'w-[60%]'];
  return (
    <span className="flex flex-col gap-2.5 py-1">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} paper={paper} className={widths[i % widths.length] ?? 'w-full'} />
      ))}
    </span>
  );
}

/** A small badge naming where a result came from, with the route colour. */
export function RouteBadge({
  routes,
  className,
}: {
  routes: readonly (Route | null)[];
  className?: string;
}) {
  const label = routeLabel(routes);
  if (!label) return null;
  const device = label === 'On device';
  const cloud = label === 'Cloud';
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-mono text-caption whitespace-nowrap',
        device && 'bg-accent-wash text-accent-ink',
        cloud && 'bg-cloud-wash text-cloud-ink',
        !device && !cloud && 'bg-raised text-fg-2 shadow-[inset_0_0_0_1px_var(--line)]',
        className,
      )}
    >
      {device ? (
        <Laptop className="size-3.5" aria-hidden="true" />
      ) : cloud ? (
        <Cloud className="size-3.5" aria-hidden="true" />
      ) : (
        <>
          <Laptop className="size-3.5" aria-hidden="true" />
          <Cloud className="-ml-1 size-3.5" aria-hidden="true" />
        </>
      )}
      {label}
    </span>
  );
}

/** "Full shield" or "Basic shield", with its one-line explanation. */
export function ShieldBadge({ level, explain = true }: { level: ShieldLevel; explain?: boolean }) {
  const Icon = level === 'full' ? Shield : ShieldHalf;
  return (
    <div className="flex items-start gap-2.5">
      <span
        className={cn(
          'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-caption font-medium',
          level === 'full'
            ? 'bg-accent-wash text-accent-ink'
            : 'bg-raised text-sev-medium shadow-[inset_0_0_0_1px_var(--line-strong)]',
        )}
      >
        <Icon className="size-3.5" aria-hidden="true" />
        {SHIELD_TEXT[level].name}
      </span>
      {explain && <p className="text-caption text-fg-2">{SHIELD_TEXT[level].line}</p>}
    </div>
  );
}

/** What went wrong, in plain words, with a retry when it can help. */
export function ErrorPanel({
  error,
  activity = 'unknown',
  onRetry,
  retryLabel = 'Try again',
  extra,
  className,
}: {
  error: unknown;
  /** What the ledger says left the device, so the sentence about it is exactly true. */
  activity?: CloudActivity;
  onRetry?: () => void;
  retryLabel?: string;
  extra?: ReactNode;
  className?: string;
}) {
  const e = explainError(error, activity);
  return (
    <div role="alert" className={cn('surface rounded-card p-5', className)}>
      <p className="flex items-center gap-2 text-body font-semibold text-fg">
        <AlertTriangle className="size-4 shrink-0 text-sev-high" aria-hidden="true" />
        {e.title}
      </p>
      <p className="mt-1.5 text-caption text-fg-2">{e.body}</p>
      {e.detail && <p className="mt-1 font-mono text-caption text-fg-3">{e.detail}</p>}
      {(onRetry && e.retry) || extra ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {onRetry && e.retry && (
            <Button size="sm" variant="secondary" onClick={onRetry}>
              <RotateCcw className="size-3.5" aria-hidden="true" />
              {retryLabel}
            </Button>
          )}
          {extra}
        </div>
      ) : null}
    </div>
  );
}

/** For a review id that is neither open in this tab nor saved (for example unfinished, then reloaded). */
export function NotOpen({ what }: { what: string }) {
  return (
    <div className="mx-auto max-w-[40rem] px-4 pt-16 pb-24 text-center sm:px-6">
      <h1 className="text-heading font-semibold text-fg">This {what} is no longer open</h1>
      <p className="mt-4 text-body text-fg-2">
        Airlock keeps a review in this tab’s memory until it is finished, so an unfinished one is
        gone after a reload or in a new tab. Finished reviews are listed in History.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Button asChild variant="primary">
          <Link to="/start">Start a review</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link to="/history">History</Link>
        </Button>
      </div>
    </div>
  );
}

/** A quiet "Back" link for the top of a screen. */
export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Button asChild variant="ghost" size="sm" className="-ml-3">
      <Link to={to}>
        <ArrowLeft className="size-4" aria-hidden="true" />
        {children}
      </Link>
    </Button>
  );
}

const SHORTCUTS: [string, string][] = [
  ['m', 'Mask the selected text (Shield screen)'],
  ['?', 'Show these shortcuts'],
  ['Esc', 'Close a dialog, drawer or menu'],
  ['Tab', 'Move to the next control'],
];

/** "?" opens the keyboard shortcuts; a small button in the corner does the same. */
export function ShortcutsHelp() {
  const [open, setOpen] = useState(false);
  useShortcut('?', () => setOpen(true));
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-control px-2 py-1 text-caption text-fg-3 hover:text-fg max-sm:hidden"
      >
        <Keyboard className="size-4" aria-hidden="true" />
        Shortcuts
        <kbd className="rounded border border-line px-1 font-mono text-caption">?</kbd>
      </button>
      <DialogContent title="Keyboard shortcuts">
        <dl className="grid grid-cols-[4rem_1fr] gap-x-4 gap-y-3">
          {SHORTCUTS.map(([k, what]) => (
            <div key={k} className="contents">
              <dt>
                <kbd className="rounded-[6px] border border-line-strong bg-raised px-2 py-0.5 font-mono text-caption text-fg">
                  {k}
                </kbd>
              </dt>
              <dd className="text-body text-fg-2">{what}</dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}

/** A visible label when a scripted model stands in for Gemini (development e2e runs only). */
export function ScriptedNote({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p className="rounded-control border border-dashed border-line-strong px-3 py-2 font-mono text-caption text-fg-2">
      {text}
    </p>
  );
}

/** Polite screen reader announcement of the latest message. */
export function LiveAnnouncer({ message }: { message: string }) {
  return (
    <p className="sr-only" role="status" aria-live="polite">
      {message}
    </p>
  );
}
