// Joins address pieces the model returned separately into one span. Pure.
import type { ModelHit } from './entityMap';
import { isPlaceOrPostcode } from './spanFilters';

export interface JoinedAddress {
  from: string[];
  to: string;
}

// "Unit 4", "Office 305", "Apartment 1402", "Flat 6": a unit designator the model may leave out.
const UNIT =
  /(?:^|[\s(])((?:Unit|Flat|Apartment|Apt\.?|Suite|Office|Villa|Room|Floor|Level|Building|Block|House)\s+[\p{L}\p{N}-]{1,6}),\s*$/u;
// The next comma-separated segment, stopping at a comma, full stop, semicolon, bracket or line end.
const NEXT_SEGMENT = /^,\s*([^,.;()\n]+?)(?=\s*(?:[,.;()\n]|$))/u;
const MAX_TRAILING = 2;

function occurrences(text: string, value: string): [number, number][] {
  const out: [number, number][] = [];
  for (let i = text.indexOf(value); i >= 0; i = text.indexOf(value, i + 1))
    out.push([i, i + value.length]);
  return out;
}

/**
 * Merges ADDRESS spans in one chunk that are separated only by a comma and whitespace, then
 * extends each merged address with a leading unit designator ("Unit 4, ") and up to two trailing
 * city or postcode segments (", Dubai"). Pieces that only occur inside a joined address are
 * replaced by it; other hits are returned unchanged.
 */
export function joinAddresses(
  chunkText: string,
  hits: ModelHit[],
): { hits: ModelHit[]; joined: JoinedAddress[] } {
  const addresses = hits.filter((h) => h.type === 'ADDRESS');
  const spans = addresses
    .flatMap((h) => occurrences(chunkText, h.text))
    .sort((a, b) => a[0] - b[0] || b[1] - a[1]);

  // Merge overlapping spans and spans separated only by ", ".
  const merged: [number, number][] = [];
  for (const [s, e] of spans) {
    const last = merged.at(-1);
    if (last && (s <= last[1] || /^,\s*$/.test(chunkText.slice(last[1], s))))
      last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }

  const joined: JoinedAddress[] = [];
  // Spans that were actually changed (joined or extended), not single untouched hits.
  const joinedSpans: [number, number][] = [];
  for (const span of merged) {
    let [s, e] = span;
    const unit = UNIT.exec(chunkText.slice(Math.max(0, s - 40), s));
    if (unit?.[1]) s -= unit[0].length - unit[0].indexOf(unit[1]);
    for (let i = 0; i < MAX_TRAILING; i++) {
      const next = NEXT_SEGMENT.exec(chunkText.slice(e));
      if (!next?.[1] || !isPlaceOrPostcode(next[1])) break;
      e += next[0].length;
    }
    const text = chunkText.slice(s, e);
    const from = addresses
      .map((h) => h.text)
      .filter((t) => t !== text && occurrences(text, t).length > 0);
    if (from.length > 0 && (from.length > 1 || text !== from[0])) {
      joined.push({ from: [...new Set(from)], to: text });
      joinedSpans.push([s, e]);
    }
  }

  const inside = (t: string) =>
    occurrences(chunkText, t).every(([a, b]) => joinedSpans.some(([s, e]) => a >= s && b <= e));
  const joinedTexts = joined.map((j) => j.to);
  const kept = hits.filter(
    (h) => h.type !== 'ADDRESS' || !(joinedTexts.some((j) => j.includes(h.text)) && inside(h.text)),
  );
  const added = joinedTexts.filter((t) => !kept.some((h) => h.type === 'ADDRESS' && h.text === t));
  return {
    hits: [...kept, ...[...new Set(added)].map((text) => ({ text, type: 'ADDRESS' as const }))],
    joined,
  };
}
