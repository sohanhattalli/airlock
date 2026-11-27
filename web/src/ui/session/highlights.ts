// Where each flagged clause sits in the person's own document, for highlights and "Show in
// document". Pure. Flags quote the masked text, so quotes are unmasked first (on this device).
import { findOccurrences } from '../../core/text';
import type { EntityMap, Flag } from '../../core/types';
import { unmask } from '../../core/unmask';

export interface FlagRange {
  flag: number;
  start: number;
  end: number;
}

/**
 * The first occurrence of each flag's (unmasked) quote in the original text, by flag index.
 * Quotes that cannot be found, and ranges overlapping an earlier one, are left out. Sorted by start.
 */
export function flagRanges(original: string, map: EntityMap, flags: readonly Flag[]): FlagRange[] {
  const out: FlagRange[] = [];
  flags.forEach((f, i) => {
    const quote = unmask(f.clauseQuote, map).trim();
    if (quote.length < 8) return;
    const hit = findOccurrences(original, quote)[0];
    if (!hit) return;
    const [start, end] = hit;
    if (out.some((r) => start < r.end && r.start < end)) return;
    out.push({ flag: i, start, end });
  });
  return out.sort((a, b) => a.start - b.start);
}

/** Splits the text around the ranges: plain runs, and runs carrying their flag index. */
export function splitByRanges(
  text: string,
  ranges: readonly FlagRange[],
): { text: string; start: number; flag: number | null }[] {
  const out: { text: string; start: number; flag: number | null }[] = [];
  let last = 0;
  for (const r of ranges) {
    if (r.start > last) out.push({ text: text.slice(last, r.start), start: last, flag: null });
    out.push({ text: text.slice(r.start, r.end), start: r.start, flag: r.flag });
    last = r.end;
  }
  if (last < text.length) out.push({ text: text.slice(last), start: last, flag: null });
  return out;
}
