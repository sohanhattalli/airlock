// Rejects model spans the mask prompt already forbids, so they cannot be masked by mistake.
// Applied to on-device model output only; detectors are not filtered. Pure.
import { detectDates, detectMoney } from './detectors';
import { COMMON_WORDS } from './entityMap';
import { normKey } from './text';
import type { EntityType } from './types';

export type RejectReason =
  | 'role word'
  | 'defined term'
  | 'place on its own'
  | 'job title'
  | 'date'
  | 'amount'
  | 'common word'
  | 'too short';

const ROLE_WORDS = new Set(
  (
    'landlord|tenant|tenants|employer|employee|employees|client|clients|contractor|contractors|consultant|' +
    'freelancer|company|agent|managing agent|letting agent|property manager|member|members|cooperative|licensee|' +
    'licensor|lessor|lessee|buyer|seller|supplier|customer|party|parties|owner|occupier|guarantor|witness|' +
    'recipient|provider'
  ).split('|'),
);

const DEFINED_TERMS = new Set(
  (
    'agreement|lease|contract|premises|property|services|deliverables|project|workspace|report|schedule|' +
    'inventory|term|initial term|fixed term|summary|notice|notices|deposit|security deposit|rent|fee|fees|' +
    'confidential information'
  ).split('|'),
);

const PLACES = new Set([
  'dubai',
  'abu dhabi',
  'sharjah',
  'united arab emirates',
  'uae',
  'washington',
  'washington, dc',
  'dc',
  'district of columbia',
  'austin',
  'texas',
  'tx',
  'travis county',
  'travis county, texas',
  'united states',
  'usa',
  'us',
  'america',
  'new york',
  'london',
  'leeds',
  'bristol',
  'norwich',
  'southampton',
  'winchester',
  'manchester',
  'birmingham',
  'england',
  'wales',
  'england and wales',
  'scotland',
  'united kingdom',
  'uk',
  'great britain',
  'britain',
  'dublin',
  'galway',
  'cork',
  'ireland',
  'republic of ireland',
]);

// Words that only ever make up a job title. "Head of People" and "Engineering Manager" are made only
// of these; "Kestrel Recruitment Partners Ltd" is not, because "kestrel" is not in the list.
const TITLE_WORDS = new Set(
  (
    'senior junior lead chief head deputy assistant associate principal of the and for director manager officer ' +
    'analyst engineer designer coordinator secretary partner executive president vice ceo cfo coo cto hr people ' +
    'insights data operations production engineering leasing business project sales marketing finance legal ' +
    'technical product member managing member staff'
  ).split(' '),
);
const TITLE_HEADS =
  /\b(director|manager|officer|analyst|engineer|designer|coordinator|secretary|partner|executive|president|ceo|cfo|coo|cto|head|lead)\b/;

/**
 * Returns why a model span must not be masked, or null when it may be. Never rejects a value that
 * contains a digit and a letter (an identifier) or an email-like string.
 */
export function rejectReason(span: string, type: EntityType): RejectReason | null {
  const key = normKey(span)
    .replace(/^the\s+/, '')
    .replace(/[.,;:]+$/, '');
  if (key.replace(/[^\p{L}\p{N}]/gu, '').length < 3) return 'too short';
  const trimmed = span.trim();
  const covers = (hits: { start: number; end: number }[]) =>
    hits.some((h) => h.start === 0 && h.end === trimmed.length);
  if (covers(detectDates(trimmed))) return 'date';
  if (covers(detectMoney(trimmed))) return 'amount';
  if (/\d/.test(key) && /\p{L}/u.test(key)) return null;
  if (key.includes('@')) return null;
  if (ROLE_WORDS.has(key)) return 'role word';
  if (DEFINED_TERMS.has(key)) return 'defined term';
  if (PLACES.has(key)) return 'place on its own';
  if (COMMON_WORDS.has(key)) return 'common word';
  if (type !== 'ADDRESS') {
    const words = key.split(/\s+/);
    if (words.every((w) => TITLE_WORDS.has(w)) && TITLE_HEADS.test(key)) return 'job title';
  }
  return null;
}
