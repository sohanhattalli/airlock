// Replaces entity values with placeholders. Pure.
import { normKey, normDisplay, valuePattern } from './text';
import type { Entity, EntityMap } from './types';

export interface Match {
  start: number;
  end: number;
  entity: Entity;
}

function termsOf(map: EntityMap): { term: string; entity: Entity }[] {
  const seen = new Set<string>();
  const out: { term: string; entity: Entity }[] = [];
  for (const entity of map.entities) {
    if (!entity.enabled) continue;
    for (const term of [entity.value, ...entity.variants]) {
      const key = normKey(term);
      if (key === '' || seen.has(key)) continue;
      seen.add(key);
      out.push({ term: normDisplay(term), entity });
    }
  }
  // Longest first, so at any position the longest value wins.
  return out.sort((a, b) => b.term.length - a.term.length);
}

/**
 * Every enabled value or variant in the text, case-insensitive and across whitespace, in one
 * left-to-right pass; at each position the longest term wins and matches never overlap.
 */
export function findMatches(text: string, map: EntityMap): Match[] {
  const terms = termsOf(map);
  if (terms.length === 0) return [];
  const byKey = new Map(terms.map((t) => [normKey(t.term), t.entity]));
  const re = new RegExp(terms.map((t) => valuePattern(t.term)).join('|'), 'giu');
  const out: Match[] = [];
  for (const m of text.normalize('NFC').matchAll(re)) {
    const entity = byKey.get(normKey(m[0]));
    if (entity) out.push({ start: m.index, end: m.index + m[0].length, entity });
  }
  return out;
}

/** Replaces every enabled value and variant with its entity's placeholder, longest first. */
export function mask(text: string, map: EntityMap): string {
  const src = text.normalize('NFC');
  let out = '';
  let last = 0;
  for (const m of findMatches(src, map)) {
    out += src.slice(last, m.start) + m.entity.placeholder;
    last = m.end;
  }
  return out + src.slice(last);
}

/**
 * Enabled entities whose value or variant appears anywhere in the text as a substring,
 * case-insensitive and with whitespace normalised. Placeholders are ignored. Used by the gateway's
 * leak check, so it is deliberately stricter than mask(): no word boundaries.
 */
export function findLeaks(text: string, map: EntityMap): Entity[] {
  const haystack = normKey(text.replace(/\[[A-Z]+_\d+\]/g, ' '));
  return map.entities.filter(
    (e) =>
      e.enabled &&
      [e.value, ...e.variants].some((t) => normKey(t) !== '' && haystack.includes(normKey(t))),
  );
}
