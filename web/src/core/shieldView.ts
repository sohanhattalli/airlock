// What the Shield and Results screens need to draw the document: segments, previews and edits.
// Pure. Nothing here calls a model or leaves the device.
import { detect } from './detectors';
import type { ModelHit } from './entityMap';
import { buildEntityMap } from './entityMap';
import { findMatches } from './mask';
import type { NameCandidate } from './nameCandidates';
import { findOccurrences } from './text';
import type { Entity, EntityMap, EntityType } from './types';

export type Segment =
  | { kind: 'text'; text: string; start: number }
  | { kind: 'entity'; text: string; start: number; entity: Entity }
  | { kind: 'possible'; text: string; start: number; candidate: NameCandidate };

/**
 * Splits text into plain runs, entity values (enabled or not, so an unmasked value can be masked
 * again) and possible names. Joining every segment's text gives back the NFC text exactly; segments
 * never overlap, and an entity match always wins over a possible name.
 */
export function segmentText(
  text: string,
  map: EntityMap,
  possible: readonly NameCandidate[] = [],
): Segment[] {
  const src = text.normalize('NFC');
  const all: EntityMap = { ...map, entities: map.entities.map((e) => ({ ...e, enabled: true })) };
  const byId = new Map(map.entities.map((e) => [e.id, e]));
  const marks: { start: number; end: number; seg: Segment }[] = findMatches(src, all).map((m) => ({
    start: m.start,
    end: m.end,
    seg: {
      kind: 'entity',
      text: src.slice(m.start, m.end),
      start: m.start,
      entity: byId.get(m.entity.id) ?? m.entity,
    },
  }));
  for (const c of possible) {
    for (const [s, e] of findOccurrences(src, c.text)) {
      if (marks.some((m) => s < m.end && m.start < e)) continue;
      marks.push({
        start: s,
        end: e,
        seg: { kind: 'possible', text: src.slice(s, e), start: s, candidate: c },
      });
    }
  }
  marks.sort((a, b) => a.start - b.start);
  const out: Segment[] = [];
  let last = 0;
  for (const m of marks) {
    if (m.start < last) continue;
    if (m.start > last) out.push({ kind: 'text', text: src.slice(last, m.start), start: last });
    out.push(m.seg);
    last = m.end;
  }
  if (last < src.length) out.push({ kind: 'text', text: src.slice(last), start: last });
  return out;
}

/**
 * The entity map as it stands while masking is still running: detectors over the whole text plus
 * the model hits of the sections finished so far. Placeholders are numbered as buildEntityMap does,
 * so they usually match the final map; the safety net may still add names at the end.
 */
export function previewMap(
  text: string,
  docId: string,
  finished: readonly { hits: readonly ModelHit[] }[],
): EntityMap {
  const src = text.normalize('NFC');
  return buildEntityMap(
    docId,
    src,
    detect(src),
    finished.flatMap((c) => [...c.hits]),
    'basic',
  );
}

/**
 * Returns a new map where the entity has the new type and the next free placeholder of that type.
 * Other entities keep their placeholders. Unknown ids and same-type changes return the map as is.
 */
export function changeEntityType(map: EntityMap, id: string, type: EntityType): EntityMap {
  const target = map.entities.find((e) => e.id === id);
  if (!target || target.type === type) return map;
  const max = Math.max(
    0,
    ...map.entities
      .filter((e) => e.type === type)
      .map((e) => Number(/_(\d+)\]$/.exec(e.placeholder)?.[1] ?? 0)),
  );
  const n = max + 1;
  return {
    ...map,
    entities: map.entities.map((e) =>
      e.id === id ? { ...e, type, id: `${type}_${n}`, placeholder: `[${type}_${n}]` } : e,
    ),
  };
}

/** Returns a new map with every entity of the given types masked (enabled) or left visible. */
export function setTypesMasked(
  map: EntityMap,
  types: readonly EntityType[],
  masked: boolean,
): EntityMap {
  return {
    ...map,
    entities: map.entities.map((e) => (types.includes(e.type) ? { ...e, enabled: masked } : e)),
  };
}

/**
 * How many details stay on this device: the entities masked right now (enabled), every type
 * counted once. The one definition: the Shield panel, the airlock dialog and the receipt all use it.
 */
export function detailsKeptOnDevice(map: EntityMap): number {
  return map.entities.filter((e) => e.enabled).length;
}
