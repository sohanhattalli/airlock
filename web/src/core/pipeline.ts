// The review pipeline (docs/SPEC.md section 2) as explicit states. Transitions are pure functions;
// createPipeline runs the async work and applies them. Nothing here touches the UI.
//
// Overlap (the default): the quick read starts on each masked section as soon as masking finishes,
// on-device only, while the person reviews the masking. Editing the masking reruns only the
// sections whose masked text changed. After confirmation, missing sections run normally, and the
// deep review may run in the cloud while the quick read finishes on-device ("reviewing").
import { chunk } from './chunker';
import { findInjections } from './injection';
import { buildDeepReviewPrompt, deepReview } from './deepReview';
import { DEFAULT_MASK_PROMPT_VERSION, type ChunkReport, type MaskPromptVersion } from './entities';
import { CloudBusyError, CloudSlowError, DailyLimitError, type Gateway } from './gateway';
import type { LiteCause } from './liteReview';
import { mask } from './mask';
import {
  DEFAULT_QUICK_READ_VERSION,
  mergeQuickReads,
  quickReadSection,
  type SectionResult,
} from './quickRead';
import type { NameCandidate } from './nameCandidates';
import { runShield } from './shield';
import type { DeepReviewRaw } from '@shared/schemas/review';
import type { DeepReview, EntityMap, QuickRead } from './types';

export interface DocState {
  docId: string;
  /** The document as given, NFC-normalised. Never leaves the device. */
  originalText: string;
  map: EntityMap;
  /** The original text masked with the current map. */
  maskedText: string;
  /** Quick read sections as [start, end) offsets in the original text. */
  sections: { start: number; end: number }[];
  /**
   * Capitalised sequences no model confirmed as names. Basic shield: masked by default and kept
   * listed. Full shield: shown, not masked, and dropped from the list once the person masks one.
   */
  possibleNames: NameCandidate[];
  /** Milliseconds. wait runs from confirming the masking to the full review appearing. */
  timings: Partial<Record<'mask' | 'quickRead' | 'deepReview' | 'wait', number>>;
}

export interface QuickState {
  done: number;
  total: number;
  /** Merge of the sections finished so far, in document order. */
  partial: QuickRead | null;
  /** Set once every section of the current masking has a result. */
  result: QuickRead | null;
  /** Why the early (before confirmation, on-device only) run stopped. It resumes after confirmation. */
  earlyError?: unknown;
}

export type PipelineState =
  | { status: 'idle' }
  | { status: 'ingesting'; docId: string }
  | {
      status: 'masking';
      docId: string;
      done: number;
      total: number;
      /** Name-check progress, after the sections are done. */
      names?: { done: number; total: number };
      /** Sections finished so far, in document order, so the Shield screen can show them. */
      chunks?: readonly ChunkReport[];
    }
  | { status: 'awaitingShieldReview'; doc: DocState; quick: QuickState }
  | { status: 'quickReading'; doc: DocState; quick: QuickState }
  | { status: 'quickReadDone'; doc: DocState; quickRead: QuickRead }
  | {
      status: 'awaitingDeepConfirm';
      doc: DocState;
      quick: QuickState;
      toSend: { prompt: string; chars: number };
    }
  /** Deep review and quick read both in progress; review is set if the deep review finished first. */
  | { status: 'reviewing'; doc: DocState; quick: QuickState; review: DeepReview | null }
  | { status: 'deepReviewing'; doc: DocState; quickRead: QuickRead }
  /** The cloud review is not available today (DailyLimitError); the person may run the lite review. */
  | { status: 'deepBlocked'; doc: DocState; quick: QuickState; error: unknown }
  | { status: 'done'; doc: DocState; quickRead: QuickRead; review: DeepReview }
  | {
      status: 'error';
      error: unknown;
      during: PipelineState['status'];
      /** The document, when the failure came after masking, so the screens can still show it. */
      doc?: DocState;
    };

export type Status = PipelineState['status'];

/** A transition was attempted from a state that does not allow it (a bug in the caller). */
export class PipelineStateError extends Error {
  constructor(action: string, status: Status) {
    super(`Cannot ${action} while the pipeline is "${status}".`);
    this.name = 'PipelineStateError';
  }
}

/** The document was empty or too long; the message is meant for the person. */
export class IngestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IngestError';
  }
}

function expect<S extends Status>(
  state: PipelineState,
  status: S,
  action: string,
): Extract<PipelineState, { status: S }> {
  if (state.status !== status) throw new PipelineStateError(action, state.status);
  return state as Extract<PipelineState, { status: S }>;
}

const doneQuick = (qr: QuickRead, n: number): QuickState => ({
  done: n,
  total: n,
  partial: qr,
  result: qr,
});

// ---------- pure transitions ----------

/** idle, done or error → ingesting. */
export function startIngest(state: PipelineState, docId: string): PipelineState {
  if (!['idle', 'done', 'error'].includes(state.status))
    throw new PipelineStateError('start a new document', state.status);
  return { status: 'ingesting', docId };
}

/** ingesting or masking → masking with progress. */
export function maskingProgress(
  state: PipelineState,
  done: number,
  total: number,
  names?: { done: number; total: number },
  chunks?: readonly ChunkReport[],
): PipelineState {
  if (state.status !== 'ingesting' && state.status !== 'masking')
    throw new PipelineStateError('report masking progress', state.status);
  return {
    status: 'masking',
    docId: state.docId,
    done,
    total,
    ...(names ? { names } : {}),
    ...(chunks ? { chunks } : {}),
  };
}

/** masking or ingesting → awaitingShieldReview. */
export function shieldReady(state: PipelineState, doc: DocState, quick: QuickState): PipelineState {
  if (state.status !== 'ingesting' && state.status !== 'masking')
    throw new PipelineStateError('finish masking', state.status);
  return { status: 'awaitingShieldReview', doc, quick };
}

/** awaitingShieldReview → awaitingShieldReview with a new map; the masked text is recomputed. */
export function editMap(state: PipelineState, map: EntityMap): PipelineState {
  const s = expect(state, 'awaitingShieldReview', 'edit the entity map');
  // Full shield: a possible name the person has now masked is no longer "possible". Basic shield:
  // they stay listed, so a default-masked name can be unmasked and masked again.
  const possibleNames =
    map.shieldLevel === 'basic'
      ? s.doc.possibleNames
      : s.doc.possibleNames.filter((c) => mask(c.text, map) === c.text);
  return { ...s, doc: { ...s.doc, map, maskedText: mask(s.doc.originalText, map), possibleNames } };
}

/** awaitingShieldReview → quickReading, or quickReadDone when every section is already read. */
export function confirmMasking(state: PipelineState, quick: QuickState): PipelineState {
  const s = expect(state, 'awaitingShieldReview', 'confirm the masking');
  return quick.result
    ? { status: 'quickReadDone', doc: s.doc, quickRead: quick.result }
    : { status: 'quickReading', doc: s.doc, quick };
}

/**
 * Applies new quick read progress to any state that carries it. When the quick read completes:
 * quickReading → quickReadDone; reviewing → deepReviewing, or done if the review is already back.
 */
export function quickUpdate(state: PipelineState, quick: QuickState): PipelineState {
  switch (state.status) {
    case 'awaitingShieldReview':
    case 'awaitingDeepConfirm':
    case 'deepBlocked':
      return { ...state, quick };
    case 'quickReading':
      return quick.result
        ? { status: 'quickReadDone', doc: state.doc, quickRead: quick.result }
        : { ...state, quick };
    case 'reviewing':
      if (!quick.result) return { ...state, quick };
      return state.review
        ? { status: 'done', doc: state.doc, quickRead: quick.result, review: state.review }
        : { status: 'deepReviewing', doc: state.doc, quickRead: quick.result };
    default:
      return state;
  }
}

/** quickReadDone (or quickReading when overlap is allowed) → awaitingDeepConfirm, showing exactly what will be sent. */
export function requestDeepConfirm(
  state: PipelineState,
  prompt: string,
  allowWhileQuickReading: boolean,
): PipelineState {
  const toSend = { prompt, chars: prompt.length };
  if (state.status === 'quickReadDone') {
    return {
      status: 'awaitingDeepConfirm',
      doc: state.doc,
      quick: doneQuick(state.quickRead, state.doc.sections.length),
      toSend,
    };
  }
  if (state.status === 'quickReading' && allowWhileQuickReading) {
    return { status: 'awaitingDeepConfirm', doc: state.doc, quick: state.quick, toSend };
  }
  throw new PipelineStateError('ask to confirm the deep review', state.status);
}

/** awaitingDeepConfirm → deepReviewing if the quick read is done, otherwise reviewing (both run). */
export function startReview(state: PipelineState): PipelineState {
  const s = expect(state, 'awaitingDeepConfirm', 'start the deep review');
  return s.quick.result
    ? { status: 'deepReviewing', doc: s.doc, quickRead: s.quick.result }
    : { status: 'reviewing', doc: s.doc, quick: s.quick, review: null };
}

/** deepReviewing → done; reviewing → reviewing with the review kept until the quick read finishes. */
export function deepFinished(state: PipelineState, review: DeepReview, ms: number): PipelineState {
  if (state.status === 'deepReviewing') {
    return {
      status: 'done',
      doc: { ...state.doc, timings: { ...state.doc.timings, deepReview: ms } },
      quickRead: state.quickRead,
      review,
    };
  }
  if (state.status === 'reviewing') {
    const doc = { ...state.doc, timings: { ...state.doc.timings, deepReview: ms } };
    return state.quick.result
      ? { status: 'done', doc, quickRead: state.quick.result, review }
      : { ...state, doc, review };
  }
  throw new PipelineStateError('finish the deep review', state.status);
}

/** deepReviewing or reviewing → deepBlocked: no cloud review today; the quick read keeps going. */
export function deepBlocked(state: PipelineState, error: unknown): PipelineState {
  if (state.status === 'deepReviewing') {
    return {
      status: 'deepBlocked',
      doc: state.doc,
      quick: doneQuick(state.quickRead, state.doc.sections.length),
      error,
    };
  }
  if (state.status === 'reviewing')
    return { status: 'deepBlocked', doc: state.doc, quick: state.quick, error };
  throw new PipelineStateError('pause the deep review', state.status);
}

/** deepBlocked → deepReviewing or reviewing, for the lite review the person asked for. */
export function resumeWithLite(state: PipelineState): PipelineState {
  const s = expect(state, 'deepBlocked', 'run the lite review');
  return s.quick.result
    ? { status: 'deepReviewing', doc: s.doc, quickRead: s.quick.result }
    : { status: 'reviewing', doc: s.doc, quick: s.quick, review: null };
}

/** done → done with the given timings merged in. */
export function withTimings(state: PipelineState, timings: DocState['timings']): PipelineState {
  const s = expect(state, 'done', 'record timings');
  return { ...s, doc: { ...s.doc, timings: { ...s.doc.timings, ...timings } } };
}

/** Any state → error, remembering which step failed and keeping the document if there is one. */
export function fail(state: PipelineState, error: unknown): PipelineState {
  const doc = 'doc' in state ? state.doc : undefined;
  return {
    status: 'error',
    error,
    during: state.status === 'error' ? state.during : state.status,
    ...(doc ? { doc } : {}),
  };
}

/** awaitingDeepConfirm → quickReadDone or quickReading: the person cancelled; nothing was sent. */
export function cancelDeepConfirm(state: PipelineState): PipelineState {
  const s = expect(state, 'awaitingDeepConfirm', 'cancel the deep review');
  return s.quick.result
    ? { status: 'quickReadDone', doc: s.doc, quickRead: s.quick.result }
    : { status: 'quickReading', doc: s.doc, quick: s.quick };
}

/** done with a lite review → quickReadDone, so the full cloud review can be asked for. */
export function reopenForFullReview(state: PipelineState): PipelineState {
  const s = expect(state, 'done', 'run the full review');
  if (!s.review.lite) throw new PipelineStateError('run the full review again', s.status);
  return { status: 'quickReadDone', doc: s.doc, quickRead: s.quickRead };
}

/** Statuses a failed deep review can be retried from. */
const DEEP_STEPS: readonly Status[] = ['reviewing', 'deepReviewing', 'awaitingDeepConfirm'];

/**
 * error after a deep review step → quickReadDone (or quickReading while the quick read is still
 * missing sections), so the person can try the review again. Any other state is refused.
 */
export function recoverFromDeepError(state: PipelineState, quick: QuickState): PipelineState {
  if (state.status !== 'error' || !state.doc || !DEEP_STEPS.includes(state.during))
    throw new PipelineStateError('retry the deep review', state.status);
  return quick.result
    ? { status: 'quickReadDone', doc: state.doc, quickRead: quick.result }
    : { status: 'quickReading', doc: state.doc, quick };
}

/** Why a lite review the person asked for ran instead of the cloud review: banner text and cause. */
export interface LiteChoice {
  reason: string;
  cause: Extract<LiteCause, 'choice' | 'busy' | 'slow'>;
}

/** The lite review banner reason when the person chose it after every deep model timed out. */
export const LITE_AFTER_SLOW =
  'The cloud review did not answer in time, so this review ran on this device at your request.';
/** The lite review banner reason when the person chose it after a per-minute limit on every deep model. */
export const LITE_AFTER_BUSY =
  'The cloud review was busy, so this review ran on this device at your request.';

/**
 * The lite review that may be offered after a deep review error: after every deep model timed
 * out (CloudSlowError) or answered 429 per-minute (CloudBusyError). Null for any other error.
 */
export function liteChoiceAfter(error: unknown): LiteChoice | null {
  if (error instanceof CloudSlowError) return { reason: LITE_AFTER_SLOW, cause: 'slow' };
  if (error instanceof CloudBusyError) return { reason: LITE_AFTER_BUSY, cause: 'busy' };
  return null;
}

/**
 * error after a deep review step that timed out or was busy → deepReviewing (quick read done) or
 * reviewing, for the lite review the person asked for. Any other state or error is refused.
 */
export function liteAfterDeepError(state: PipelineState, quick: QuickState): PipelineState {
  if (
    state.status !== 'error' ||
    !state.doc ||
    !DEEP_STEPS.includes(state.during) ||
    liteChoiceAfter(state.error) === null
  )
    throw new PipelineStateError('run the lite review after this error', state.status);
  return quick.result
    ? { status: 'deepReviewing', doc: state.doc, quickRead: quick.result }
    : { status: 'reviewing', doc: state.doc, quick, review: null };
}

// ---------- controller ----------

/** The lite review banner reason when the person chose it after the daily limit. */
export const LITE_BY_CHOICE =
  "Today's free cloud review limit has been reached, so this review ran on this device at your request.";

export interface PipelineDeps {
  gateway: Gateway;
  config: {
    chunkChars(): number;
    maxDocChars(): number;
    promptVersion(): string;
    quickReadVersion?(): string;
  };
  online(): boolean;
  maskPromptVersion?: MaskPromptVersion;
  /** Development only: a recorded deep review to replay instead of calling the cloud. */
  replay?: () => Promise<{ raw: DeepReviewRaw; label: string } | null>;
  /** Default true. False runs every step one after another, as before (for comparison). */
  overlap?: boolean;
  now?: () => number;
  newDocId?: () => string;
}

export interface Pipeline {
  getState(): PipelineState;
  /** Calls the listener on every change; returns an unsubscribe function. */
  subscribe(listener: (s: PipelineState) => void): () => void;
  /** Checks the text, masks it on-device and stops at awaitingShieldReview (the early quick read starts). */
  ingest(text: string): Promise<void>;
  /** Replaces the entity map while the person reviews the masking; changed sections are read again. */
  updateMap(map: EntityMap): void;
  /** Accepts the masking. Resolves when the quick read is complete (or has failed). */
  confirmShield(): Promise<void>;
  /** Moves to awaitingDeepConfirm with the exact prompt that would be sent. */
  requestDeepReview(): void;
  /** Sends the deep review after the person confirmed. Resolves when the deep review is back. */
  confirmDeepReview(): Promise<void>;
  /** After deepBlocked: runs the on-device lite review instead, with the daily-limit reason. */
  runLiteInstead(): Promise<void>;
  /** After a slow or busy deep review error: runs the on-device lite review instead, with that reason. */
  runLiteAfterDeepError(): Promise<void>;
  /** After a deep review error (busy, slow, refused): back to before the review, to try again. */
  retryAfterDeepError(): void;
  /** Closes the confirm step without sending anything. */
  cancelDeepReview(): void;
  /** After a lite review: back to before the review, so the full cloud review can run. */
  reopenForFullReview(): void;
  /** Resolves when the pipeline reaches done or error. */
  settled(): Promise<PipelineState>;
  /** Back to idle. */
  reset(): void;
}

/** Creates a pipeline. Each action applies pure transitions; failures become the error state. */
export function createPipeline(deps: PipelineDeps): Pipeline {
  const overlap = deps.overlap ?? true;
  const now = deps.now ?? (() => performance.now());
  const qrVersion = () => deps.config.quickReadVersion?.() ?? DEFAULT_QUICK_READ_VERSION;
  const listeners = new Set<(s: PipelineState) => void>();
  let state: PipelineState = { status: 'idle' };

  // Quick read bookkeeping for the current document.
  let cache = new Map<string, SectionResult>();
  let early = true;
  let earlyError: unknown;
  let worker: Promise<void> | null = null;
  let quickMs = 0;
  let confirmedAt: number | null = null;

  const set = (next: PipelineState) => {
    if (next.status === 'done' && next.doc.timings.wait === undefined && confirmedAt !== null) {
      next = withTimings(next, { wait: Math.round(now() - confirmedAt), quickRead: quickMs });
    }
    state = next;
    for (const l of listeners) l(state);
  };
  const fromStatus = () => state.status;

  const currentDoc = (): DocState | null => ('doc' in state ? state.doc : null);
  const maskedSections = (doc: DocState) =>
    doc.sections.map((s) => mask(doc.originalText.slice(s.start, s.end), doc.map));
  const key = (masked: string) => `${qrVersion()}\u0000${masked}`;

  const quickState = (doc: DocState): QuickState => {
    const done = maskedSections(doc)
      .map((m) => cache.get(key(m)))
      .filter((r): r is SectionResult => r !== undefined);
    const complete = done.length === doc.sections.length;
    const known = new Set(doc.map.entities.map((e) => e.placeholder));
    // An "instructions aimed at AI" watch-out needs the deterministic detector, not a model alone.
    const injected = findInjections(doc.maskedText).length > 0;
    const partial = done.length > 0 ? mergeQuickReads(done, known, injected) : null;
    return {
      done: done.length,
      total: doc.sections.length,
      partial,
      result: complete ? (partial ?? mergeQuickReads([], known, injected)) : null,
      ...(earlyError !== undefined && early ? { earlyError } : {}),
    };
  };

  /** Reads missing sections one at a time (the on-device model takes one request at a time). */
  const runQuick = (): Promise<void> => {
    worker ??= (async () => {
      try {
        for (;;) {
          const doc = currentDoc();
          if (!doc) return;
          const masked = maskedSections(doc);
          const next = masked.findIndex((m) => !cache.has(key(m)));
          if (next < 0) return;
          if (early && earlyError !== undefined) return;
          const section = masked[next] ?? '';
          const runEarly = early;
          const t0 = now();
          try {
            const r = await quickReadSection(doc.docId, section, doc.map, deps.gateway, {
              promptVersion: qrVersion(),
              onDeviceOnly: runEarly,
            });
            cache.set(key(section), r);
            quickMs += now() - t0;
          } catch (error) {
            if (!runEarly) throw error;
            earlyError = error; // On-device unavailable or failed: wait for confirmation, then retry normally.
          }
          const d = currentDoc();
          if (d) set(quickUpdate(state, quickState(d)));
        }
      } catch (error) {
        set(fail(state, error));
      } finally {
        worker = null;
      }
    })();
    return worker;
  };

  const settledWaiters: ((s: PipelineState) => void)[] = [];
  listeners.add((s) => {
    if (s.status === 'done' || s.status === 'error') settledWaiters.splice(0).forEach((w) => w(s));
  });

  /** Resolves with the quick read once complete; rejects if the pipeline fails first. */
  const quickResult = (): Promise<QuickRead> => {
    const p = new Promise<QuickRead>((resolve, reject) => {
      const check = (s: PipelineState): boolean => {
        if ('quickRead' in s) resolve(s.quickRead);
        else if ('quick' in s && s.quick.result) resolve(s.quick.result);
        else if (s.status === 'error') reject(s.error);
        else return false;
        return true;
      };
      if (check(state)) return;
      const l = (s: PipelineState) => {
        if (check(s)) listeners.delete(l);
      };
      listeners.add(l);
    });
    // The error state already reports a failure; this only stops an unawaited copy being "unhandled".
    p.catch(() => undefined);
    return p;
  };

  const quickComplete = () =>
    'quickRead' in state || ('quick' in state && state.quick.result !== null);

  /** Runs the deep review (or, with liteOnly, the lite review) and applies the result. */
  const runReview = async (doc: DocState, quickDone: QuickRead | null, liteOnly?: LiteChoice) => {
    const t0 = now();
    try {
      const review = await deepReview(doc.docId, doc.maskedText, doc.map, deps.gateway, {
        promptVersion: deps.config.promptVersion(),
        chunkChars: deps.config.chunkChars(),
        quickRead: quickDone ?? quickResult(),
        online: deps.online(),
        ...(liteOnly ? { liteOnly: liteOnly.reason, liteCause: liteOnly.cause } : {}),
        ...(deps.replay ? { replay: deps.replay } : {}),
      });
      if (state.status === 'error') return;
      set(deepFinished(state, review, Math.round(now() - t0)));
    } catch (error) {
      if (state.status === 'error') return;
      // No cloud review today: pause, so the person can choose the on-device lite review.
      if (error instanceof DailyLimitError) set(deepBlocked(state, error));
      else set(fail(state, error));
    }
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    async ingest(text) {
      const docId = (deps.newDocId ?? (() => crypto.randomUUID()))();
      set(startIngest(state, docId));
      cache = new Map();
      early = overlap;
      earlyError = undefined;
      quickMs = 0;
      confirmedAt = null;
      try {
        const source = text.normalize('NFC');
        if (source.trim() === '')
          throw new IngestError('The document is empty. Paste the contract text or choose a file.');
        const max = deps.config.maxDocChars();
        if (source.length > max) {
          throw new IngestError(
            `This document is ${source.length.toLocaleString('en')} characters long. Airlock can read up to ${max.toLocaleString('en')} characters. Try the main contract without its appendices.`,
          );
        }
        const t0 = now();
        let sectionsDone = { done: 0, total: 0 };
        const chunks: ChunkReport[] = [];
        const { map, nameNet } = await runShield(
          source,
          docId,
          deps.gateway,
          deps.config.chunkChars(),
          {
            promptVersion: deps.maskPromptVersion ?? DEFAULT_MASK_PROMPT_VERSION,
            onProgress: (p) => {
              sectionsDone = { done: p.done, total: p.total };
              chunks.push(p.chunk);
              set(maskingProgress(state, p.done, p.total, undefined, [...chunks]));
            },
            onNameCheck: (done, total) =>
              set(
                maskingProgress(state, sectionsDone.done, sectionsDone.total, { done, total }, [
                  ...chunks,
                ]),
              ),
          },
        );
        const sections = chunk(source, deps.config.chunkChars()).map((c) => ({
          start: c.start,
          end: c.end,
        }));
        const doc: DocState = {
          docId,
          originalText: source,
          map,
          maskedText: mask(source, map),
          sections,
          possibleNames: nameNet.possible,
          timings: { mask: Math.round(now() - t0) },
        };
        set(shieldReady(state, doc, quickState(doc)));
      } catch (error) {
        set(fail(state, error));
        return;
      }
      if (overlap) void runQuick();
    },

    updateMap(map) {
      set(editMap(state, map));
      const doc = currentDoc();
      if (doc) set(quickUpdate(state, quickState(doc)));
      if (overlap) void runQuick();
    },

    confirmShield() {
      // Checked synchronously, so an out-of-order call throws instead of returning a rejection.
      const s = expect(state, 'awaitingShieldReview', 'confirm the masking');
      confirmedAt = now();
      early = false;
      earlyError = undefined;
      set(confirmMasking(state, quickState(s.doc)));
      return (async () => {
        // An early run may still be finishing a section, or may have stopped on an on-device
        // error; a second pass then reads the rest normally.
        for (let pass = 0; pass < 3 && fromStatus() !== 'error' && !quickComplete(); pass++)
          await runQuick();
      })();
    },

    requestDeepReview() {
      const doc = currentDoc();
      if (!doc) throw new PipelineStateError('ask for the deep review', state.status);
      set(
        requestDeepConfirm(
          state,
          buildDeepReviewPrompt(doc.maskedText, deps.config.promptVersion()).prompt,
          overlap,
        ),
      );
    },

    confirmDeepReview() {
      const s = expect(state, 'awaitingDeepConfirm', 'confirm the deep review');
      set(startReview(state));
      return runReview(s.doc, s.quick.result);
    },

    runLiteInstead() {
      const s = expect(state, 'deepBlocked', 'run the lite review');
      set(resumeWithLite(state));
      return runReview(s.doc, s.quick.result, { reason: LITE_BY_CHOICE, cause: 'choice' });
    },

    runLiteAfterDeepError() {
      // Checked synchronously, so an out-of-order call throws instead of returning a rejection.
      const doc = state.status === 'error' ? state.doc : undefined;
      const choice = state.status === 'error' ? liteChoiceAfter(state.error) : null;
      if (!doc || !choice)
        throw new PipelineStateError('run the lite review after this error', state.status);
      set(liteAfterDeepError(state, quickState(doc)));
      // The quick read may still be missing sections; the lite review waits for it.
      if (!quickComplete()) void runQuick();
      return runReview(doc, 'quickRead' in state ? state.quickRead : null, choice);
    },

    cancelDeepReview() {
      set(cancelDeepConfirm(state));
      if (!quickComplete()) void runQuick();
    },

    reopenForFullReview() {
      set(reopenForFullReview(state));
    },

    retryAfterDeepError() {
      const doc = state.status === 'error' ? state.doc : undefined;
      if (!doc) throw new PipelineStateError('retry the deep review', state.status);
      set(recoverFromDeepError(state, quickState(doc)));
      if (!quickComplete()) void runQuick();
    },

    settled() {
      if (state.status === 'done' || state.status === 'error') return Promise.resolve(state);
      return new Promise((resolve) => settledWaiters.push(resolve));
    },

    reset() {
      cache = new Map();
      set({ status: 'idle' });
    },
  };
}

/**
 * A pipeline fixed in one state, for a saved review reopened from History. It never calls a
 * model and never changes: every action throws PipelineStateError.
 */
export function frozenPipeline(state: PipelineState): Pipeline {
  const refuse = (action: string) => (): never => {
    throw new PipelineStateError(`${action} on a saved review`, state.status);
  };
  return {
    getState: () => state,
    subscribe: () => () => undefined,
    ingest: refuse('start a new document'),
    updateMap: refuse('edit the entity map'),
    confirmShield: refuse('confirm the masking'),
    requestDeepReview: refuse('ask for the deep review'),
    confirmDeepReview: refuse('confirm the deep review'),
    runLiteInstead: refuse('run the lite review'),
    runLiteAfterDeepError: refuse('run the lite review'),
    retryAfterDeepError: refuse('retry the deep review'),
    cancelDeepReview: refuse('cancel the deep review'),
    reopenForFullReview: refuse('run the full review'),
    settled: () => Promise.resolve(state),
    reset: refuse('reset'),
  };
}
