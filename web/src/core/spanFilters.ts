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
  | 'duration'
  | 'time'
  | 'clause reference'
  | 'label'
  | 'common word'
  | 'too short';

export const ROLE_WORDS = new Set(
  (
    'landlord|tenant|tenants|employer|employee|employees|client|clients|contractor|contractors|consultant|' +
    'freelancer|company|agent|managing agent|letting agent|property manager|member|members|cooperative|licensee|' +
    'licensor|lessor|lessee|buyer|seller|supplier|customer|party|parties|owner|occupier|guarantor|witness|' +
    'recipient|provider'
  ).split('|'),
);

export const DEFINED_TERMS = new Set(
  (
    'agreement|lease|contract|premises|property|services|deliverables|project|workspace|report|schedule|' +
    'inventory|term|initial term|fixed term|summary|notice|notices|deposit|security deposit|rent|fee|fees|' +
    'confidential information'
  ).split('|'),
);

export const PLACES = new Set([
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
export const TITLE_WORDS = new Set(
  (
    'senior junior lead chief head deputy assistant associate principal of the and for director manager officer ' +
    'analyst engineer designer coordinator secretary partner executive president vice ceo cfo coo cto hr people ' +
    'insights data operations production engineering leasing business project sales marketing finance legal ' +
    'technical product member managing member staff'
  ).split(' '),
);
const TITLE_HEADS =
  /\b(director|manager|officer|analyst|engineer|designer|coordinator|secretary|partner|executive|president|ceo|cfo|coo|cto|head|lead)\b/;

const NUMBER_WORDS =
  'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen|fifteen|twenty|thirty|forty|fifty|sixty|ninety|hundred';
// "thirty days", "twelve (12) months", "24 months", "ten working days"
const DURATION = new RegExp(
  `^(?:\\d+|(?:${NUMBER_WORDS})(?:[- ](?:${NUMBER_WORDS}))*(?: and (?:${NUMBER_WORDS})(?:[- ](?:${NUMBER_WORDS}))*)?)(?:\\s*\\(\\d+\\))?\\s+(?:working\\s+|calendar\\s+|consecutive\\s+)?(?:days?|weeks?|months?|years?|hours?|minutes?|nights?)$`,
);
// "9:00 a.m.", "17.30", "9 am"
const TIME = /^\d{1,2}(?:[:.]\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?$/;
// "section 4", "clause 3.2", "Schedule 1", "Attachment A"
const CLAUSE_REF =
  /^(?:section|clause|schedule|article|paragraph|part|attachment|annex|appendix|exhibit)\s+[\da-z]{1,3}(?:\.\d+)*$/;
// A label without its value: "sort code", "passport number", "Emirates ID number", "account no."
const LABEL = /^(?:[\p{L}'’-]+\s+){0,3}(?:number|no\.?|code|reference|ref\.?|id)$/u;

/**
 * Returns why a model span must not be masked, or null when it may be. Apart from dates, amounts,
 * durations, times and clause references, never rejects a value that contains a digit and a letter
 * (an identifier) or an email-like string.
 */
export function rejectReason(span: string, type: EntityType): RejectReason | null {
  const key = normKey(span)
    .replace(/^the\s+/, '')
    .replace(/['’]s$/, '')
    .replace(/[,;:]+$/, '');
  if (key.replace(/[^\p{L}\p{N}]/gu, '').length < 3) return 'too short';
  const trimmed = span.trim();
  const covers = (hits: { start: number; end: number }[]) =>
    hits.some((h) => h.start === 0 && h.end === trimmed.length);
  if (covers(detectDates(trimmed))) return 'date';
  if (covers(detectMoney(trimmed))) return 'amount';
  if (DURATION.test(key)) return 'duration';
  if (TIME.test(key) && /[:.]|m$/.test(key)) return 'time';
  if (CLAUSE_REF.test(key)) return 'clause reference';
  if (LABEL.test(key)) return 'label';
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

// UK postcode, Irish Eircode, or US state and ZIP code.
const POSTCODE =
  /^(?:[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}|[A-Z]\d{2}\s?[A-Z\d]{4}|(?:[A-Z]{2}\s+)?\d{5}(?:-\d{4})?)$/i;

/** True for a city or country on its own, a postcode, or a city followed by a postcode ("Bristol BS98 2ZZ"). */
export function isPlaceOrPostcode(segment: string): boolean {
  const s = segment.trim();
  if (PLACES.has(normKey(s)) || POSTCODE.test(s)) return true;
  const m = /^([\p{L} .'’-]+?)\s+(\S+(?:\s\S+)?)$/u.exec(s);
  return m !== null && POSTCODE.test(m[2] ?? '') && /^\p{Lu}/u.test(m[1] ?? '');
}
