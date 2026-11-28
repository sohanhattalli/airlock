import { describe, expect, it } from 'vitest';
import {
  assertNoLeaks,
  buildReviewBody,
  REVIEW_FIELDS,
  reviewTitle,
  type ReviewInput,
} from './cloudStore';
import { LeakError } from './gateway';
import type { EntityMap } from './types';

const map: EntityMap = {
  docId: 'r1',
  shieldLevel: 'full',
  entities: [
    {
      id: 'PERSON_1',
      type: 'PERSON',
      placeholder: '[PERSON_1]',
      value: 'Ada "Al" Example',
      variants: ['A. Example'],
      source: 'model',
      enabled: true,
    },
    {
      id: 'ADDRESS_1',
      type: 'ADDRESS',
      placeholder: '[ADDRESS_1]',
      value: '4 Quay Road,\nPortown',
      variants: [],
      source: 'model',
      enabled: true,
    },
    {
      id: 'PERSON_2',
      type: 'PERSON',
      placeholder: '[PERSON_2]',
      value: 'Left Visible',
      variants: [],
      source: 'model',
      enabled: false,
    },
  ],
};

const input = (over: Partial<ReviewInput> = {}): ReviewInput => ({
  reviewId: 'r1',
  createdAt: Date.UTC(2026, 10, 28, 12),
  docType: 'Tenancy agreement',
  shieldLevel: 'full',
  maskedText: '[PERSON_1] rents [ADDRESS_1] from Left Visible.',
  quickRead: {
    docType: 'Tenancy agreement',
    parties: ['[PERSON_1]'],
    keyDates: [],
    money: [],
    obligations: [],
    watchOuts: [],
    routes: ['ON_DEVICE'],
  },
  deepReview: {
    summary: 'A lease for [PERSON_1].',
    flags: [],
    missingClauses: [],
    negotiationPoints: [],
    lite: false,
    route: 'IN_CLOUD',
    liteReason: undefined as unknown as string,
  },
  receiptSummary: {
    shieldLevel: 'full',
    withheldByType: { PERSON: 1, ADDRESS: 1 },
    charsDocument: 50,
    contractCharsSent: 40,
    instructionCharsSent: 300,
    otherCharsSent: 0,
    charsSentToCloud: 340,
    routes: [{ step: 'deepReview', route: 'IN_CLOUD', count: 1 }],
    calls: 3,
    blocked: 0,
  },
  promptVersion: 'mask.v2 quickRead.v2 deepReview.v1',
  ...over,
});

describe('cloud store document', () => {
  it('has exactly the listed fields (updatedAt is added as the server time) and no undefined values', () => {
    const body = buildReviewBody(input(), map);
    expect(Object.keys(body).sort()).toEqual(REVIEW_FIELDS.filter((f) => f !== 'updatedAt').sort());
    expect('liteReason' in body.deepReview).toBe(false);
  });

  it('titles the review with the document type and the date, never a file name', () => {
    expect(buildReviewBody(input(), map).title).toBe('Tenancy agreement · 28 Nov 2026');
    expect(reviewTitle('  ', Date.UTC(2026, 0, 2, 12))).toBe('Contract · 2 Jan 2026');
  });

  it('refuses to build a document holding an original value anywhere', () => {
    const cases: Partial<ReviewInput>[] = [
      { maskedText: 'Ada "Al" Example rents [ADDRESS_1].' },
      { docType: 'Lease for A. Example' },
      {
        deepReview: {
          ...input().deepReview,
          flags: [
            {
              clauseQuote: 'at 4 Quay Road,\nPortown',
              severity: 'low',
              why: 'w',
              askBeforeSigning: 'a',
              quoteVerified: true,
            },
          ],
        },
      },
    ];
    for (const c of cases) {
      expect(() => buildReviewBody(input(c), map)).toThrow(LeakError);
    }
  });

  it('names placeholders, never values, in the LeakError', () => {
    try {
      assertNoLeaks({ x: ['nested', { y: 'Ada "Al" Example' }] }, map);
      expect.fail('should throw');
    } catch (e) {
      expect(e).toBeInstanceOf(LeakError);
      expect((e as LeakError).placeholders).toEqual(['[PERSON_1]']);
      expect((e as Error).message).not.toContain('Ada');
    }
  });

  it('ignores values the person chose to leave visible, as the gateway does', () => {
    expect(() => buildReviewBody(input(), map)).not.toThrow();
  });
});
