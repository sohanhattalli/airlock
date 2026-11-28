// Firestore storage for finished reviews (docs/SPEC.md section 5): users/{uid}/reviews/{reviewId}.
// Only masked content is stored. Every write is leak-scanned first with the gateway's own check
// (AGENTS.md R4a, R4c), and firestore.rules refuses any field outside REVIEW_FIELDS.
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  writeBatch,
  type DocumentData,
  type Firestore,
} from 'firebase/firestore';
import { LeakError } from './gateway';
import { findLeaks } from './mask';
import type { ReceiptSummary } from './receipt';
import type { DeepReview, EntityMap, QuickRead, ShieldLevel } from './types';

/** Exactly the fields a review document may have; firestore.rules enforces the same list. */
export const REVIEW_FIELDS = [
  'title',
  'createdAt',
  'updatedAt',
  'shieldLevel',
  'maskedText',
  'quickRead',
  'deepReview',
  'receiptSummary',
  'promptVersion',
] as const;

/** firestore.rules refuses a maskedText of this many characters or more. */
export const MAX_MASKED_TEXT_CHARS = 200_000;

/** What the app hands over to save. Everything in it must already be masked. */
export interface ReviewInput {
  reviewId: string;
  /** Milliseconds since the epoch; fixed for the life of the review. */
  createdAt: number;
  /** The quick read's document type, used for the title. */
  docType: string;
  shieldLevel: ShieldLevel;
  maskedText: string;
  quickRead: QuickRead;
  deepReview: DeepReview;
  receiptSummary: ReceiptSummary;
  /** Every prompt version the review used, for example "mask.v2 quickRead.v2 deepReview.v1". */
  promptVersion: string;
}

/** A review as read back, with times in milliseconds. */
export interface StoredReview {
  id: string;
  title: string;
  createdAt: number;
  /** Null only while a just-written server timestamp is still pending. */
  updatedAt: number | null;
  shieldLevel: ShieldLevel;
  maskedText: string;
  quickRead: QuickRead;
  deepReview: DeepReview;
  receiptSummary: ReceiptSummary;
  promptVersion: string;
}

/** The fields of a review document before Firestore types are applied (times in milliseconds). */
export type ReviewBody = Omit<StoredReview, 'id' | 'updatedAt'>;

/** The review's title: the detected document type and the date, never a file name. */
export function reviewTitle(docType: string, createdAt: number): string {
  const type = docType.trim() || 'Contract';
  const date = new Date(createdAt).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return `${type} · ${date}`;
}

/** Every string in a value, keys included, depth first. */
function stringsIn(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const v of value) stringsIn(v, out);
  else if (value && typeof value === 'object')
    for (const [k, v] of Object.entries(value)) {
      out.push(k);
      stringsIn(v, out);
    }
  return out;
}

/**
 * Throws LeakError if any original value from the entity map appears anywhere in the value: in
 * its JSON serialisation or in any of its strings (so escaping cannot hide a match). Uses
 * findLeaks, the same check the gateway runs on every prompt.
 */
export function assertNoLeaks(value: unknown, map: EntityMap): void {
  const text = `${JSON.stringify(value)}\n${stringsIn(value).join('\n')}`;
  const leaks = findLeaks(text, map);
  if (leaks.length > 0) throw new LeakError(leaks.map((e) => e.placeholder));
}

/**
 * Builds the review document from masked input and leak-scans the whole of it. Drops undefined
 * values (Firestore refuses them). Throws LeakError, and nothing is written, if any original
 * value is present.
 */
export function buildReviewBody(input: ReviewInput, map: EntityMap): ReviewBody {
  const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
  const body: ReviewBody = {
    title: reviewTitle(input.docType, input.createdAt),
    createdAt: input.createdAt,
    shieldLevel: input.shieldLevel,
    maskedText: input.maskedText,
    quickRead: plain(input.quickRead),
    deepReview: plain(input.deepReview),
    receiptSummary: plain(input.receiptSummary),
    promptVersion: input.promptVersion,
  };
  assertNoLeaks(body, map);
  return body;
}

const millis = (v: unknown): number | null =>
  v instanceof Timestamp ? v.toMillis() : typeof v === 'number' ? v : null;

/** Reads a stored document back into a StoredReview. Values are data only; they are rendered as text. */
export function readReview(id: string, data: DocumentData): StoredReview {
  return {
    id,
    title: String(data.title ?? ''),
    createdAt: millis(data.createdAt) ?? 0,
    updatedAt: millis(data.updatedAt),
    shieldLevel: data.shieldLevel === 'full' ? 'full' : 'basic',
    maskedText: String(data.maskedText ?? ''),
    quickRead: data.quickRead as QuickRead,
    deepReview: data.deepReview as DeepReview,
    receiptSummary: data.receiptSummary as ReceiptSummary,
    promptVersion: String(data.promptVersion ?? ''),
  };
}

export interface CloudStore {
  /** Leak-scans, then writes the review; throws LeakError (nothing written) on any original value. */
  saveReview(uid: string, review: ReviewInput, entityMap: EntityMap): Promise<void>;
  /** The user's reviews, newest first. */
  listReviews(uid: string): Promise<StoredReview[]>;
  /** One review, or null if it does not exist. */
  getReview(uid: string, reviewId: string): Promise<StoredReview | null>;
  /** Deletes one review. */
  deleteReview(uid: string, reviewId: string): Promise<void>;
  /** Deletes every review of the user; resolves with how many were deleted. */
  deleteAllReviews(uid: string): Promise<number>;
}

/** The Firestore-backed store. createdAt is a Firestore timestamp; updatedAt is the server time. */
export function createCloudStore(db: Firestore): CloudStore {
  const reviews = (uid: string) => collection(db, 'users', uid, 'reviews');
  return {
    async saveReview(uid, review, entityMap) {
      const body = buildReviewBody(review, entityMap);
      await setDoc(doc(reviews(uid), review.reviewId), {
        ...body,
        createdAt: Timestamp.fromMillis(body.createdAt),
        updatedAt: serverTimestamp(),
      });
    },
    async listReviews(uid) {
      const snap = await getDocs(query(reviews(uid), orderBy('createdAt', 'desc')));
      return snap.docs.map((d) => readReview(d.id, d.data()));
    },
    async getReview(uid, reviewId) {
      const snap = await getDoc(doc(reviews(uid), reviewId));
      return snap.exists() ? readReview(snap.id, snap.data()) : null;
    },
    async deleteReview(uid, reviewId) {
      await deleteDoc(doc(reviews(uid), reviewId));
    },
    async deleteAllReviews(uid) {
      const snap = await getDocs(reviews(uid));
      // A batch holds at most 500 writes.
      for (let i = 0; i < snap.docs.length; i += 500) {
        const batch = writeBatch(db);
        for (const d of snap.docs.slice(i, i + 500)) batch.delete(d.ref);
        await batch.commit();
      }
      return snap.docs.length;
    },
  };
}
