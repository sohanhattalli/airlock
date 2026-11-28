// Missed-name safety net, deterministic half: capitalised word sequences that might be a person's
// name and are not masked yet. The on-device model then confirms or rejects each one. Pure.
import { COMMON_WORDS } from './entityMap';
import { findMatches } from './mask';
import { sentenceAround } from './sentences';
import { DEFINED_TERMS, PLACES, ROLE_WORDS, TITLE_WORDS } from './spanFilters';
import type { EntityMap } from './types';

const MONTHS_AND_DAYS = new Set(
  'january february march april may june july august september october november december monday tuesday wednesday thursday friday saturday sunday'.split(
    ' ',
  ),
);

// Words that, anywhere in the sequence, mark an organisation, legal phrase or document part.
const ANYWHERE = new Set(
  (
    'ltd limited llc inc incorporated plc pjsc fze corp corporation cooperative bank union ' +
    'agreement contract lease schedule section clause article attachment annex appendix exhibit ' +
    'premises deposit rent notice notices fees fee payment deliverables report inventory summary definitions ' +
    'background general signed witnessed social security passport licence license driver driving national ' +
    'insurance emirates iban sort email telephone phone mobile fax website portfolio law governing ' +
    'confidential confidentiality intellectual independent termination renewal protection health safety ' +
    'pension holiday holidays expenses dear sincerely regards'
  ).split(' '),
);

// Words that, as the last word, mark an organisation or address ("Kestrel Recruitment Partners",
// "Willow Bend Lane"). As a first word they can be a family name ("Park Ji-woo").
const LAST_WORD = new Set(
  (
    'company co services partners partnership holdings group studios works logistics engineering analytics ' +
    'payroll recruitment management lettings verify trust fund association council authority department ' +
    'ministry agency street st road rd lane ln avenue ave way court ct close row tower centre center estate ' +
    'yard quay rise mews drive terrace district gardens arches suite unit flat apartment apt office villa ' +
    'building floor level block house park square place gate hill bend granary county state province ' +
    'city town village region republic kingdom emirates'
  ).split(' '),
);

// Lowercase particles inside a name: "Ahmad Faizal bin Rahman", "Ingrid van der Berg-Holm".
const PARTICLES =
  'bin|binti|bint|ibn|van|von|der|den|de|del|della|da|di|du|la|le|al|el|ter|ten|ní|nic|mac|dos|das';

// Sentence-initial or connecting words that are capitalised only by position.
const LEADING = new Set(
  'the this that these those each every either neither any all no on in at by for from to of if as an a and or but when where while upon under after before during it its our your their his her we you they i dear'.split(
    ' ',
  ),
);

// A capitalised word with at least one lowercase letter (so not ALL CAPS), allowing hyphens and
// apostrophes ("Pryce-Jones", "O'Donoghue", "Ji-woo"), or an initial ("J.").
const WORD = "\\p{Lu}[\\p{L}'’\\-]*\\p{Ll}[\\p{L}'’\\-]*|\\p{Lu}\\.";
// Words are separated by one space or tab, never a line break: "Exceptions\nThese" is a heading
// followed by a sentence, not a name.
const SEQUENCE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${WORD})(?:[ \\t](?:(?:${PARTICLES})[ \\t])*(?:${WORD})){1,4}(?![\\p{L}\\p{N}])`,
  'gu',
);

const bare = (w: string) =>
  w
    .toLowerCase()
    .replace(/['’]s$/, '')
    .replace(/\.$/, '');
const isParticle = (w: string) => new RegExp(`^(?:${PARTICLES})$`).test(w);

function excluded(words: string[]): boolean {
  const caps = words.filter((w) => !isParticle(w)).map(bare);
  const last = caps[caps.length - 1] ?? '';
  if (
    caps.some(
      (w) => ANYWHERE.has(w) || ROLE_WORDS.has(w) || DEFINED_TERMS.has(w) || MONTHS_AND_DAYS.has(w),
    )
  )
    return true;
  if (LAST_WORD.has(last)) return true;
  if (PLACES.has(caps.join(' ')) || caps.every((w) => PLACES.has(w))) return true;
  // Only common or job-title words ("Head of People", "Good Repair"): not a name.
  return caps.every((w) => COMMON_WORDS.has(w) || TITLE_WORDS.has(w) || NOT_NAME_COMMON.has(w));
}

// Further everyday capitalised words seen in contracts that COMMON_WORDS does not list.
const NOT_NAME_COMMON = new Set(
  'initial fixed business data senior engineering manager managing project consultant member members bench open studio weekend key details first day steps orientation'.split(
    ' ',
  ),
);

export interface NameCandidate {
  /** The exact text, as it appears in the document. */
  text: string;
  /** The sentence it first appears in, for context on the device and on the Shield screen. */
  sentence: string;
}

/**
 * Sequences of 2 to 4 capitalised words on one line (hyphens, apostrophes, initials and lowercase particles
 * such as "bin" or "van der" allowed) that overlap no masked value, after dropping leading
 * position-capitalised words. Excluded: any role word, defined term, month or day, or organisation
 * or legal keyword; an organisation or address keyword as the last word; a place; and sequences
 * made only of common or job-title words. One candidate per distinct text, in document order.
 */
export function findNameCandidates(text: string, map: EntityMap): NameCandidate[] {
  const src = text.normalize('NFC');
  const masked = findMatches(src, map).map((m) => [m.start, m.end] as const);
  const out = new Map<string, NameCandidate>();
  for (const m of src.matchAll(SEQUENCE)) {
    let words = m[0].split(/[ \t]/);
    let start = m.index;
    while (words.length > 0 && LEADING.has((words[0] ?? '').toLowerCase())) {
      start += (words[0] ?? '').length + 1;
      words = words.slice(1);
    }
    const capitalised = words.filter((w) => !isParticle(w)).length;
    if (capitalised < 2 || capitalised > 4 || isParticle(words[0] ?? '')) continue;
    if (excluded(words)) continue;
    const candidate = words.join(' ');
    const end = start + candidate.length;
    if (masked.some(([s, e]) => start < e && s < end)) continue;
    if (!out.has(candidate)) {
      const [s, e] = sentenceAround(src, start, end);
      out.set(candidate, { text: candidate, sentence: src.slice(s, e).trim() });
    }
  }
  return [...out.values()];
}

/**
 * Name-like sequences the current masking leaves visible in the text: what would reach the cloud
 * as written. Values the person unmasked count as visible. In a Basic shield no model has checked
 * them, so the screens ask before sending any of them.
 */
export function namesLeftVisible(text: string, map: EntityMap): string[] {
  return findNameCandidates(text, map).map((c) => c.text);
}
