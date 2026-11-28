// Saved reviews for the signed-in anonymous user: the cloud store plus who "the user" is. Pure
// TypeScript over injected pieces, so tests and the end-to-end run can use an in-memory store.
import type { CloudStore, ReviewInput, StoredReview } from '../../core/cloudStore';
import type { EntityMap } from '../../core/types';

export interface Identity {
  /** The current uid, signing in anonymously first if needed. */
  uid(): Promise<string>;
  /** Signs the current user out and a new anonymous user in; resolves with the new uid. */
  reset(): Promise<string>;
}

export interface ReviewArchive {
  /** Leak-scans and saves the review for the current user; rejects with LeakError on any original value. */
  save(input: ReviewInput, map: EntityMap): Promise<void>;
  /** The current user's reviews, newest first. */
  list(): Promise<StoredReview[]>;
  /** One of the current user's reviews, or null. */
  get(id: string): Promise<StoredReview | null>;
  /** Deletes every review of the current user, then signs out and in again as a new user. */
  deleteAllAndResetIdentity(): Promise<void>;
}

/** A ReviewArchive over a cloud store and an identity. */
export function archiveOver(cloud: CloudStore, identity: Identity): ReviewArchive {
  return {
    async save(input, map) {
      await cloud.saveReview(await identity.uid(), input, map);
    },
    async list() {
      return cloud.listReviews(await identity.uid());
    },
    async get(id) {
      return cloud.getReview(await identity.uid(), id);
    },
    async deleteAllAndResetIdentity() {
      await cloud.deleteAllReviews(await identity.uid());
      // Only after the reviews are gone: a new identity could never reach the old ones again.
      await identity.reset();
    },
  };
}

/** An identity that never leaves memory, for tests and the end-to-end run. */
export function memoryIdentity(): Identity {
  let uid = crypto.randomUUID();
  return {
    uid: async () => uid,
    reset: async () => (uid = crypto.randomUUID()),
  };
}
