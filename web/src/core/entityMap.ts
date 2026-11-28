// Builds and edits the per-document entity map (docs/SPEC.md step 3c). Pure.
import type { Hit } from './detectors';
import { findOccurrences, normDisplay, normKey } from './text';
import type { Entity, EntityMap, EntitySource, EntityType, ShieldLevel } from './types';

/** A span the on-device model extracted, already checked to occur in its chunk. */
export interface ModelHit {
  text: string;
  type: EntityType;
}

/** Types that are detected but left visible unless the user switches masking on. */
export const UNMASKED_BY_DEFAULT: readonly EntityType[] = ['DATE', 'MONEY'];

const PARTICLES = new Set([
  'al',
  'el',
  'bin',
  'binti',
  'bint',
  'ibn',
  'van',
  'von',
  'der',
  'den',
  'de',
  'del',
  'della',
  'da',
  'di',
  'du',
  'la',
  'le',
  'ní',
  'nic',
  'mac',
  'ó',
  'dos',
  'das',
  'ter',
  'ten',
]);

const TITLES = ['Mr.', 'Mr', 'Ms.', 'Ms', 'Mrs.', 'Mrs', 'Dr.', 'Dr'];

const ORG_SUFFIX = /,?\s+(?:FZ-LLC|LLC|L\.L\.C\.|Ltd\.?|Inc\.?|FZE)$/u;

/** Words that must never be masked on their own, because masking them would hide ordinary text. */
export const COMMON_WORDS = new Set(
  (
    'about above after again agent agreement also amount april august bank bell best bill black bond brook brooks ' +
    'brown bush case cash city clause clear client close cook cost court date dear deal december does down drake ' +
    'each east employee employer even every fair february field fine first ford fork free friday from front full ' +
    'gate gold good grace grant green hall hand hard hart have head heart here high hill holder hope house hunt ' +
    'into jack january john july june just keen king lake lamb land landlord lane last late lead lease light like ' +
    'little long lord love main march mark marsh mason mead mile miles mill miller monday month moon more moss ' +
    'must name near news next north notice november october only over page paid park part party payment ' +
    'people pike place pound power price rain read reed rent rich ride rose rowe sale salt same sand saturday ' +
    'september service shall short side sign silver small snow some south spring stand star state steel stone ' +
    'street sunday swan taylor tenant term terms than that their them then there these they this thursday tower ' +
    'trust tuesday under unit upon very wade walker walk wall ward ware water wednesday week well were west what ' +
    'when white will wise with wood work world year young'
  ).split(' '),
);

function isUsableVariant(v: string): boolean {
  const key = normKey(v);
  return (
    key.length >= 4 &&
    !COMMON_WORDS.has(key) &&
    !COMMON_WORDS.has(key.replace(/^(mr|ms|mrs|dr)\.?\s+/, ''))
  );
}

/** Blank out every occurrence of the full value so variants are only counted where they stand alone. */
function withoutValue(text: string, value: string): string {
  let out = text;
  for (const [s, e] of findOccurrences(text, value))
    out = out.slice(0, s) + ' '.repeat(e - s) + out.slice(e);
  return out;
}

function personVariants(value: string): string[] {
  const tokens = normDisplay(value).split(' ');
  if (tokens.length < 2) return [];
  let k = tokens.length - 1;
  while (k > 1 && PARTICLES.has((tokens[k - 1] ?? '').toLowerCase())) k--;
  const surname = tokens.slice(k).join(' ');
  const initial = `${[...(tokens[0] ?? '')][0] ?? ''}.`;
  return [...TITLES.map((t) => `${t} ${surname}`), surname, `${initial} ${surname}`];
}

function orgVariants(value: string): string[] {
  const short = normDisplay(value).replace(ORG_SUFFIX, '');
  return short !== normDisplay(value) ? [short] : [];
}

/** Variant forms of a value that occur on their own in the text and are safe to mask. */
export function variantsFor(text: string, value: string, type: EntityType): string[] {
  const candidates =
    type === 'PERSON' ? personVariants(value) : type === 'ORG' ? orgVariants(value) : [];
  const rest = withoutValue(text, value);
  return candidates.filter((v) => isUsableVariant(v) && findOccurrences(rest, v).length > 0);
}

interface Candidate {
  value: string;
  type: EntityType;
  source: EntitySource;
  checksumValid?: boolean;
}

/**
 * Merges detector and model hits into one entity per normalised value, adds safe variants, and
 * numbers placeholders per type in order of first appearance in the text. The result does not
 * depend on the order of the hits.
 */
export function buildEntityMap(
  docId: string,
  text: string,
  detectorHits: Hit[],
  modelHits: ModelHit[],
  shieldLevel: ShieldLevel,
): EntityMap {
  const byKey = new Map<string, Candidate>();
  const add = (c: Candidate) => {
    const key = normKey(c.value);
    if (key === '') return;
    const existing = byKey.get(key);
    // Detector types win over model types; otherwise the first type seen is kept.
    if (!existing || (existing.source === 'model' && c.source === 'detector')) {
      byKey.set(key, { ...c, value: normDisplay(c.value) });
    }
  };
  detectorHits.forEach((h) =>
    add({
      value: h.value,
      type: h.type,
      source: 'detector',
      ...(h.checksumValid !== undefined ? { checksumValid: h.checksumValid } : {}),
    }),
  );
  modelHits.forEach((h) => add({ value: h.text, type: h.type, source: 'model' }));

  const candidates = [...byKey.values()];
  const variants = new Map(candidates.map((c) => [c, variantsFor(text, c.value, c.type)]));

  // A variant shared by two entities, or equal to another entity's value, is ambiguous: drop it.
  const counts = new Map<string, number>();
  for (const list of variants.values())
    for (const v of list) counts.set(normKey(v), (counts.get(normKey(v)) ?? 0) + 1);
  for (const [c, list] of variants) {
    variants.set(
      c,
      list.filter((v) => counts.get(normKey(v)) === 1 && !byKey.has(normKey(v))),
    );
  }

  const firstAt = (c: Candidate) => {
    const positions = [c.value, ...(variants.get(c) ?? [])].flatMap((v) =>
      findOccurrences(text, v).map(([s]) => s),
    );
    return positions.length > 0 ? Math.min(...positions) : Number.POSITIVE_INFINITY;
  };
  const ordered = candidates
    .map((c) => ({ c, at: firstAt(c) }))
    .sort((a, b) => a.at - b.at || normKey(a.c.value).localeCompare(normKey(b.c.value)));

  const next = new Map<EntityType, number>();
  const entities: Entity[] = ordered.map(({ c }) => {
    const n = (next.get(c.type) ?? 0) + 1;
    next.set(c.type, n);
    const placeholder = `[${c.type}_${n}]`;
    return {
      id: `${c.type}_${n}`,
      type: c.type,
      placeholder,
      value: c.value,
      variants: variants.get(c) ?? [],
      source: c.source,
      enabled: !UNMASKED_BY_DEFAULT.includes(c.type),
      ...(c.checksumValid !== undefined ? { checksumValid: c.checksumValid } : {}),
    };
  });
  return { docId, entities, shieldLevel };
}

/** Returns a new map with the entity's enabled flag flipped; other entities are unchanged. */
export function toggleEntity(map: EntityMap, id: string): EntityMap {
  return {
    ...map,
    entities: map.entities.map((e) => (e.id === id ? { ...e, enabled: !e.enabled } : e)),
  };
}

/** Returns a new map with the value masked: enables an existing entity with that value, or adds a user entity. */
export function addUserEntity(map: EntityMap, value: string, type: EntityType): EntityMap {
  const key = normKey(value);
  if (key === '') return map;
  const existing = map.entities.find(
    (e) => normKey(e.value) === key || e.variants.some((v) => normKey(v) === key),
  );
  if (existing)
    return {
      ...map,
      entities: map.entities.map((e) => (e === existing ? { ...e, enabled: true } : e)),
    };
  const max = Math.max(
    0,
    ...map.entities
      .filter((e) => e.type === type)
      .map((e) => Number(/_(\d+)\]$/.exec(e.placeholder)?.[1] ?? 0)),
  );
  const n = max + 1;
  const entity: Entity = {
    id: `${type}_${n}`,
    type,
    placeholder: `[${type}_${n}]`,
    value: normDisplay(value),
    variants: [],
    source: 'user',
    enabled: true,
  };
  return { ...map, entities: [...map.entities, entity] };
}

/** Returns a new map without the entity; other placeholders keep their numbers. */
export function removeEntity(map: EntityMap, id: string): EntityMap {
  return { ...map, entities: map.entities.filter((e) => e.id !== id) };
}

/**
 * Returns `next` with every entity that `prev` already had (same type and value) keeping its
 * placeholder, and new entities numbered after the highest existing number of their type, in
 * order of appearance. Used after the missed-name safety net, so chips already shown during
 * masking never change their numbers.
 */
export function keepPlaceholders(prev: EntityMap, next: EntityMap): EntityMap {
  const old = new Map(prev.entities.map((e) => [`${e.type}|${normKey(e.value)}`, e]));
  const numberOf = (placeholder: string) => Number(/_(\d+)\]$/.exec(placeholder)?.[1] ?? 0);
  const top = new Map<EntityType, number>();
  for (const e of next.entities) {
    const kept = old.get(`${e.type}|${normKey(e.value)}`);
    if (kept) top.set(e.type, Math.max(top.get(e.type) ?? 0, numberOf(kept.placeholder)));
  }
  const entities = next.entities.map((e) => {
    const kept = old.get(`${e.type}|${normKey(e.value)}`);
    if (kept) return { ...e, id: kept.id, placeholder: kept.placeholder };
    const n = (top.get(e.type) ?? 0) + 1;
    top.set(e.type, n);
    return { ...e, id: `${e.type}_${n}`, placeholder: `[${e.type}_${n}]` };
  });
  return { ...next, entities };
}

/** Masks each value as PERSON: re-enables an unmasked entity, or adds a user entity. */
export function maskAsNames(map: EntityMap, names: readonly string[]): EntityMap {
  return names.reduce((m, n) => addUserEntity(m, n, 'PERSON'), map);
}

/** The names that are not an entity the person unmasked (those are already counted from the map). */
export function notUnmaskedEntities(names: readonly string[], map: EntityMap): string[] {
  const unmasked = new Set(
    map.entities.filter((e) => !e.enabled).flatMap((e) => [e.value, ...e.variants].map(normKey)),
  );
  return names.filter((n) => !unmasked.has(normKey(n)));
}
