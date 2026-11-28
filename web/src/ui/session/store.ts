// Open reviews in this tab, and saving and reopening finished ones.
//
// When a review finishes, the raw text and the entity map are saved on this device only
// (IndexedDB, core/localStore.ts), and the masked review goes to Firestore after a leak scan
// (core/cloudStore.ts). Nothing here logs content or sends the raw text anywhere (AGENTS.md R4a).
import { createReviewChat, type ReviewChat } from '../../core/chat';
import { chunk } from '../../core/chunker';
import { reviewTitle } from '../../core/cloudStore';
import { mask } from '../../core/mask';
import {
  createPipeline,
  frozenPipeline,
  type DocState,
  type Pipeline,
  type PipelineState,
} from '../../core/pipeline';
import {
  buildReceipt,
  promptVersionsUsed,
  receiptSummary,
  type ReceiptSummary,
} from '../../core/receipt';
import type { AppServices } from './services';

export type SessionSource = 'sample' | 'paste' | 'file' | 'saved';

/** Set on a review reopened from History instead of run in this tab. */
export interface SavedInfo {
  /**
   * "device": this browser holds the raw text and entity map, so real names are restored.
   * "placeholders": it does not, so the review shows placeholders only.
   */
  names: 'device' | 'placeholders';
  receiptSummary: ReceiptSummary;
  promptVersion: string;
}

export interface Session {
  id: string;
  title: string;
  source: SessionSource;
  /** The sample's fixture name, when it is a sample. */
  sample: string | null;
  createdAt: number;
  pipeline: Pipeline;
  services: AppServices;
  /** The follow-up chat, created on the first question. */
  chat: ReviewChat | null;
  /** The document as given, for "try again" after a masking failure. Empty for placeholder reviews. */
  text: string;
  saved?: SavedInfo;
}

const sessions = new Map<string, Session>();

// ---------- save status, per review ----------

export type SaveState =
  { status: 'saving' } | { status: 'saved' } | { status: 'failed'; error: unknown };

const saves = new Map<string, SaveState>();
const saveListeners = new Set<() => void>();
const setSave = (id: string, s: SaveState) => {
  saves.set(id, s);
  for (const l of saveListeners) l();
};

/** How saving the finished review went, or undefined before it finishes. */
export function getSaveState(id: string | undefined): SaveState | undefined {
  return id ? saves.get(id) : undefined;
}

/** Calls the listener when any save state changes; returns an unsubscribe function. */
export function subscribeSaves(listener: () => void): () => void {
  saveListeners.add(listener);
  return () => saveListeners.delete(listener);
}

const errorName = (e: unknown) =>
  e instanceof Error
    ? `${e.name}${(e as { code?: unknown }).code ? ` ${String((e as { code?: unknown }).code)}` : ''}`
    : 'Unknown error';

/**
 * Saves a finished review: raw text and entity map on this device, the masked review in
 * Firestore (leak-scanned there). Never rejects; the outcome goes to the save state.
 */
async function persist(
  session: Session,
  s: Extract<PipelineState, { status: 'done' }>,
): Promise<void> {
  const { doc, quickRead, review } = s;
  const { local, ledger, reviews } = session.services;
  setSave(session.id, { status: 'saving' });
  try {
    const title = reviewTitle(quickRead.docType, session.createdAt);
    await local.documents.save({
      docId: doc.docId,
      title,
      rawText: doc.originalText,
      createdAt: session.createdAt,
    });
    await local.entityMaps.save({ docId: doc.docId, map: doc.map });
    await ledger.flush();
    const entries = ledger.entriesFor(doc.docId);
    const receipt = buildReceipt(doc.docId, doc.originalText, doc.map, entries);
    await reviews.save(
      {
        reviewId: doc.docId,
        createdAt: session.createdAt,
        docType: quickRead.docType,
        shieldLevel: doc.map.shieldLevel,
        maskedText: doc.maskedText,
        quickRead,
        deepReview: review,
        receiptSummary: receiptSummary(receipt),
        promptVersion: promptVersionsUsed(entries).join(' '),
      },
      doc.map,
    );
    setSave(session.id, { status: 'saved' });
  } catch (error) {
    // The error's name and code only: never a message that could carry content.
    console.warn(`Saving the review failed (${errorName(error)}).`);
    setSave(session.id, { status: 'failed', error });
  }
}

// ---------- sessions ----------

/** The open review with this id, or undefined (for example after a reload, before reopening). */
export function getSession(id: string | undefined): Session | undefined {
  return id ? sessions.get(id) : undefined;
}

/**
 * Creates a review and starts masking straight away; returns its id. In development builds a
 * sample with a recorded deep review replays it instead of calling the cloud, but only while
 * online, so an offline run still ends in the on-device lite review.
 */
export function startSession(
  services: AppServices,
  input: { text: string; title: string; source: SessionSource; sample?: string | null },
): string {
  const id = crypto.randomUUID();
  const sample = input.sample ?? null;
  const replay =
    import.meta.env.DEV && sample
      ? () =>
          services.online()
            ? import('../../lab/replay').then((m) => m.loadRecording(sample))
            : Promise.resolve(null)
      : undefined;
  const pipeline = createPipeline({
    gateway: services.gateway,
    config: {
      chunkChars: services.config.chunkChars,
      maxDocChars: services.config.maxDocChars,
      promptVersion: services.config.promptVersion,
    },
    online: services.online,
    newDocId: () => id,
    ...(replay ? { replay } : {}),
  });
  const session: Session = {
    id,
    title: input.title,
    source: input.source,
    sample,
    createdAt: Date.now(),
    pipeline,
    services,
    chat: null,
    text: input.text,
  };
  sessions.set(id, session);
  let saved: unknown = null;
  pipeline.subscribe((s: PipelineState) => {
    if (s.status !== 'done' || saved === s.review) return;
    saved = s.review;
    session.chat = null;
    void persist(session, s);
  });
  void pipeline.ingest(input.text);
  return id;
}

const opening = new Map<string, Promise<Session | null>>();

/**
 * Reopens a saved review without calling any model: the masked review from Firestore, and, when
 * this browser holds them, the raw text, entity map and ledger, so real names are restored.
 * Resolves with null when the user has no such review.
 */
export function openSaved(services: AppServices, id: string): Promise<Session | null> {
  const open = sessions.get(id);
  if (open) return Promise.resolve(open);
  let p = opening.get(id);
  if (!p) {
    p = (async () => {
      const stored = await services.reviews.get(id);
      if (!stored) return null;
      const [rec, mapRec] = await Promise.all([
        services.local.documents.load(id),
        services.local.entityMaps.load(id),
      ]);
      // The local copy is used only if it reproduces exactly the masked text that was saved.
      const onDevice =
        rec !== null && mapRec !== null && mask(rec.rawText, mapRec.map) === stored.maskedText;
      const text = onDevice ? rec.rawText : stored.maskedText;
      const doc: DocState = {
        docId: id,
        originalText: text,
        map: onDevice ? mapRec.map : { docId: id, entities: [], shieldLevel: stored.shieldLevel },
        maskedText: stored.maskedText,
        sections: chunk(text, services.config.chunkChars()).map((c) => ({
          start: c.start,
          end: c.end,
        })),
        possibleNames: [],
        timings: {},
      };
      if (onDevice) await services.ledger.load(id);
      const session: Session = {
        id,
        title: stored.title,
        source: 'saved',
        sample: null,
        createdAt: stored.createdAt,
        pipeline: frozenPipeline({
          status: 'done',
          doc,
          quickRead: stored.quickRead,
          review: stored.deepReview,
        }),
        services,
        chat: null,
        text: onDevice ? rec.rawText : '',
        saved: {
          names: onDevice ? 'device' : 'placeholders',
          receiptSummary: stored.receiptSummary,
          promptVersion: stored.promptVersion,
        },
      };
      sessions.set(id, session);
      return session;
    })().finally(() => opening.delete(id));
    opening.set(id, p);
  }
  return p;
}

/** The localStorage key the History list used before reviews were saved in Firestore. */
const LEGACY_HISTORY_KEY = 'airlock-history';

/**
 * "Delete everything": forgets open reviews, wipes this device's store (raw text, entity maps,
 * ledgers), deletes every saved review in Firestore, then signs the anonymous user out and in
 * again. The local wipe runs first, so it happens even if the cloud part fails.
 */
export async function deleteEverything(services: AppServices): Promise<void> {
  await Promise.all([...sessions.keys()].map((id) => services.ledger.clear(id)));
  sessions.clear();
  saves.clear();
  try {
    localStorage.removeItem(LEGACY_HISTORY_KEY);
  } catch {
    // Storage blocked: nothing was kept there either.
  }
  await services.local.wipeAll();
  await services.reviews.deleteAllAndResetIdentity();
  for (const l of saveListeners) l();
}

/** The session's chat, created on first use with the review it is about. */
export function chatFor(session: Session): ReviewChat | null {
  const s = session.pipeline.getState();
  if (s.status !== 'done') return null;
  session.chat ??= createReviewChat(
    s.doc.docId,
    s.doc.maskedText,
    s.review,
    s.doc.map,
    session.services.gateway,
    {
      promptVersion: session.services.config.promptVersion(),
      maxTurns: session.services.config.maxChatTurns(),
      online: session.services.online,
    },
  );
  return session.chat;
}

/** Test only: forgets every open session. */
export function resetSessions(): void {
  sessions.clear();
  saves.clear();
}

/** Test only: registers a session built elsewhere. */
export function putSession(session: Session): void {
  sessions.set(session.id, session);
}
