// Test double for the Firestore review store: same leak scan and field list, kept in memory.
// Used by unit tests and the development-only end-to-end run; never by a production build.
import { buildReviewBody, type CloudStore, type StoredReview } from '../cloudStore';

/** An in-memory CloudStore that runs the same buildReviewBody (and so the same leak scan). */
export function memoryCloudStore(): CloudStore & { docs: Map<string, StoredReview> } {
  const docs = new Map<string, StoredReview>();
  const key = (uid: string, id: string) => `${uid}/${id}`;
  return {
    docs,
    async saveReview(uid, review, map) {
      const body = buildReviewBody(review, map);
      docs.set(key(uid, review.reviewId), { id: review.reviewId, ...body, updatedAt: Date.now() });
    },
    async listReviews(uid) {
      return [...docs.entries()]
        .filter(([k]) => k.startsWith(`${uid}/`))
        .map(([, v]) => v)
        .sort((a, b) => b.createdAt - a.createdAt);
    },
    async getReview(uid, id) {
      return docs.get(key(uid, id)) ?? null;
    },
    async deleteReview(uid, id) {
      docs.delete(key(uid, id));
    },
    async deleteAllReviews(uid) {
      let n = 0;
      for (const k of [...docs.keys()])
        if (k.startsWith(`${uid}/`)) {
          docs.delete(k);
          n++;
        }
      return n;
    },
  };
}
