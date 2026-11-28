import { motion } from 'motion/react';
import { ArrowRight, RotateCcw, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useId, useState } from 'react';
import { Link } from 'react-router';
import type { StoredReview } from '../../core/cloudStore';
import type { ShieldLevel } from '../../core/types';
import { cn } from '../lib/cn';
import { useEntrance } from '../motion/hooks';
import { staggered } from '../motion/presets';
import { Button } from '../primitives/Button';
import { Dialog, DialogContent } from '../primitives/Dialog';
import { useToast } from '../primitives/toastContext';
import { explainStorageError } from '../session/errors';
import type { AppServices } from '../session/services';
import { deleteEverything } from '../session/store';
import { useAppServices } from '../session/useSession';
import { AppShell } from '../shell/AppShell';
import { SkeletonLines } from './parts';
import { SHIELD_TEXT } from './lib';

const CONFIRM_WORD = 'delete';

/** One History row: only safe fields from the saved, masked review. */
interface HistoryItem {
  id: string;
  docType: string;
  title: string;
  createdAt: number;
  shieldLevel: ShieldLevel;
  flags: { high: number; medium: number; low: number };
  lite: boolean;
}

function toItem(r: StoredReview): HistoryItem {
  const flags = { high: 0, medium: 0, low: 0 };
  for (const f of r.deepReview?.flags ?? []) if (f.severity in flags) flags[f.severity]++;
  return {
    id: r.id,
    docType: r.quickRead?.docType ?? '',
    title: r.title,
    createdAt: r.createdAt,
    shieldLevel: r.shieldLevel,
    flags,
    lite: r.deepReview?.lite === true,
  };
}

type ListState =
  | { status: 'loading' }
  | { status: 'ready'; items: HistoryItem[]; localCount: number }
  | { status: 'error'; error: unknown };

/** Loads the user's saved reviews (Firestore) and counts what this device keeps. */
function useHistory(services: AppServices | null) {
  const [state, setState] = useState<ListState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!services) return;
    let live = true;
    Promise.all([services.reviews.list(), services.local.documents.list()]).then(
      ([reviews, local]) =>
        live && setState({ status: 'ready', items: reviews.map(toItem), localCount: local.length }),
      (error: unknown) => live && setState({ status: 'error', error }),
    );
    return () => {
      live = false;
    };
  }, [services, attempt]);
  const reload = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }, []);
  return { state, reload };
}

/** "/history": the user's saved reviews, newest first, and a way to delete them all. */
export default function HistoryScreen() {
  const app = useAppServices();
  const services = app.status === 'ready' ? app.services : null;
  const { state, reload } = useHistory(services);
  const item = useEntrance();
  const failed = app.status === 'error' ? app.error : state.status === 'error' ? state.error : null;
  return (
    <AppShell>
      <div className="mx-auto max-w-[56rem] px-4 pt-10 pb-24 sm:px-6">
        <h1 className="text-heading font-semibold text-fg">History</h1>
        <p className="mt-3 max-w-[60ch] text-body text-fg-2">
          Reviews you have finished. Each is saved with placeholders in place of names, addresses
          and numbers; the contract itself and the real names stay on the device where you created
          the review.
        </p>

        {failed !== null ? (
          <LoadError error={failed} onRetry={app.status === 'error' ? app.retry : reload} />
        ) : state.status !== 'ready' ? (
          <div className="mt-10" aria-busy="true">
            <SkeletonLines lines={3} />
          </div>
        ) : state.items.length === 0 ? (
          <EmptyState />
        ) : (
          <motion.ul
            initial="hidden"
            animate="shown"
            variants={staggered()}
            className="mt-10 flex flex-col gap-3"
          >
            {state.items.map((h) => (
              <motion.li key={h.id} variants={item}>
                <Row item={h} />
              </motion.li>
            ))}
          </motion.ul>
        )}

        <DangerZone
          services={services}
          disabled={
            !services ||
            (state.status === 'ready' && state.items.length === 0 && state.localCount === 0)
          }
          onDone={reload}
        />
      </div>
    </AppShell>
  );
}

function LoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const e = explainStorageError(error, 'load');
  return (
    <div role="alert" className="surface mt-10 rounded-card p-5">
      <p className="text-body font-semibold text-fg">{e.title}</p>
      <p className="mt-1.5 text-caption text-fg-2">{e.body}</p>
      {e.detail && <p className="mt-1 font-mono text-caption text-fg-3">{e.detail}</p>}
      <Button size="sm" variant="secondary" className="mt-4" onClick={onRetry}>
        <RotateCcw className="size-3.5" aria-hidden="true" />
        Try again
      </Button>
    </div>
  );
}

function Row({ item }: { item: HistoryItem }) {
  const date = new Date(item.createdAt).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const body = (
    <>
      <span className="min-w-0">
        <span className="block truncate text-body font-medium text-fg">
          {item.docType || item.title}
        </span>
        <span className="mt-0.5 block text-caption text-fg-2">
          {date} · {SHIELD_TEXT[item.shieldLevel].name}
          {item.lite ? ' · Lite review' : ''}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-3">
        <Counts flags={item.flags} />
        <ArrowRight className="size-4 text-fg-3" aria-hidden="true" />
      </span>
    </>
  );
  const cls = 'surface flex items-center justify-between gap-4 rounded-card px-4 py-3.5 sm:px-5';
  return (
    <Link to={`/review/${item.id}`} className={cn(cls, 'hover:border-line-strong')}>
      {body}
    </Link>
  );
}

function Counts({ flags }: { flags: HistoryItem['flags'] }) {
  const all = [
    ['high', flags.high, 'bg-sev-high'],
    ['medium', flags.medium, 'bg-sev-medium'],
    ['low', flags.low, 'bg-sev-low'],
  ] as const;
  return (
    <span
      className="flex items-center gap-2.5"
      aria-label={`${flags.high} high, ${flags.medium} medium, ${flags.low} low`}
    >
      {all.map(([k, n, dot]) => (
        <span
          key={k}
          className="flex items-center gap-1 font-mono text-caption text-fg-2 tabular-nums"
          aria-hidden="true"
        >
          <span className={cn('size-2 rounded-full', dot)} />
          {n}
        </span>
      ))}
    </span>
  );
}

/** Empty: a small drawing made of placeholder chips, and a way to start. */
function EmptyState() {
  const chip = (kind: string, w: string, extra = '') => (
    <span
      className={cn('block h-5 rounded-[7px]', w, extra)}
      style={{
        background: `var(--chip-${kind}-bg)`,
        boxShadow: `inset 0 0 0 1px var(--chip-${kind}-line)`,
      }}
    />
  );
  return (
    <div className="mt-14 flex flex-col items-center text-center">
      <div aria-hidden="true" className="w-56 rounded-[14px] bg-paper p-5 shadow-paper">
        <span className="block h-2 w-24 rounded-full bg-[color-mix(in_srgb,var(--ink)_14%,transparent)]" />
        <span className="mt-4 flex items-center gap-2">
          <span className="block h-2 w-10 rounded-full bg-[color-mix(in_srgb,var(--ink)_10%,transparent)]" />
          {chip('person', 'w-20')}
        </span>
        <span className="mt-2.5 flex items-center gap-2">
          {chip('address', 'w-24')}
          <span className="block h-2 w-12 rounded-full bg-[color-mix(in_srgb,var(--ink)_10%,transparent)]" />
        </span>
        <span className="mt-2.5 flex items-center gap-2">
          <span className="block h-2 w-8 rounded-full bg-[color-mix(in_srgb,var(--ink)_10%,transparent)]" />
          {chip('id', 'w-14')}
          {chip('org', 'w-12')}
        </span>
      </div>
      <h2 className="mt-8 text-title font-semibold text-fg">No reviews yet</h2>
      <p className="mt-2 max-w-[44ch] text-body text-fg-2">
        When you finish a review, it appears here with its date and what was flagged.
      </p>
      <Button asChild variant="primary" className="mt-6">
        <Link to="/start">
          Start a review
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </Button>
    </div>
  );
}

function DangerZone({
  services,
  disabled,
  onDone,
}: {
  services: AppServices | null;
  disabled: boolean;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const fieldId = useId();
  const toast = useToast();
  return (
    <section
      aria-labelledby="danger-title"
      className="mt-16 rounded-card border border-sev-high/40 p-5"
    >
      <h2 id="danger-title" className="text-body font-semibold text-fg">
        Delete everything
      </h2>
      <p className="mt-1 text-caption text-fg-2">
        Removes every contract and name kept on this device and every saved review, then starts a
        new anonymous identity. It cannot be undone.
      </p>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          setTyped('');
        }}
      >
        <Button
          variant="secondary"
          className="mt-4 text-sev-high"
          disabled={disabled}
          onClick={() => setOpen(true)}
        >
          <Trash2 className="size-4" aria-hidden="true" />
          Delete everything
        </Button>
        <DialogContent
          title="Delete every review?"
          description="This deletes the contracts and names kept on this device and every saved review. It cannot be undone."
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (typed.trim().toLowerCase() !== CONFIRM_WORD || !services || busy) return;
              setBusy(true);
              deleteEverything(services)
                .then(
                  () => toast('Everything deleted'),
                  (error: unknown) => {
                    const x = explainStorageError(error, 'delete');
                    toast(`Deleted on this device. ${x.title}: ${x.body}`);
                  },
                )
                .finally(() => {
                  setBusy(false);
                  setOpen(false);
                  onDone();
                });
            }}
          >
            <label htmlFor={fieldId} className="text-body text-fg-2">
              Type <span className="font-mono text-fg">{CONFIRM_WORD}</span> to confirm
            </label>
            <input
              id={fieldId}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              className="mt-2 h-11 w-full rounded-control border border-line-strong bg-base px-3 text-body text-fg"
            />
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="secondary"
                className="text-sev-high"
                disabled={typed.trim().toLowerCase() !== CONFIRM_WORD || busy}
              >
                Delete everything
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
