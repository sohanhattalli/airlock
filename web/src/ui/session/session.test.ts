import { describe, expect, it } from 'vitest';
import {
  CloudBusyError,
  CloudDisabledError,
  CloudSlowError,
  LeakError,
  RawRouteError,
  SchemaError,
} from '../../core/gateway';
import { buildEntityMap } from '../../core/entityMap';
import { IngestError } from '../../core/pipeline';
import { buildReceipt } from '../../core/receipt';
import type { LedgerEntry } from '../../core/types';
import { explainError } from './errors';
import { flagRanges, splitByRanges } from './highlights';
import { receiptText } from './receiptText';

describe('explainError', () => {
  const cases: [unknown, RegExp][] = [
    [new LeakError(['[PERSON_1]']), /stopped the send/],
    [new RawRouteError('mask', 'IN_CLOUD'), /did not run on this device/],
    [new SchemaError('deepReview', 'bad'), /incomplete/],
    [new CloudDisabledError('deepReview'), /switched off/],
    [new CloudBusyError('deepReview', { status: 429 }), /busy/],
    [new CloudSlowError(60000), /slow/],
    [Object.assign(new Error('aborted'), { name: 'AbortError' }), /slow/],
    [new IngestError('The document is empty.'), /can’t be read/],
  ];
  it.each(cases)('gives %s a plain title', (error, title) => {
    const e = explainError(error);
    expect(e.title).toMatch(title);
    expect(e.body).not.toMatch(/Error|undefined|\[PERSON_|stack/);
  });

  it('never shows the raw message of an unknown error', () => {
    const e = explainError(new Error('TypeError: x is not a function at foo.js:1'));
    expect(e.body).not.toContain('foo.js');
    expect(e.retry).toBe(true);
  });
});

const TEXT =
  'Clause 4. Khalid Al Mansoori may end this lease on 14 days notice. Clause 5. Rent is due.';
const map = buildEntityMap('d', TEXT, [], [{ text: 'Khalid Al Mansoori', type: 'PERSON' }], 'full');
const flag = (q: string) => ({
  clauseQuote: q,
  severity: 'high' as const,
  why: '',
  askBeforeSigning: '',
  quoteVerified: true,
});

describe('flag highlights', () => {
  it('finds the unmasked quote in the original and splits around it', () => {
    const ranges = flagRanges(TEXT, map, [
      flag('[PERSON_1] may end this lease on 14 days notice.'),
      flag('Not in the document at all.'),
    ]);
    expect(ranges).toEqual([{ flag: 0, start: 10, end: 66 }]);
    const parts = splitByRanges(TEXT, ranges);
    expect(parts.map((p) => p.text).join('')).toBe(TEXT);
    expect(parts.find((p) => p.flag === 0)?.text).toContain('Khalid Al Mansoori');
  });
});

describe('receiptText', () => {
  it('lists every step and only masked payloads', () => {
    const entry: LedgerEntry = {
      id: '1',
      docId: 'd',
      kind: 'call',
      step: 'deepReview',
      modeRequested: 'ONLY_IN_CLOUD',
      routeUsed: 'IN_CLOUD',
      charsIn: 40,
      charsOut: 10,
      payload: 'Review this.\nContract:\n<<<\n[PERSON_1] may end it.\n>>>\n',
      ms: 1500,
      at: '',
      promptVersion: 'deepReview.v1',
      settings: { cloudModel: 'gemini-x', maxOutputTokens: 1, schema: null },
      attempt: 1,
      ok: true,
    };
    const text = receiptText(buildReceipt('d', TEXT, map, [entry]), map, 'Sample');
    expect(text).toContain('Deep review | asked ONLY_IN_CLOUD | ran IN_CLOUD | gemini-x | 1.5 s');
    expect(text).toContain('[PERSON_1] may end it.');
    expect(text).not.toContain('Khalid');
    expect(text).toContain('It is not legal advice.');
  });
});
