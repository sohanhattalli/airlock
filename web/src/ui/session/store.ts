// Open reviews, kept in memory for this tab only. The raw text and entity map never leave the
// device (AGENTS.md R4a): nothing here is written to Firestore, logged or sent anywhere.
import { createReviewChat, type ReviewChat } from '../../core/chat';
import { createPipeline, type Pipeline, type PipelineState } from '../../core/pipeline';
import { addHistory } from './history';
import type { AppServices } from './services';

export type SessionSource = 'sample' | 'paste' | 'file';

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
  /** The document as given. Memory only, for "try again" after a masking failure. */
  text: string;
}

const sessions = new Map<string, Session>();

/** The open review with this id, or undefined (for example after a reload). */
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
    const counts = { high: 0, medium: 0, low: 0 };
    for (const f of s.review.flags) counts[f.severity]++;
    addHistory({
      id,
      title: input.title,
      docType: s.quickRead.docType,
      createdAt: session.createdAt,
      shieldLevel: s.doc.map.shieldLevel,
      flags: counts,
      lite: s.review.lite,
    });
  });
  void pipeline.ingest(input.text);
  return id;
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
}

/** Test only: registers a session built elsewhere. */
export function putSession(session: Session): void {
  sessions.set(session.id, session);
}
