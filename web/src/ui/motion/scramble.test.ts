import { describe, expect, it } from 'vitest';
import { SCRAMBLE_MAX_MS, scrambleFrame } from './scramble';

const fixed = () => 0; // always the first glyph, "A"

describe('scrambleFrame', () => {
  it('keeps the length and never scrambles spaces', () => {
    const f = scrambleFrame('PERSON 1', 10, 400, 'ABC', fixed);
    expect(f).toHaveLength(8);
    expect(f[6]).toBe(' ');
  });

  it('starts fully scrambled and locks letters in left to right', () => {
    expect(scrambleFrame('PERSON_1', 0, 400, 'Z', fixed).join('')).toBe('ZZZZZZZZ');
    const mid = scrambleFrame('PERSON_1', 250, 400, 'Z', fixed).join('');
    expect(mid).toMatch(/^PER?S?O?Z+$/);
  });

  it('rests on the readable text from the duration on', () => {
    expect(scrambleFrame('PERSON_1', 400, 400).join('')).toBe('PERSON_1');
    expect(scrambleFrame('PERSON_1', 10_000, 400).join('')).toBe('PERSON_1');
  });

  it('caps the scramble below 500 ms whatever duration is asked for', () => {
    expect(SCRAMBLE_MAX_MS).toBeLessThan(500);
    expect(scrambleFrame('ACCOUNT_12', SCRAMBLE_MAX_MS, 5_000).join('')).toBe('ACCOUNT_12');
  });
});
