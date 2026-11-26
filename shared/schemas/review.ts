// Output schemas for the review steps, keyed by prompt_version (docs/SPEC.md section 6).
import type { NamedSchema, SchemaDef } from './def';

const strings: SchemaDef = { kind: 'array', items: { kind: 'string' } };
const severity: SchemaDef = { kind: 'enum', values: ['high', 'medium', 'low'] };

/** One section's quick read. Counts are capped later, in the deterministic merge. */
export const QUICK_READ_SCHEMAS: Record<string, NamedSchema> = {
  v1: {
    name: 'quickRead.v1',
    def: {
      kind: 'object',
      properties: {
        docType: { kind: 'string' },
        parties: strings,
        keyDates: {
          kind: 'array',
          items: {
            kind: 'object',
            properties: { label: { kind: 'string' }, date: { kind: 'string' } },
          },
        },
        money: {
          kind: 'array',
          items: {
            kind: 'object',
            properties: { label: { kind: 'string' }, amount: { kind: 'string' } },
          },
        },
        obligations: strings,
        watchOuts: strings,
      },
    },
  },
};

export interface QuickReadChunk {
  docType: string;
  parties: string[];
  keyDates: { label: string; date: string }[];
  money: { label: string; amount: string }[];
  obligations: string[];
  watchOuts: string[];
}

/** v2: the same fields, with at most 3 obligations and 2 watch-outs per section. */
QUICK_READ_SCHEMAS.v2 = {
  name: 'quickRead.v2',
  def: {
    kind: 'object',
    properties: {
      ...(QUICK_READ_SCHEMAS.v1!.def as Extract<SchemaDef, { kind: 'object' }>).properties,
      obligations: { kind: 'array', maxItems: 3, items: { kind: 'string' } },
      watchOuts: { kind: 'array', maxItems: 2, items: { kind: 'string' } },
    },
  },
};

/** The whole-document review. At most ten flags. */
export const DEEP_REVIEW_SCHEMAS: Record<string, NamedSchema> = {
  v1: {
    name: 'deepReview.v1',
    def: {
      kind: 'object',
      properties: {
        summary: { kind: 'string' },
        flags: {
          kind: 'array',
          maxItems: 10,
          items: {
            kind: 'object',
            properties: {
              clauseQuote: { kind: 'string' },
              severity,
              why: { kind: 'string' },
              askBeforeSigning: { kind: 'string' },
            },
          },
        },
        missingClauses: strings,
        negotiationPoints: strings,
      },
    },
  },
};

export interface DeepReviewRaw {
  summary: string;
  flags: {
    clauseQuote: string;
    severity: 'high' | 'medium' | 'low';
    why: string;
    askBeforeSigning: string;
  }[];
  missingClauses: string[];
  negotiationPoints: string[];
}

/** One section's lite (on-device) review. At most two flags. */
export const LITE_REVIEW_SCHEMAS: Record<string, NamedSchema> = {
  v1: {
    name: 'liteReview.v1',
    def: {
      kind: 'object',
      properties: {
        flags: {
          kind: 'array',
          maxItems: 2,
          items: {
            kind: 'object',
            properties: { clauseQuote: { kind: 'string' }, severity, why: { kind: 'string' } },
          },
        },
      },
    },
  },
};

/** v2: the same shape; at most two flags per section, and zero is fine. */
LITE_REVIEW_SCHEMAS.v2 = { name: 'liteReview.v2', def: LITE_REVIEW_SCHEMAS.v1!.def };

/** v3: the same shape; roles come from the contract (see definedRoles.ts). */
LITE_REVIEW_SCHEMAS.v3 = { name: 'liteReview.v3', def: LITE_REVIEW_SCHEMAS.v1!.def };

export interface LiteReviewRaw {
  flags: { clauseQuote: string; severity: 'high' | 'medium' | 'low'; why: string }[];
}
