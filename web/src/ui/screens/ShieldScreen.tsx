import {
  ArrowRight,
  ChevronDown,
  Laptop,
  ListChecks,
  Lock,
  RotateCcw,
  ScanText,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  addUserEntity,
  maskAsNames,
  notUnmaskedEntities,
  toggleEntity,
} from '../../core/entityMap';
import { namesLeftVisible, type NameCandidate } from '../../core/nameCandidates';
import type { DocState, PipelineState } from '../../core/pipeline';
import {
  changeEntityType,
  previewMap,
  segmentText,
  setTypesMasked,
  detailsKeptOnDevice,
} from '../../core/shieldView';
import { findOccurrences } from '../../core/text';
import type { EntityMap, EntityType } from '../../core/types';
import { DocumentSheet } from '../components/DocumentSheet';
import { cn } from '../lib/cn';
import { Button } from '../primitives/Button';
import { Drawer } from '../primitives/Drawer';
import { cloudActivity } from '../session/errors';
import { startSession } from '../session/store';
import { useSession } from '../session/useSession';
import { AppShell } from '../shell/AppShell';
import {
  BackLink,
  ErrorPanel,
  LiveAnnouncer,
  NotOpen,
  ScriptedNote,
  ShortcutsHelp,
  SkeletonLines,
} from './parts';
import { NamesGate } from './NamesGate';
import { ShieldPanel } from './ShieldPanel';
import { DecryptValue, EntityToken, PossibleToken } from './shieldTokens';
import { useElapsed, formatSeconds, useShortcut, guessType, TYPE_NAMES } from './lib';

type Masking = Extract<PipelineState, { status: 'masking' }>;

/** "/shield/:id": watch the masking, then check it, fix it and continue. */
export default function ShieldScreen() {
  const { id } = useParams();
  const { session, state } = useSession(id);
  const navigate = useNavigate();
  const [panelOpen, setPanelOpen] = useState(false);
  const [ignored, setIgnored] = useState<ReadonlySet<string>>(new Set());
  // Basic shield: name-like text left visible, shown before anything can reach the cloud.
  const [gate, setGate] = useState<readonly string[]>([]);

  if (!session) {
    return (
      <AppShell>
        <NotOpen what="document" />
      </AppShell>
    );
  }
  const pipeline = session.pipeline;
  const doc: DocState | null = 'doc' in state && state.doc ? state.doc : null;
  const editable = state.status === 'awaitingShieldReview';
  // After "Looks right, continue" the review uses this masking, so it can no longer change here.
  const locked = doc !== null && !editable;
  const update = (map: EntityMap) => editable && pipeline.updateMap(map);

  const handlers = doc && {
    onToggle: (entityId: string) => update(toggleEntity(doc.map, entityId)),
    onMaskTypes: (types: Parameters<typeof setTypesMasked>[1], on: boolean) =>
      update(setTypesMasked(doc.map, types, on)),
    onMaskPossible: (c: NameCandidate) => update(addUserEntity(doc.map, c.text, 'PERSON')),
    onIgnorePossible: (c: NameCandidate) => setIgnored((s) => new Set(s).add(c.text)),
  };
  const possible = doc ? doc.possibleNames.filter((c) => !ignored.has(c.text)) : [];

  const proceed = () => {
    // Basic shield: no model checked the names, and the next step may use the cloud. Ask first.
    if (state.status === 'awaitingShieldReview' && doc?.map.shieldLevel === 'basic') {
      const visible = namesLeftVisible(doc.originalText, doc.map);
      if (visible.length > 0) {
        setGate(visible);
        return;
      }
    }
    go();
  };
  const go = () => {
    setGate([]);
    if (pipeline.getState().status === 'awaitingShieldReview') {
      pipeline.confirmShield().catch(() => undefined);
    }
    void navigate(`/review/${session.id}`);
  };

  const maskGate = () => {
    if (doc) update(maskAsNames(doc.map, gate));
    go();
  };
  const sendAnyway = () => {
    // The choice goes in the ledger (a count, never the names), so the receipt shows it.
    if (doc)
      session.services.gateway.recordEvent({
        docId: doc.docId,
        step: 'mask',
        promptVersion: 'basic-shield-check',
        note: `Basic shield: the person chose "Send anyway" for ${gate.length} name-like ${gate.length === 1 ? 'value' : 'values'} left visible.`,
        // Values already unmasked in the map are counted by the receipt itself.
        unmaskedByChoice: notUnmaskedEntities(gate, doc.map).length,
      });
    go();
  };

  const retry = () => {
    const next = startSession(session.services, {
      text: session.text,
      title: session.title,
      source: session.source,
      sample: session.sample,
    });
    void navigate(`/shield/${next}`, { replace: true });
  };

  const quick = state.status === 'awaitingShieldReview' ? state.quick : null;

  return (
    <AppShell>
      <div className="mx-auto max-w-[1200px] px-4 pt-8 pb-36 sm:px-6">
        <BackLink to="/start">Start again</BackLink>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-heading font-semibold text-fg">
              {locked ? 'Masking confirmed' : 'Check the masking'}
            </h1>
            <p className="mt-2 text-body text-fg-2">{session.title}</p>
          </div>
          <ShortcutsHelp />
        </div>

        {state.status === 'error' && !doc ? (
          <ErrorPanel
            className="mt-8 max-w-[46rem]"
            error={state.error}
            activity={cloudActivity(session.services.ledger.entriesFor(session.id), [
              'mask',
              'quickRead',
            ])}
            onRetry={retry}
            retryLabel="Mask it again"
            extra={
              <Button asChild size="sm" variant="ghost">
                <Link to="/start">Choose another document</Link>
              </Button>
            }
          />
        ) : (
          <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-10">
            <div className="min-w-0">
              {state.status === 'ingesting' || state.status === 'masking' ? (
                <MaskingRail state={state} />
              ) : locked ? (
                <div
                  role="status"
                  className="surface mb-4 flex flex-col gap-4 rounded-card p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <p className="flex items-start gap-2.5 text-body text-fg">
                    <Lock className="mt-1 size-4 shrink-0 text-fg-2" aria-hidden="true" />
                    <span>
                      Masking is locked because the review has started. Start over to change it.
                      <span className="mt-0.5 block text-caption text-fg-2">
                        Starting over masks this document again on this device. This review stays
                        open until you leave.
                      </span>
                    </span>
                  </p>
                  <Button variant="secondary" className="shrink-0" onClick={retry}>
                    <RotateCcw className="size-4" aria-hidden="true" />
                    Start over
                  </Button>
                </div>
              ) : (
                <p className="mb-4 flex items-start gap-2 text-body text-fg-2">
                  <ScanText className="mt-1 size-4 shrink-0 text-accent-ink" aria-hidden="true" />
                  Check the names. If one was missed, select it and choose Mask this.
                </p>
              )}
              <ScriptedNote text={session.services.scripted} />
              <DocumentSheet label={`${session.title}, masked`} className="mt-4">
                <div className="px-6 py-8 sm:px-12 sm:py-12">
                  {state.status === 'ingesting' ? (
                    <SkeletonBlocks count={3} />
                  ) : state.status === 'masking' ? (
                    <MaskingDocument text={session.text} docId={session.id} state={state} />
                  ) : doc && handlers ? (
                    <ShieldDocument
                      doc={doc}
                      possible={possible}
                      editable={editable}
                      onToggle={handlers.onToggle}
                      onRetype={(entityId, type) =>
                        update(changeEntityType(doc.map, entityId, type))
                      }
                      onMaskSelection={(text, type) => update(addUserEntity(doc.map, text, type))}
                      onMaskPossible={handlers.onMaskPossible}
                      onIgnorePossible={handlers.onIgnorePossible}
                    />
                  ) : (
                    <SkeletonBlocks count={3} />
                  )}
                </div>
              </DocumentSheet>
              {state.status === 'error' && doc && (
                <ErrorPanel
                  className="mt-6"
                  error={state.error}
                  activity={cloudActivity(session.services.ledger.entriesFor(session.id), [
                    'mask',
                    'quickRead',
                  ])}
                />
              )}
            </div>

            <aside aria-label="Masking details" className="hidden lg:block">
              <div className="sticky top-24 max-h-[calc(100dvh-11rem)] overflow-y-auto pr-2 pb-4">
                {doc && handlers ? (
                  <ShieldPanel
                    map={doc.map}
                    possible={possible}
                    editable={editable}
                    {...handlers}
                  />
                ) : (
                  <PanelSkeleton />
                )}
              </div>
            </aside>
          </div>
        )}
      </div>

      {doc && handlers && (
        <Drawer
          open={panelOpen}
          onOpenChange={setPanelOpen}
          title="Masking details"
          description="Switch any detail on or off before you continue."
        >
          <ShieldPanel map={doc.map} possible={possible} editable={editable} {...handlers} />
        </Drawer>
      )}

      {state.status !== 'error' && (
        <ActionBar>
          <div className="flex min-w-0 items-center gap-3">
            {doc && (
              <Button
                variant="secondary"
                size="sm"
                className="lg:hidden"
                onClick={() => setPanelOpen(true)}
              >
                <ListChecks className="size-4" aria-hidden="true" />
                Details · {detailsKeptOnDevice(doc.map)}
              </Button>
            )}
            <p className="hidden min-w-0 truncate text-caption text-fg-2 sm:block">
              {quick
                ? quick.result
                  ? 'Quick read ready, written on this device.'
                  : `Quick read: ${quick.done} of ${quick.total} sections, on this device.`
                : state.status === 'masking' || state.status === 'ingesting'
                  ? 'Masking on this device. Nothing has been sent.'
                  : ''}
            </p>
          </div>
          <Button variant="primary" disabled={!doc} onClick={proceed}>
            {locked ? 'Go to the review' : 'Looks right, continue'}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Button>
        </ActionBar>
      )}
      <NamesGate
        names={gate}
        onMask={maskGate}
        onSendAnyway={sendAnyway}
        onCancel={() => setGate([])}
      />
    </AppShell>
  );
}

function ActionBar({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-base">
      <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-4 px-4 py-3 sm:px-6">
        {children}
      </div>
    </div>
  );
}

function SkeletonBlocks({ count }: { count: number }) {
  return (
    <div className="flex flex-col gap-8" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <SkeletonLines key={i} lines={4} paper />
      ))}
    </div>
  );
}

function PanelSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-hidden="true">
      <SkeletonLines lines={2} />
      <SkeletonLines lines={4} />
      <SkeletonLines lines={3} />
    </div>
  );
}

/** "Section 2 of 3, on this device", with a moving segment so it never looks frozen. */
function MaskingRail({
  state,
}: {
  state: Extract<PipelineState, { status: 'ingesting' | 'masking' }>;
}) {
  const seconds = useElapsed(true);
  const masking = state.status === 'masking' ? state : null;
  const total = masking?.total ?? 0;
  const done = masking?.done ?? 0;
  const names = masking?.names;
  const label = !masking
    ? 'Preparing the document, on this device'
    : names
      ? `Checking possible names, ${names.done} of ${names.total}, on this device`
      : `Section ${Math.min(done + 1, total)} of ${total}, on this device`;
  const fraction = !masking
    ? 0.02
    : names
      ? 0.9 + 0.1 * (names.done / Math.max(1, names.total))
      : done / Math.max(1, total);
  const announce = masking
    ? names
      ? `All ${total} sections masked. Checking possible names.`
      : `${done} of ${total} sections masked.`
    : 'Masking started.';
  return (
    <div className="mb-2">
      <div className="flex items-baseline justify-between gap-3">
        <p className="flex items-center gap-2 text-body font-medium text-fg">
          <Laptop className="size-4 text-accent-ink" aria-hidden="true" />
          {label}
        </p>
        <span className="font-mono text-caption text-fg-3 tabular-nums">
          {formatSeconds(seconds)}
        </span>
      </div>
      <div
        className="relative mt-3 h-1.5 overflow-hidden rounded-full bg-overlay"
        role="progressbar"
        aria-label="Masking progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(fraction * 100)}
      >
        <div
          className="h-full origin-left rounded-full bg-accent transition-transform duration-500 ease-out-soft"
          style={{ transform: `scaleX(${Math.max(0.03, fraction)})` }}
        />
        <div className="absolute inset-y-0 left-0 w-1/3 animate-[rail-sweep_1.8s_ease-in-out_infinite] bg-[linear-gradient(90deg,transparent,color-mix(in_srgb,var(--accent)_55%,transparent),transparent)]" />
      </div>
      <p className="mt-2 text-caption text-fg-3">
        Masking can take a minute on longer contracts. Each section appears as soon as it is done.
      </p>
      <LiveAnnouncer message={announce} />
    </div>
  );
}

/** While masking: finished sections decrypt into chips in reading order; the rest shimmer. */
function MaskingDocument({ text, docId, state }: { text: string; docId: string; state: Masking }) {
  const chunks = useMemo(() => state.chunks ?? [], [state.chunks]);
  const map = useMemo(() => previewMap(text, docId, chunks), [text, docId, chunks]);
  const remaining = Math.max(0, state.total - chunks.length);
  return (
    <div className="whitespace-pre-wrap">
      {chunks.map((c) => (
        <Section key={`${c.start}-${c.end}`} text={text.slice(c.start, c.end)} map={map} />
      ))}
      {remaining > 0 && <SkeletonBlocks count={Math.min(remaining, 3)} />}
    </div>
  );
}

function Section({ text, map }: { text: string; map: EntityMap }) {
  // Placeholders are fixed when the section first appears, so its chips decrypt only once.
  const [segments] = useState(() => segmentText(text, map));
  let n = 0;
  return (
    <div className="mb-6 animate-[fade-in_300ms_ease-out]">
      {segments.map((s) => {
        if (s.kind !== 'entity' || !s.entity.enabled) return <span key={s.start}>{s.text}</span>;
        const delay = Math.min(n++ * 70, 1400);
        return (
          <DecryptValue
            key={s.start}
            value={s.text}
            type={s.entity.type}
            placeholder={s.entity.placeholder}
            delay={delay}
          />
        );
      })}
    </div>
  );
}

/** After masking: the whole document with interactive chips, possible names and "Mask this". */
function ShieldDocument({
  doc,
  possible,
  editable,
  onToggle,
  onRetype,
  onMaskSelection,
  onMaskPossible,
  onIgnorePossible,
}: {
  doc: DocState;
  possible: readonly NameCandidate[];
  editable: boolean;
  onToggle: (id: string) => void;
  onRetype: (id: string, type: Parameters<typeof changeEntityType>[2]) => void;
  onMaskSelection: (text: string, type: EntityType) => void;
  onMaskPossible: (c: NameCandidate) => void;
  onIgnorePossible: (c: NameCandidate) => void;
}) {
  const segments = useMemo(
    () => segmentText(doc.originalText, doc.map, possible),
    [doc.originalText, doc.map, possible],
  );
  const ref = useRef<HTMLDivElement>(null);
  const selection = useSelection(ref, doc.originalText, editable);
  const [picking, setPicking] = useState(false);
  const guessed = selection ? guessType(selection.text) : 'PERSON';
  const maskAs = useCallback(
    (type: EntityType) => {
      if (!selection) return;
      onMaskSelection(selection.text, type);
      setPicking(false);
      window.getSelection()?.removeAllRanges();
    },
    [selection, onMaskSelection],
  );
  const maskSelection = useCallback(() => maskAs(guessed), [maskAs, guessed]);
  useShortcut('m', maskSelection, editable && selection !== null);

  return (
    <div ref={ref} className="whitespace-pre-wrap">
      {segments.map((s) =>
        s.kind === 'text' ? (
          <span key={s.start}>{s.text}</span>
        ) : s.kind === 'entity' ? (
          <EntityToken
            key={s.start}
            entity={s.entity}
            text={s.text}
            readOnly={!editable}
            onToggle={() => onToggle(s.entity.id)}
            onRetype={(t) => onRetype(s.entity.id, t)}
          />
        ) : editable ? (
          <PossibleToken
            key={s.start}
            candidate={s.candidate}
            text={s.text}
            onMask={() => onMaskPossible(s.candidate)}
            onIgnore={() => onIgnorePossible(s.candidate)}
          />
        ) : (
          <span key={s.start}>{s.text}</span>
        ),
      )}
      {selection && (
        <div
          role="toolbar"
          aria-label="Mask the selected text"
          onMouseDown={(e) => e.preventDefault()}
          style={{ top: selection.top, left: selection.left }}
          className="fixed z-40 flex max-w-[calc(100vw-24px)] -translate-x-1/2 -translate-y-full animate-[pop-in_160ms_var(--ease-out-soft)] flex-col gap-1.5 rounded-control bg-fg p-1 font-sans text-caption text-[var(--bg-base)] shadow-lg"
        >
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={maskSelection}
              className="rounded-[7px] px-2.5 py-1 font-semibold hover:bg-[color-mix(in_srgb,var(--bg-base)_12%,transparent)]"
            >
              Mask as {TYPE_NAMES[guessed]} <kbd className="ml-1 font-mono opacity-70">m</kbd>
            </button>
            <button
              type="button"
              aria-expanded={picking}
              aria-label="Choose another type"
              onClick={() => setPicking((p) => !p)}
              className="grid size-7 place-items-center rounded-[7px] hover:bg-[color-mix(in_srgb,var(--bg-base)_12%,transparent)]"
            >
              <ChevronDown
                className={cn('size-4 transition-transform', picking && 'rotate-180')}
                aria-hidden="true"
              />
            </button>
          </div>
          {picking && (
            <div
              className="flex max-w-[20rem] flex-wrap gap-1 px-1 pb-1"
              role="group"
              aria-label="Type"
            >
              {PICKABLE.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => maskAs(t)}
                  aria-pressed={t === guessed}
                  className={cn(
                    'rounded-full px-2.5 py-1 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--bg-base)_30%,transparent)] hover:bg-[color-mix(in_srgb,var(--bg-base)_12%,transparent)]',
                    t === guessed && 'font-semibold',
                  )}
                >
                  {TYPE_NAMES[t]}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const PICKABLE: EntityType[] = [
  'PERSON',
  'ORG',
  'ADDRESS',
  'ID',
  'EMAIL',
  'PHONE',
  'ACCOUNT',
  'URL',
];

/** The current text selection inside `root`, if it is a plausible value from the document. */
function useSelection(
  root: React.RefObject<HTMLElement | null>,
  original: string,
  enabled: boolean,
): { text: string; top: number; left: number } | null {
  const [sel, setSel] = useState<{ text: string; top: number; left: number } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const read = () => {
      const s = window.getSelection();
      const node = root.current;
      if (!s || s.isCollapsed || !node || s.rangeCount === 0) return setSel(null);
      const range = s.getRangeAt(0);
      if (!node.contains(range.commonAncestorContainer)) return setSel(null);
      const text = s.toString().replace(/\s+/g, ' ').trim();
      if (text.length < 2 || text.length > 120 || findOccurrences(original, text).length === 0)
        return setSel(null);
      const rect = range.getBoundingClientRect();
      setSel({ text, top: rect.top - 8, left: rect.left + rect.width / 2 });
    };
    document.addEventListener('selectionchange', read);
    window.addEventListener('scroll', read, { passive: true });
    return () => {
      document.removeEventListener('selectionchange', read);
      window.removeEventListener('scroll', read);
    };
  }, [root, original, enabled]);
  return enabled ? sel : null;
}
