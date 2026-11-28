import { Receipt as ReceiptIcon } from 'lucide-react';
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { Link, useParams } from 'react-router';
import type { PipelineState } from '../../core/pipeline';
import { contractParties, deadlinesAndPeriods } from '../../core/keyTerms';
import { buildReceipt, detailsKeptFromSummary } from '../../core/receipt';
import type { QuickRead, Severity } from '../../core/types';
import { unmaskQuickRead } from '../../core/unmask';
import { DocumentSheet } from '../components/DocumentSheet';
import { cn } from '../lib/cn';
import { Button } from '../primitives/Button';
import { flagRanges, splitByRanges } from '../session/highlights';
import { explainStorageError } from '../session/errors';
import { getSaveState, subscribeSaves } from '../session/store';
import { useOpenSaved, useSession } from '../session/useSession';
import { AppShell } from '../shell/AppShell';
import { useOnline } from '../shell/useOnline';
import { ChatBox } from './ChatBox';
import { DeepReviewPanel } from './DeepReviewPanel';
import {
  BackLink,
  NotOpen,
  ScriptedNote,
  ShieldBadge,
  ShortcutsHelp,
  SkeletonLines,
} from './parts';
import { QuickReadCard } from './QuickReadCard';
import { ReceiptDrawer } from './ReceiptDrawer';
import { reviewOf } from './lib';

/** The quick read so far, from whichever state carries it. */
function quickOf(state: PipelineState): { qr: QuickRead | null; done: number; total: number } {
  if ('quickRead' in state) {
    const n = state.doc.sections.length;
    return { qr: state.quickRead, done: n, total: n };
  }
  if ('quick' in state)
    return { qr: state.quick.partial, done: state.quick.done, total: state.quick.total };
  return { qr: null, done: 0, total: 0 };
}

// Fixed paper tints (tokens.css --mark-*): always visible, readable, the same in both themes.
/** The quiet line on a saved review opened where its entity map is not stored. */
export const NAMES_ELSEWHERE =
  'The real names for this review are stored only on the device where you created it.';

const MARK: Record<Severity, string> = {
  high: 'bg-[var(--mark-high-bg)] shadow-[inset_0_-2px_0_var(--mark-high-line)]',
  medium: 'bg-[var(--mark-medium-bg)] shadow-[inset_0_-2px_0_var(--mark-medium-line)]',
  low: 'bg-[var(--mark-low-bg)] shadow-[inset_0_-2px_0_var(--mark-low-line)]',
};

/** "/review/:id": the document on the left, the analysis on the right (tabs on narrow screens). */
export default function ReviewScreen() {
  const { id } = useParams();
  const { session, state } = useSession(id);
  const opened = useOpenSaved(id, !session);
  const saveState = useSyncExternalStore(
    subscribeSaves,
    () => getSaveState(id),
    () => undefined,
  );
  const online = useOnline();
  const [tab, setTab] = useState<'analysis' | 'document'>('analysis');
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [pulse, setPulse] = useState<number | null>(null);

  const doc = 'doc' in state && state.doc ? state.doc : null;
  const review = useMemo(() => reviewOf(state, doc?.map ?? null), [state, doc?.map]);
  const quick = quickOf(state);
  const [lastQuick, setLastQuick] = useState(quick);
  const fresh = quick.qr !== null || quick.total > 0;
  if (
    fresh &&
    (quick.qr !== lastQuick.qr || quick.done !== lastQuick.done || quick.total !== lastQuick.total)
  )
    setLastQuick(quick);
  const shown = fresh ? quick : lastQuick;
  const qr = useMemo(
    () => (shown.qr && doc ? unmaskQuickRead(shown.qr, doc.map) : null),
    [shown.qr, doc],
  );

  // Parties and deadlines come from the contract in code, never from the model (no date maths there).
  const parties = useMemo(() => (doc ? contractParties(doc.originalText, doc.map) : []), [doc]);
  const terms = useMemo(
    () => (doc ? deadlinesAndPeriods(doc.originalText) : { deadlines: [], money: [] }),
    [doc],
  );
  const rawReview = state.status === 'done' || state.status === 'reviewing' ? state.review : null;
  const ranges = useMemo(
    () => (doc && rawReview ? flagRanges(doc.originalText, doc.map, rawReview.flags) : []),
    [doc, rawReview],
  );
  const located = useMemo(() => new Set(ranges.map((r) => r.flag)), [ranges]);
  const pieces = useMemo(() => (doc ? splitByRanges(doc.originalText, ranges) : []), [doc, ranges]);

  const show = useCallback((flag: number) => {
    setTab('document');
    setPulse(null);
    requestAnimationFrame(() => {
      const el = document.getElementById(`clause-${flag}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.focus({ preventScroll: true });
      setPulse(flag);
    });
  }, []);

  if (!session) {
    return (
      <AppShell>
        {opened.status === 'opening' ? (
          <div className="mx-auto max-w-[40rem] px-4 pt-16 pb-24 sm:px-6" aria-busy="true">
            <p className="text-body text-fg-2">Opening your saved review…</p>
            <div className="mt-6">
              <SkeletonLines lines={4} />
            </div>
          </div>
        ) : opened.status === 'error' ? (
          <SavedError error={opened.error} onRetry={opened.retry} />
        ) : (
          <NotOpen what="review" />
        )}
      </AppShell>
    );
  }
  const saved = session.saved;
  const namesElsewhere = saved?.names === 'placeholders';

  const receipt =
    doc && namesElsewhere && saved
      ? {
          ...saved.receiptSummary,
          unmaskedByChoice: saved.receiptSummary.unmaskedByChoice ?? 0,
          entries: [],
        }
      : doc
        ? buildReceipt(
            doc.docId,
            doc.originalText,
            doc.map,
            session.services.ledger.entriesFor(doc.docId),
          )
        : null;

  return (
    <AppShell>
      <div className="sticky top-16 z-20 border-b border-line bg-base">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <h1 className="truncate text-body font-semibold text-fg sm:text-title">Your review</h1>
            <p className="truncate text-caption text-fg-2">{session.title}</p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={!receipt}
            onClick={() => setReceiptOpen(true)}
            aria-haspopup="dialog"
          >
            <ReceiptIcon className="size-4" aria-hidden="true" />
            Privacy receipt
          </Button>
        </div>
        <div
          role="tablist"
          aria-label="View"
          className="mx-auto flex max-w-[1200px] gap-1 px-4 pb-2 sm:px-6 lg:hidden"
        >
          {(['analysis', 'document'] as const).map((t) => (
            <button
              key={t}
              role="tab"
              type="button"
              id={`tab-${t}`}
              aria-selected={tab === t}
              aria-controls={`panel-${t}`}
              onClick={() => setTab(t)}
              className={cn(
                'rounded-control px-3 py-1.5 text-caption font-medium',
                tab === t
                  ? 'bg-raised text-fg shadow-[inset_0_0_0_1px_var(--line-strong)]'
                  : 'text-fg-2',
              )}
            >
              {t === 'analysis' ? 'Analysis' : 'Document'}
            </button>
          ))}
        </div>
      </div>

      <div className="mx-auto max-w-[1200px] px-4 pt-6 pb-24 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {saved ? (
            <BackLink to="/history">History</BackLink>
          ) : (
            <BackLink to={`/shield/${session.id}`}>Masking</BackLink>
          )}
          <ShortcutsHelp />
        </div>
        {namesElsewhere && (
          <p className="mt-4 rounded-control border border-line px-3 py-2 text-caption text-fg-2">
            {NAMES_ELSEWHERE}
          </p>
        )}
        {saveState?.status === 'failed' && <SaveFailed error={saveState.error} />}
        <div className="mt-4 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)] lg:gap-10">
          <div
            id="panel-document"
            role="tabpanel"
            aria-labelledby="tab-document"
            className={cn('min-w-0', tab !== 'document' && 'max-lg:hidden')}
          >
            <div className="lg:sticky lg:top-36">
              <DocumentSheet label={`${session.title}, with flagged clauses highlighted`}>
                <div className="max-h-none overflow-y-auto px-6 py-8 whitespace-pre-wrap sm:px-10 sm:py-10 lg:max-h-[calc(100dvh-11rem)]">
                  {doc
                    ? pieces.map((p) =>
                        p.flag === null || !rawReview ? (
                          <span key={p.start}>{p.text}</span>
                        ) : (
                          <mark
                            key={p.start}
                            id={`clause-${p.flag}`}
                            tabIndex={-1}
                            className={cn(
                              'rounded-[3px] text-ink outline-none',
                              MARK[rawReview.flags[p.flag]?.severity ?? 'low'],
                              pulse === p.flag && 'clause-pulse',
                            )}
                          >
                            {p.text}
                          </mark>
                        ),
                      )
                    : null}
                </div>
              </DocumentSheet>
            </div>
          </div>

          <div
            id="panel-analysis"
            role="tabpanel"
            aria-labelledby="tab-analysis"
            className={cn('flex min-w-0 flex-col gap-8', tab !== 'analysis' && 'max-lg:hidden')}
          >
            {doc && <ShieldBadge level={doc.map.shieldLevel} />}
            <ScriptedNote text={session.services.scripted} />
            <QuickReadCard
              quickRead={qr}
              done={shown.done}
              total={shown.total}
              parties={parties}
              deadlines={terms.deadlines}
              periodMoney={terms.money}
            />
            <DeepReviewPanel
              session={session}
              state={state}
              online={online}
              located={located}
              onShow={show}
            />
            {state.status === 'done' && review && !namesElsewhere && (
              <ChatBox session={session} online={online} />
            )}
          </div>
        </div>
      </div>

      {receipt && doc && (
        <ReceiptDrawer
          open={receiptOpen}
          onOpenChange={setReceiptOpen}
          receipt={receipt}
          map={doc.map}
          title={session.title}
          {...(namesElsewhere && saved
            ? {
                saved: {
                  promptVersion: saved.promptVersion,
                  detailsKept: detailsKeptFromSummary(saved.receiptSummary),
                },
              }
            : {})}
        />
      )}
    </AppShell>
  );
}

/** Shown when a saved review could not be opened (offline, App Check, permissions). */
function SavedError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const e = explainStorageError(error, 'open');
  return (
    <div className="mx-auto max-w-[40rem] px-4 pt-16 pb-24 text-center sm:px-6" role="alert">
      <h1 className="text-heading font-semibold text-fg">{e.title}</h1>
      <p className="mt-4 text-body text-fg-2">{e.body}</p>
      {e.detail && <p className="mt-2 font-mono text-caption text-fg-3">{e.detail}</p>}
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Button variant="primary" onClick={onRetry}>
          Try again
        </Button>
        <Button asChild variant="secondary">
          <Link to="/history">History</Link>
        </Button>
      </div>
    </div>
  );
}

/** A quiet line when the finished review could not be saved to History. */
function SaveFailed({ error }: { error: unknown }) {
  const e = explainStorageError(error, 'save');
  return (
    <p className="mt-4 rounded-control border border-line px-3 py-2 text-caption text-fg-2">
      {e.title}. {e.body}
    </p>
  );
}
