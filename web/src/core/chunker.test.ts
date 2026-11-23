import { describe, expect, it } from 'vitest';
import dubai from '@shared/fixtures/tenancy-dubai.txt?raw';
import washington from '@shared/fixtures/tenancy-washington.txt?raw';
import offer from '@shared/fixtures/employment-offer.txt?raw';
import fixedTerm from '@shared/fixtures/employment-fixed-term.txt?raw';
import freelance from '@shared/fixtures/freelance-services.txt?raw';
import { chunk } from './chunker';

const FIXTURES = { dubai, washington, offer, fixedTerm, freelance };

function checkInvariants(text: string, max: number) {
  const chunks = chunk(text, max);
  expect(chunks.map((c) => c.text).join('')).toBe(text);
  chunks.forEach((c, i) => {
    expect(c.index).toBe(i);
    expect(c.text.length).toBeLessThanOrEqual(max);
    expect(c.text.length).toBeGreaterThan(0);
    expect(text.slice(c.start, c.end)).toBe(c.text);
    if (i > 0) expect(c.start).toBe(chunks[i - 1]!.end);
  });
  return chunks;
}

describe('chunk', () => {
  it.each(Object.entries(FIXTURES))('round-trips %s at several sizes', (_name, text) => {
    for (const max of [2500, 1000, 300]) checkInvariants(text, max);
  });

  it('keeps whole paragraphs when they fit', () => {
    const text = 'Para one.\n\nPara two.\n\nPara three.';
    const chunks = checkInvariants(text, 22);
    expect(chunks.map((c) => c.text)).toEqual(['Para one.\n\nPara two.\n\n', 'Para three.']);
  });

  it('splits an oversized paragraph on sentence ends, not inside sentences', () => {
    const text = 'First sentence here. Second sentence here. Third one.';
    const chunks = checkInvariants(text, 25);
    expect(chunks.map((c) => c.text)).toEqual([
      'First sentence here. ',
      'Second sentence here. ',
      'Third one.',
    ]);
  });

  it('handles a 10,000-character single paragraph', () => {
    const sentence = 'The tenant shall keep the premises in good repair at all times. ';
    const text = sentence.repeat(Math.ceil(10000 / sentence.length)).slice(0, 10000);
    const chunks = checkInvariants(text, 2500);
    expect(chunks.length).toBeGreaterThanOrEqual(4);
    // Every chunk but the last ends at a sentence end.
    for (const c of chunks.slice(0, -1)) expect(c.text.endsWith('. ')).toBe(true);
  });

  it('hard-splits a sentence with no spaces', () => {
    checkInvariants('x'.repeat(1000), 300);
    checkInvariants(`${'word '.repeat(200)}`, 37);
  });

  it('returns no chunks for empty input and rejects a bad limit', () => {
    expect(chunk('', 100)).toEqual([]);
    expect(() => chunk('abc', 0)).toThrow(RangeError);
  });

  it('keeps CRLF text and whitespace-only text intact', () => {
    checkInvariants('A.\r\n\r\nB.\r\n\r\nC.', 5);
    checkInvariants('   \n\n  ', 3);
  });
});
