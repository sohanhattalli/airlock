import { motion } from 'motion/react';
import { ArrowRight, Trash2 } from 'lucide-react';
import { useId, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { cn } from '../lib/cn';
import { useEntrance } from '../motion/hooks';
import { staggered } from '../motion/presets';
import { Button } from '../primitives/Button';
import { Dialog, DialogContent } from '../primitives/Dialog';
import { useToast } from '../primitives/toastContext';
import { clearHistory, listHistory, subscribeHistory, type HistoryItem } from '../session/history';
import { getSession } from '../session/store';
import { AppShell } from '../shell/AppShell';
import { SHIELD_TEXT } from './lib';

const CONFIRM_WORD = 'delete';

/** "/history": past reviews in this browser, newest first, and a way to delete them all. */
export default function HistoryScreen() {
  const items = useSyncExternalStore(subscribeHistory, listHistory, listHistory);
  const item = useEntrance();
  return (
    <AppShell>
      <div className="mx-auto max-w-[56rem] px-4 pt-10 pb-24 sm:px-6">
        <h1 className="text-heading font-semibold text-fg">History</h1>
        <p className="mt-3 max-w-[60ch] text-body text-fg-2">
          Reviews from this browser. The list keeps only the document type, the date, the shield
          level and how many points were flagged: never the contract or anyone’s details.
        </p>

        {items.length === 0 ? (
          <EmptyState />
        ) : (
          <motion.ul
            initial="hidden"
            animate="shown"
            variants={staggered()}
            className="mt-10 flex flex-col gap-3"
          >
            {items.map((h) => (
              <motion.li key={h.id} variants={item}>
                <Row item={h} />
              </motion.li>
            ))}
          </motion.ul>
        )}

        <DangerZone disabled={items.length === 0} />
      </div>
    </AppShell>
  );
}

function Row({ item }: { item: HistoryItem }) {
  const open = getSession(item.id) !== undefined;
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
          {item.title} · {date} · {SHIELD_TEXT[item.shieldLevel].name}
          {item.lite ? ' · Lite review' : ''}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-3">
        <Counts flags={item.flags} />
        {open && <ArrowRight className="size-4 text-fg-3" aria-hidden="true" />}
      </span>
    </>
  );
  const cls = 'surface flex items-center justify-between gap-4 rounded-card px-4 py-3.5 sm:px-5';
  return open ? (
    <Link to={`/review/${item.id}`} className={cn(cls, 'hover:border-line-strong')}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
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

function DangerZone({ disabled }: { disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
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
        Removes every review from this browser’s history. It cannot be undone.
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
          description="This removes the whole list from this browser. It cannot be undone."
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (typed.trim().toLowerCase() !== CONFIRM_WORD) return;
              clearHistory();
              setOpen(false);
              toast('History deleted');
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
                disabled={typed.trim().toLowerCase() !== CONFIRM_WORD}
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
