// The review pipeline (docs/SPEC.md section 2) as explicit states. Transitions are pure functions;
// createPipeline runs the async steps and applies them. Nothing here touches the UI.
import { chunk } from './chunker';
import { buildDeepReviewPrompt, deepReview } from './deepReview';
import { DEFAULT_MASK_PROMPT_VERSION, type MaskPromptVersion } from './entities';
import type { Gateway } from './gateway';
import { mask } from './mask';
import { quickRead } from './quickRead';
import { runShield } from './shield';
import type { DeepReview, EntityMap, QuickRead } from './types';

export interface DocState {
  docId: string;
  /** The document as given, NFC-normalised. Never leaves the device. */
  originalText: string;
  map: EntityMap;
  /** The original text masked with the current map. */
  maskedText: string;
  /** Milliseconds per step. */
  timings: Partial<Record<'mask' | 'quickRead' | 'deepReview', number>>;
}

export type PipelineState =
  | { status: 'idle' }
  | { status: 'ingesting'; docId: string }
  | { status: 'masking'; docId: string; done: number; total: number }
  | { status: 'awaitingShieldReview'; doc: DocState }
  | {
      status: 'quickReading';
      doc: DocState;
      done: number;
      total: number;
      partial: QuickRead | null;
    }
  | { status: 'quickReadDone'; doc: DocState; quickRead: QuickRead }
  | {
      status: 'awaitingDeepConfirm';
      doc: DocState;
      quickRead: QuickRead;
      toSend: { prompt: string; chars: number };
    }
  | { status: 'deepReviewing'; doc: DocState; quickRead: QuickRead }
  | { status: 'done'; doc: DocState; quickRead: QuickRead; review: DeepReview }
  | { status: 'error'; error: unknown; during: PipelineState['status'] };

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

// ---------- pure transitions ----------

/** idle, done or error → ingesting. */
export function startIngest(state: PipelineState, docId: string): PipelineState {
  if (!['idle', 'done', 'error'].includes(state.status))
    throw new PipelineStateError('start a new document', state.status);
  return { status: 'ingesting', docId };
}

/** ingesting or masking → masking with progress. */
export function maskingProgress(state: PipelineState, done: number, total: number): PipelineState {
  if (state.status !== 'ingesting' && state.status !== 'masking')
    throw new PipelineStateError('report masking progress', state.status);
  return { status: 'masking', docId: state.docId, done, total };
}

/** masking or ingesting → awaitingShieldReview. */
export function shieldReady(state: PipelineState, doc: DocState): PipelineState {
  if (state.status !== 'ingesting' && state.status !== 'masking')
    throw new PipelineStateError('finish masking', state.status);
  return { status: 'awaitingShieldReview', doc };
}

/** awaitingShieldReview → awaitingShieldReview with a new map; the masked text is recomputed. */
export function editMap(state: PipelineState, map: EntityMap): PipelineState {
  const s = expect(state, 'awaitingShieldReview', 'edit the entity map');
  return {
    status: 'awaitingShieldReview',
    doc: { ...s.doc, map, maskedText: mask(s.doc.originalText, map) },
  };
}

/** awaitingShieldReview or quickReading → quickReading with progress. */
export function quickReadProgress(
  state: PipelineState,
  done: number,
  total: number,
  partial: QuickRead | null,
): PipelineState {
  if (state.status !== 'awaitingShieldReview' && state.status !== 'quickReading') {
    throw new PipelineStateError('report quick read progress', state.status);
  }
  return { status: 'quickReading', doc: state.doc, done, total, partial };
}

/** quickReading → quickReadDone. */
export function quickReadFinished(state: PipelineState, qr: QuickRead, ms: number): PipelineState {
  const s = expect(state, 'quickReading', 'finish the quick read');
  return {
    status: 'quickReadDone',
    doc: { ...s.doc, timings: { ...s.doc.timings, quickRead: ms } },
    quickRead: qr,
  };
}

/** quickReadDone → awaitingDeepConfirm, showing exactly what will be sent. */
export function requestDeepConfirm(state: PipelineState, prompt: string): PipelineState {
  const s = expect(state, 'quickReadDone', 'ask to confirm the deep review');
  return {
    status: 'awaitingDeepConfirm',
    doc: s.doc,
    quickRead: s.quickRead,
    toSend: { prompt, chars: prompt.length },
  };
}

/** awaitingDeepConfirm → deepReviewing. */
export function startDeepReview(state: PipelineState): PipelineState {
  const s = expect(state, 'awaitingDeepConfirm', 'start the deep review');
  return { status: 'deepReviewing', doc: s.doc, quickRead: s.quickRead };
}

/** deepReviewing → done. */
export function deepReviewFinished(
  state: PipelineState,
  review: DeepReview,
  ms: number,
): PipelineState {
  const s = expect(state, 'deepReviewing', 'finish the deep review');
  return {
    status: 'done',
    doc: { ...s.doc, timings: { ...s.doc.timings, deepReview: ms } },
    quickRead: s.quickRead,
    review,
  };
}

/** Any state → error, remembering which step failed. */
export function fail(state: PipelineState, error: unknown): PipelineState {
  return { status: 'error', error, during: state.status === 'error' ? state.during : state.status };
}

// ---------- controller ----------

export interface PipelineDeps {
  gateway: Gateway;
  config: { chunkChars(): number; maxDocChars(): number; promptVersion(): string };
  online(): boolean;
  maskPromptVersion?: MaskPromptVersion;
  now?: () => number;
  newDocId?: () => string;
}

export interface Pipeline {
  getState(): PipelineState;
  /** Calls the listener on every change; returns an unsubscribe function. */
  subscribe(listener: (s: PipelineState) => void): () => void;
  /** Checks the text, masks it on-device and stops at awaitingShieldReview. */
  ingest(text: string): Promise<void>;
  /** Replaces the entity map while the person reviews the masked document. */
  updateMap(map: EntityMap): void;
  /** Accepts the shield and runs the quick read; stops at quickReadDone. */
  confirmShield(): Promise<void>;
  /** Moves to awaitingDeepConfirm with the exact prompt that would be sent. */
  requestDeepReview(): void;
  /** Sends the deep review after the person confirmed; stops at done. */
  confirmDeepReview(): Promise<void>;
  /** Back to idle. */
  reset(): void;
}

/** Creates a pipeline. Each action applies one or more pure transitions; failures become the error state. */
export function createPipeline(deps: PipelineDeps): Pipeline {
  let state: PipelineState = { status: 'idle' };
  const listeners = new Set<(s: PipelineState) => void>();
  const now = deps.now ?? (() => performance.now());
  const set = (next: PipelineState) => {
    state = next;
    for (const l of listeners) l(state);
  };
  const guarded = async (run: () => Promise<void>) => {
    try {
      await run();
    } catch (error) {
      if (error instanceof PipelineStateError) throw error;
      set(fail(state, error));
    }
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    ingest(text) {
      const docId = (deps.newDocId ?? (() => crypto.randomUUID()))();
      set(startIngest(state, docId));
      return guarded(async () => {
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
        const { map } = await runShield(source, docId, deps.gateway, deps.config.chunkChars(), {
          promptVersion: deps.maskPromptVersion ?? DEFAULT_MASK_PROMPT_VERSION,
          onProgress: (p) => set(maskingProgress(state, p.done, p.total)),
        });
        set(
          shieldReady(state, {
            docId,
            originalText: source,
            map,
            maskedText: mask(source, map),
            timings: { mask: Math.round(now() - t0) },
          }),
        );
      });
    },

    updateMap(map) {
      set(editMap(state, map));
    },

    confirmShield() {
      const s = expect(state, 'awaitingShieldReview', 'confirm the shield');
      const chunks = chunk(s.doc.maskedText, deps.config.chunkChars());
      set(quickReadProgress(state, 0, chunks.length, null));
      return guarded(async () => {
        const t0 = now();
        const qr = await quickRead(s.doc.docId, chunks, s.doc.map, deps.gateway, {
          promptVersion: deps.config.promptVersion(),
          onProgress: (p) => set(quickReadProgress(state, p.done, p.total, p.partial)),
        });
        set(quickReadFinished(state, qr, Math.round(now() - t0)));
      });
    },

    requestDeepReview() {
      const s = expect(state, 'quickReadDone', 'ask for the deep review');
      set(
        requestDeepConfirm(
          state,
          buildDeepReviewPrompt(s.doc.maskedText, deps.config.promptVersion()).prompt,
        ),
      );
    },

    confirmDeepReview() {
      const s = expect(state, 'awaitingDeepConfirm', 'confirm the deep review');
      set(startDeepReview(state));
      return guarded(async () => {
        const t0 = now();
        const review = await deepReview(s.doc.docId, s.doc.maskedText, s.doc.map, deps.gateway, {
          promptVersion: deps.config.promptVersion(),
          chunkChars: deps.config.chunkChars(),
          quickRead: s.quickRead,
          online: deps.online(),
        });
        set(deepReviewFinished(state, review, Math.round(now() - t0)));
      });
    },

    reset() {
      set({ status: 'idle' });
    },
  };
}
