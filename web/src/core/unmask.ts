// Puts original values back in place of placeholders, for display on this device only. Pure.
import type { EntityMap, EntityType } from './types';

const TYPES: EntityType[] = [
  'PERSON',
  'ORG',
  'ADDRESS',
  'ID',
  'EMAIL',
  'PHONE',
  'ACCOUNT',
  'URL',
  'DATE',
  'MONEY',
];

// "[PERSON_1]", "[Person_1]", "[ PERSON 1 ]", or "PERSON_1" without brackets. Without brackets an
// underscore is required, so ordinary words such as "person 1" are left alone.
const PLACEHOLDER = new RegExp(
  `(\\[\\s*)?\\b(${TYPES.join('|')})([ _-]?)(\\d+)\\b(\\s*\\])?`,
  'giu',
);

/** Replaces every recognisable placeholder with its entity's canonical value; unknown ones are left as they are. */
export function unmask(text: string, map: EntityMap): string {
  const byPlaceholder = new Map(map.entities.map((e) => [e.placeholder, e.value]));
  return text.replace(
    PLACEHOLDER,
    (
      whole,
      open: string | undefined,
      type: string,
      sep: string,
      n: string,
      close: string | undefined,
    ) => {
      if (!open && !close && sep !== '_') return whole;
      const value = byPlaceholder.get(`[${type.toUpperCase()}_${Number(n)}]`);
      return value ?? whole;
    },
  );
}
