// firestore.rules in the Firestore emulator (npm run test:rules). Also writes through the app's
// own cloud store, so the leak scan and the rules are tested together.
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  collection,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  type Firestore,
} from 'firebase/firestore';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createCloudStore, type ReviewInput } from '../../src/core/cloudStore';
import { LeakError } from '../../src/core/gateway';
import type { EntityMap } from '../../src/core/types';

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-airlock',
    firestore: {
      rules: readFileSync(
        fileURLToPath(new URL('../../../firestore.rules', import.meta.url)),
        'utf8',
      ),
    },
  });
});
afterAll(async () => env?.cleanup());
beforeEach(async () => env.clearFirestore());

const db = (uid: string | null) =>
  (uid
    ? env.authenticatedContext(uid)
    : env.unauthenticatedContext()
  ).firestore() as unknown as Firestore;
const reviewRef = (as: string | null, owner: string, id = 'r1') =>
  doc(db(as), 'users', owner, 'reviews', id);

const valid = (over: Record<string, unknown> = {}) => ({
  title: 'Tenancy agreement · 28 Nov 2026',
  createdAt: Timestamp.fromMillis(Date.UTC(2026, 10, 28)),
  updatedAt: serverTimestamp(),
  shieldLevel: 'full',
  maskedText: '[PERSON_1] rents [ADDRESS_1].',
  quickRead: { docType: 'Tenancy agreement', parties: ['[PERSON_1]'] },
  deepReview: { summary: 'A lease.', flags: [], lite: false },
  receiptSummary: { contractCharsSent: 30, calls: 3 },
  promptVersion: 'mask.v2 quickRead.v2 deepReview.v1',
  ...over,
});

describe('users/{uid}/reviews', () => {
  it('lets the owner create, read, list, update and delete', async () => {
    await assertSucceeds(setDoc(reviewRef('alice', 'alice'), valid()));
    await assertSucceeds(getDoc(reviewRef('alice', 'alice')));
    await assertSucceeds(getDocs(collection(db('alice'), 'users', 'alice', 'reviews')));
    await assertSucceeds(
      setDoc(reviewRef('alice', 'alice'), valid({ title: 'Tenancy · 29 Nov 2026' })),
    );
    await assertSucceeds(deleteDoc(reviewRef('alice', 'alice')));
  });

  it('refuses another signed-in user every operation', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore() as unknown as Firestore, 'users/alice/reviews/r1'), {
        ...valid(),
        updatedAt: Timestamp.now(),
      });
    });
    await assertFails(getDoc(reviewRef('bob', 'alice')));
    await assertFails(getDocs(collection(db('bob'), 'users', 'alice', 'reviews')));
    await assertFails(setDoc(reviewRef('bob', 'alice', 'r2'), valid()));
    await assertFails(setDoc(reviewRef('bob', 'alice'), valid()));
    await assertFails(deleteDoc(reviewRef('bob', 'alice')));
  });

  it('refuses unauthenticated requests', async () => {
    await assertFails(setDoc(reviewRef(null, 'alice'), valid()));
    await assertFails(getDoc(reviewRef(null, 'alice')));
    await assertFails(getDocs(collection(db(null), 'users', 'alice', 'reviews')));
  });

  it('refuses any field outside the list, such as rawText or entityMap', async () => {
    for (const extra of [
      { rawText: 'Ada Example rents 4 Quay Road.' },
      { entityMap: { entities: [] } },
      { note: 'x' },
    ])
      await assertFails(setDoc(reviewRef('alice', 'alice'), valid(extra)));
    await assertSucceeds(setDoc(reviewRef('alice', 'alice'), valid()));
    await assertFails(
      updateDoc(reviewRef('alice', 'alice'), { rawText: 'Ada', updatedAt: serverTimestamp() }),
    );
  });

  it('refuses a maskedText of 200,000 characters or more, or not a string', async () => {
    await assertSucceeds(
      setDoc(reviewRef('alice', 'alice'), valid({ maskedText: 'a'.repeat(199_999) })),
    );
    await assertFails(
      setDoc(reviewRef('alice', 'alice', 'r2'), valid({ maskedText: 'a'.repeat(200_000) })),
    );
    await assertFails(setDoc(reviewRef('alice', 'alice', 'r3'), valid({ maskedText: 42 })));
  });

  it('accepts only "full" or "basic" as the shield level', async () => {
    await assertSucceeds(setDoc(reviewRef('alice', 'alice'), valid({ shieldLevel: 'basic' })));
    await assertFails(setDoc(reviewRef('alice', 'alice', 'r2'), valid({ shieldLevel: 'none' })));
  });

  it('requires createdAt to be a timestamp that never changes', async () => {
    await assertFails(setDoc(reviewRef('alice', 'alice'), valid({ createdAt: '2026-11-28' })));
    await assertFails(setDoc(reviewRef('alice', 'alice'), valid({ createdAt: Date.now() })));
    await assertSucceeds(setDoc(reviewRef('alice', 'alice'), valid()));
    await assertFails(setDoc(reviewRef('alice', 'alice'), valid({ createdAt: Timestamp.now() })));
  });

  it('requires every listed field', async () => {
    const missing: Record<string, unknown> = valid();
    delete missing.quickRead;
    await assertFails(setDoc(reviewRef('alice', 'alice'), missing));
  });

  it('denies everything outside users/{uid}/reviews', async () => {
    await assertFails(setDoc(doc(db('alice'), 'users', 'alice'), { a: 1 }));
    await assertFails(getDoc(doc(db('alice'), 'users', 'alice')));
    await assertFails(setDoc(doc(db('alice'), 'reviews', 'r1'), valid()));
    await assertFails(setDoc(doc(db('alice'), 'users', 'alice', 'other', 'x'), { a: 1 }));
  });
});

describe('the app’s cloud store against the rules', () => {
  const map: EntityMap = {
    docId: 'r1',
    shieldLevel: 'full',
    entities: [
      {
        id: 'PERSON_1',
        type: 'PERSON',
        placeholder: '[PERSON_1]',
        value: 'Ada Example',
        variants: [],
        source: 'model',
        enabled: true,
      },
    ],
  };
  const input: ReviewInput = {
    reviewId: 'r1',
    createdAt: Date.UTC(2026, 10, 28, 12),
    docType: 'Tenancy agreement',
    shieldLevel: 'full',
    maskedText: '[PERSON_1] rents the flat.',
    quickRead: {
      docType: 'Tenancy agreement',
      parties: [],
      keyDates: [],
      money: [],
      obligations: [],
      watchOuts: [],
      routes: ['ON_DEVICE'],
    },
    deepReview: {
      summary: 'A lease.',
      flags: [],
      missingClauses: [],
      negotiationPoints: [],
      lite: false,
      route: 'IN_CLOUD',
    },
    receiptSummary: {
      shieldLevel: 'full',
      withheldByType: { PERSON: 1 },
      charsDocument: 30,
      contractCharsSent: 26,
      instructionCharsSent: 300,
      otherCharsSent: 0,
      charsSentToCloud: 326,
      routes: [],
      calls: 2,
      blocked: 0,
    },
    promptVersion: 'mask.v2 deepReview.v1',
  };

  it('saves, rewrites, lists, reads and deletes a review the rules accept', async () => {
    const store = createCloudStore(db('alice'));
    await store.saveReview('alice', input, map);
    await store.saveReview(
      'alice',
      { ...input, deepReview: { ...input.deepReview, summary: 'Again.' } },
      map,
    );
    const got = await store.getReview('alice', 'r1');
    expect(got?.title).toBe('Tenancy agreement · 28 Nov 2026');
    expect(got?.createdAt).toBe(input.createdAt);
    expect(got?.deepReview.summary).toBe('Again.');
    expect((await store.listReviews('alice')).map((r) => r.id)).toEqual(['r1']);
    await expect(createCloudStore(db('bob')).getReview('alice', 'r1')).rejects.toThrow();
    expect(await store.deleteAllReviews('alice')).toBe(1);
    expect(await store.listReviews('alice')).toEqual([]);
  });

  it('aborts the write with LeakError when an original value is in the document', async () => {
    const store = createCloudStore(db('alice'));
    await expect(
      store.saveReview('alice', { ...input, maskedText: 'Ada Example rents the flat.' }, map),
    ).rejects.toBeInstanceOf(LeakError);
    await env.withSecurityRulesDisabled(async (ctx) => {
      const snap = await getDoc(
        doc(ctx.firestore() as unknown as Firestore, 'users/alice/reviews/r1'),
      );
      expect(snap.exists()).toBe(false);
    });
  });
});
