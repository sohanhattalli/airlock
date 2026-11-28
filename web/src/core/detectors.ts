// Deterministic detectors (docs/SPEC.md step 3a). Pure TypeScript.
import type { EntityType } from './types';

export interface Hit {
  value: string;
  type: EntityType;
  start: number;
  end: number;
  /** IBAN hits only: whether the mod-97 check passed. Reported in the lab; masking ignores it. */
  checksumValid?: boolean;
}

const NOT_ALNUM_BEFORE = '(?<![\\p{L}\\p{N}])';
const NOT_ALNUM_AFTER = '(?![\\p{L}\\p{N}])';

function collect(
  text: string,
  re: RegExp,
  type: EntityType,
  accept: (v: string) => boolean = () => true,
): Hit[] {
  const out: Hit[] = [];
  for (const m of text.matchAll(re)) {
    const value = m[0];
    if (accept(value)) out.push({ value, type, start: m.index, end: m.index + value.length });
  }
  return out;
}

function digits(s: string): string {
  return s.replace(/\D/g, '');
}

// ---------- EMAIL ----------

const EMAIL = new RegExp(
  `(?<![\\p{L}\\p{N}._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\\.[A-Za-z]{2,}${NOT_ALNUM_AFTER}`,
  'gu',
);

/** Finds email addresses. */
export function detectEmails(text: string): Hit[] {
  return collect(text, EMAIL, 'EMAIL');
}

// ---------- PHONE ----------

// Starts at +, 00, ( or a digit not glued to a word or code (such as "BBL-0000"), ends on a digit.
const PHONE = new RegExp(
  `(?<![\\p{L}\\p{N}+]|[\\p{L}\\p{N}][-./])(?:\\+|\\()?\\d[\\d \\t().-]{5,}\\d${NOT_ALNUM_AFTER}`,
  'gu',
);
const DATE_LIKE = /^(?:\d{4}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}[./-]\d{1,2}[./-]\d{2,4})$/;

/** Finds phone numbers with 8 to 15 digits; never a date or an amount with thousands separators. */
export function detectPhones(text: string): Hit[] {
  return collect(text, PHONE, 'PHONE', (v) => {
    const n = digits(v).length;
    return (
      n >= 8 &&
      n <= 15 &&
      !DATE_LIKE.test(v) &&
      (v.match(/\(/g)?.length ?? 0) === (v.match(/\)/g)?.length ?? 0)
    );
  });
}

// ---------- ACCOUNT: IBAN ----------

const IBAN = new RegExp(
  `${NOT_ALNUM_BEFORE}[A-Z]{2}\\d{2}(?: ?[A-Z0-9]){11,30}${NOT_ALNUM_AFTER}`,
  'gu',
);

/** True when the IBAN (spaces allowed) passes the ISO 13616 mod-97 check. */
export function ibanChecksumValid(iban: string): boolean {
  const compact = iban.replace(/ /g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(compact)) return false;
  const rearranged = compact.slice(4) + compact.slice(0, 4);
  let remainder = 0;
  for (const ch of rearranged) {
    const code = ch >= 'A' && ch <= 'Z' ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of code) remainder = (remainder * 10 + Number(d)) % 97;
  }
  return remainder === 1;
}

/**
 * Finds every IBAN-shaped string (two letters, two digits, 11 to 30 letters or digits, single
 * spaces allowed), whether or not the mod-97 check passes: a mistyped IBAN still identifies
 * someone. The check result is recorded on the hit.
 */
export function detectIbans(text: string): Hit[] {
  return collect(text, IBAN, 'ACCOUNT').map((h) => ({
    ...h,
    checksumValid: ibanChecksumValid(h.value),
  }));
}

// ---------- ACCOUNT: UK sort code ----------

const SORT_CODE_WORDS = /sort\s*code/giu;
const SORT_CODE = /(?<![\p{N}-])\d{2}-\d{2}-\d{2}(?![\p{N}-])/gu;

/** Finds an NN-NN-NN sort code that starts within 20 characters after the words "sort code" (any case). */
export function detectSortCodes(text: string): Hit[] {
  const out: Hit[] = [];
  for (const w of text.matchAll(SORT_CODE_WORDS)) {
    const from = w.index + w[0].length;
    for (const m of text.slice(from, from + 20 + 8).matchAll(SORT_CODE)) {
      if (m.index > 20) break;
      out.push({
        value: m[0],
        type: 'ACCOUNT',
        start: from + m.index,
        end: from + m.index + m[0].length,
      });
      break;
    }
  }
  return out;
}

// ---------- ACCOUNT: payment card ----------

const CARD = /(?<![\p{N}-])\d(?:[ -]?\d){12,18}(?![\p{N}-])/gu;

/** True when the digits pass the Luhn check. */
export function luhnValid(number: string): boolean {
  const d = digits(number);
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return d.length > 0 && sum % 10 === 0;
}

/** Finds 13 to 19 digit card numbers (spaces or dashes allowed) that pass the Luhn check. */
export function detectCards(text: string): Hit[] {
  return collect(text, CARD, 'ACCOUNT', (v) => {
    const n = digits(v).length;
    return n >= 13 && n <= 19 && luhnValid(v);
  });
}

// ---------- ID ----------

const EMIRATES_ID = /(?<!\d)784[- ]?\d{4}[- ]?\d{7}[- ]?\d(?!\d)/g;

/** Finds Emirates ID numbers (784-YYYY-NNNNNNN-N). */
export function detectEmiratesIds(text: string): Hit[] {
  return collect(text, EMIRATES_ID, 'ID');
}

const SSN = /(?<![\p{N}-])\d{3}-\d{2}-\d{4}(?![\p{N}-])/gu;

/** Finds US Social Security numbers in NNN-NN-NNNN form. */
export function detectSsns(text: string): Hit[] {
  return collect(text, SSN, 'ID');
}

const PASSPORT_WORD = /passport/giu;
const PASSPORT_NUMBER = new RegExp(
  `${NOT_ALNUM_BEFORE}(?=[A-Z0-9]*\\d)[A-Z0-9]{6,9}${NOT_ALNUM_AFTER}`,
  'gu',
);

/** Finds a 6 to 9 character passport number that starts within 20 characters after the word "passport". */
export function detectPassports(text: string): Hit[] {
  const out: Hit[] = [];
  for (const w of text.matchAll(PASSPORT_WORD)) {
    const from = w.index + w[0].length;
    const window = text.slice(from, from + 20 + 9);
    PASSPORT_NUMBER.lastIndex = 0;
    for (const m of window.matchAll(PASSPORT_NUMBER)) {
      if (m.index > 20) break;
      out.push({
        value: m[0],
        type: 'ID',
        start: from + m.index,
        end: from + m.index + m[0].length,
      });
      break;
    }
  }
  return out;
}

const LICENCE_WORDS =
  /licen[cs]e\s+(?:number|no\.?)|driver['’]s\s+licen[cs]e|(?:company|registration|VAT|tax|TRN|identification)\s+(?:number|no\.?)|(?:employee|staff)\s+(?:id\b|number|no\.?)/giu;
// An ID-like token: 5 to 24 letters, digits or dashes, at least one digit, starting and ending alphanumeric.
const LICENCE_NUMBER =
  /(?<![\p{L}\p{N}-])(?=[A-Za-z0-9-]*\d)[A-Za-z0-9][A-Za-z0-9-]{3,22}[A-Za-z0-9](?![\p{L}\p{N}-])/gu;

/**
 * Finds an ID-like token that starts within 20 characters after "licence number", "license
 * number", "driver's licence", "driver's license", "company number", "registration number",
 * "VAT number", "tax number" or "TRN number" (any case; "no." for "number"). Each token is
 * reported once.
 */
export function detectLicences(text: string): Hit[] {
  const out = new Map<number, Hit>();
  for (const w of text.matchAll(LICENCE_WORDS)) {
    const from = w.index + w[0].length;
    for (const m of text.slice(from, from + 20 + 24).matchAll(LICENCE_NUMBER)) {
      if (m.index > 20) break;
      const start = from + m.index;
      out.set(start, { value: m[0], type: 'ID', start, end: start + m[0].length });
      break;
    }
  }
  return [...out.values()];
}

// UK National Insurance number: two letters, three pairs of digits, a letter A to D ("QQ 12 34 56 C").
const NATIONAL_INSURANCE = new RegExp(
  `${NOT_ALNUM_BEFORE}[A-Z]{2} ?\\d{2} ?\\d{2} ?\\d{2} ?[A-D]${NOT_ALNUM_AFTER}`,
  'gu',
);

/** Finds UK National Insurance numbers ("QQ 12 34 56 C", "AB123456C"), typed ID. */
export function detectNationalInsurance(text: string): Hit[] {
  return collect(text, NATIONAL_INSURANCE, 'ID');
}

// Indian GSTIN: state code (2 digits), the holder's PAN, an entity digit, "Z", a check character.
const GSTIN = new RegExp(
  `${NOT_ALNUM_BEFORE}\\d{2}[A-Z]{5}\\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]${NOT_ALNUM_AFTER}`,
  'gu',
);

/** Finds Indian GST identification numbers ("07AAAAA0000A1Z5"), typed ID. */
export function detectGstins(text: string): Hit[] {
  return collect(text, GSTIN, 'ID');
}

// Indian PAN: five letters (the fourth is the holder type: person, company, firm and so on),
// four digits, one letter.
const PAN = new RegExp(
  `${NOT_ALNUM_BEFORE}[A-Z]{3}[ABCFGHJLPT][A-Z]\\d{4}[A-Z]${NOT_ALNUM_AFTER}`,
  'gu',
);

/** Finds Indian Permanent Account Numbers ("ABCPR0000K") whose fourth letter is a valid holder type, typed ID. */
export function detectPans(text: string): Hit[] {
  return collect(text, PAN, 'ID');
}

const LONG_DIGITS = /(?<!\d)\d{8,}(?!\d)/g;

/** Finds any run of 8 or more consecutive digits. */
export function detectLongDigitRuns(text: string): Hit[] {
  return collect(text, LONG_DIGITS, 'ID');
}

// ---------- URL ----------

const URL_RE = /(?<![\p{L}\p{N}@./])(?:https?:\/\/|www\.)[^\s<>"'`]+/giu;

/** Finds http, https and www addresses, without trailing punctuation. */
export function detectUrls(text: string): Hit[] {
  const out: Hit[] = [];
  for (const m of text.matchAll(URL_RE)) {
    const value = m[0].replace(/[.,;:!?)\]}]+$/, '');
    if (/^(?:https?:\/\/|www\.)[^.]+\.[^.]/i.test(value)) {
      out.push({ value, type: 'URL', start: m.index, end: m.index + value.length });
    }
  }
  return out;
}

// ---------- ORG ----------

const LEGAL_SUFFIX =
  'Co\\.?(?!-)|L\\.L\\.C\\.|LLC|Ltd\\.?|LTD\\.?|Limited|LIMITED|PJSC|PSC|Inc\\.?|INC\\.?|Corp\\.?|CORP\\.?|plc|PLC|FZ-LLC|FZE|GmbH|GMBH|SA|AG|LLP';
// A capitalised word (any case after the first letter, so headings in capitals count), or "&".
const ORG_WORD = "\\p{Lu}[\\p{L}\\p{N}'’.\\-]*|&";
// Words are separated by spaces or tabs only, so a name never runs across a line break.
const ORG_BY_SUFFIX = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:(?:${ORG_WORD})[ \\t]+(?:of[ \\t]+)?){1,5}(?:${LEGAL_SUFFIX})(?![\\p{L}\\p{N}])`,
  'gu',
);
const ORG_WITH_BANK = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:(?:${ORG_WORD})[ \\t]+(?:of[ \\t]+)?){0,5}Bank(?:[ \\t]+(?:of[ \\t]+)?(?:${ORG_WORD})){0,5}(?![\\p{L}\\p{N}])`,
  'gu',
);
// Position-capitalised words that may open a match but are not part of a name.
const ORG_LEADING =
  /^(?:(?:The|This|That|These|Each|Every|Any|All|No|On|In|At|By|For|From|To|Of|If|As|An|A|And|Or|But|SIGNED|Signed|Between|And)[ \t]+)+/u;

function orgHits(text: string, re: RegExp, accept: (value: string) => boolean): Hit[] {
  const out: Hit[] = [];
  for (const m of text.matchAll(re)) {
    const lead = ORG_LEADING.exec(m[0])?.[0] ?? '';
    let value = m[0].slice(lead.length).replace(/[ \t]+$/, '');
    // "Ltd. No fee is payable": the full stop ends the sentence, not the name.
    const after = text.slice(m.index + m[0].length);
    if (value.endsWith('.') && /^[ \t]+\p{Lu}/u.test(after)) value = value.slice(0, -1);
    if (!accept(value)) continue;
    const start = m.index + lead.length;
    out.push({ value, type: 'ORG', start, end: start + value.length });
  }
  return out;
}

// Role words that cannot by themselves make an organisation's name ("the Company Ltd").
const ORG_ROLE_WORDS = new Set([
  'company',
  'client',
  'landlord',
  'tenant',
  'employer',
  'employee',
  'agent',
  'party',
  'contractor',
  'consultant',
  'freelancer',
  'cooperative',
  '&',
]);
const hasNameWord = (v: string, suffix: RegExp) =>
  v
    .split(/[ \t]+/)
    .filter((w) => !suffix.test(w) && w !== 'of')
    .some((w) => !ORG_ROLE_WORDS.has(w.toLowerCase()));

/**
 * Finds organisation names: 1 to 5 capitalised words (allowing "&" and "of") followed by a legal
 * suffix such as LLC, Ltd, PJSC, Inc, plc, FZE, GmbH or "Co." ("Co-op" is not a suffix); or a capitalised sequence of 2 to 6 words
 * containing "Bank". Never crosses a line break.
 */
export function detectOrganisations(text: string): Hit[] {
  const suffix = new RegExp(`^(?:${LEGAL_SUFFIX})$`, 'u');
  const bySuffix = orgHits(
    text,
    ORG_BY_SUFFIX,
    (v) => v.split(/[ \t]+/).length >= 2 && hasNameWord(v, suffix),
  );
  const byBank = orgHits(text, ORG_WITH_BANK, (v) => {
    const words = v.split(/[ \t]+/);
    return (
      words.length >= 2 &&
      words.length <= 6 &&
      !/^Bank[ \t]+Holidays?$/.test(v) &&
      hasNameWord(v, /^Bank$/)
    );
  });
  return [...bySuffix, ...byBank];
}

// ---------- DATE and MONEY (detected, not masked by default) ----------

const MONTH =
  '(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\\.?';
const DATE = new RegExp(
  [
    `${NOT_ALNUM_BEFORE}\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH},?\\s+\\d{4}${NOT_ALNUM_AFTER}`,
    `${NOT_ALNUM_BEFORE}${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}${NOT_ALNUM_AFTER}`,
    `${NOT_ALNUM_BEFORE}\\d{4}-\\d{2}-\\d{2}${NOT_ALNUM_AFTER}`,
    `(?<![\\p{L}\\p{N}./-])\\d{1,2}[/.]\\d{1,2}[/.]\\d{2,4}(?![\\p{L}\\p{N}]|[./-]\\d)`,
  ].join('|'),
  'gu',
);

/** Finds written and numeric dates. */
export function detectDates(text: string): Hit[] {
  return collect(text, DATE, 'DATE');
}

const AMOUNT = '\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?';
const MONEY = new RegExp(
  [
    `(?:${NOT_ALNUM_BEFORE}(?:AED|USD|EUR|GBP|US\\$)|\\$|€|£)\\s?(?:${AMOUNT})${NOT_ALNUM_AFTER}`,
    `${NOT_ALNUM_BEFORE}(?:${AMOUNT})\\s?(?:AED|USD|EUR|GBP|dirhams|dollars|euros|pounds)${NOT_ALNUM_AFTER}`,
  ].join('|'),
  'gu',
);

/** Finds amounts with a currency code, symbol or name. */
export function detectMoney(text: string): Hit[] {
  return collect(text, MONEY, 'MONEY');
}

// ---------- combine ----------

// ---------- ADDRESS ----------
// Pattern based, so addresses are masked even without the on-device model (Basic shield).

const CAP_WORD = "\\p{Lu}[\\p{L}'’\\-]*";
// "Villa 17", "Office 1204", "Flat 2", "Apartment 3B", "Unit 14", "Suite 600", "Building 7".
const UNIT_START =
  '(?:Villa|Office|Flat|Apartment|Apt\\.|Unit|Suite|Building|Bldg\\.|Shop|Plot)\\s+(?:No\\.\\s*)?[A-Z]?\\d+[A-Z]?(?:-\\d+)?';
const PO_BOX = 'P\\.?\\s?O\\.?\\s?Box\\s+\\d+';
const STREET_TYPES =
  'Street|Road|Avenue|Lane|Way|Drive|Boulevard|Close|Court|Terrace|Quay|Rise|Place|Square|Crescent|Gardens|Row|Parade|Walk|Highway|Mews|Grove|Yard';
// "44 Palm Shade Road", "2207 Larkspur Court NW", "9 Canalside Quay".
const NUMBERED_STREET = `\\d+[A-Z]?\\s+(?:${CAP_WORD}\\s+){1,4}(?:${STREET_TYPES})(?:\\s+(?:NW|NE|SW|SE))?`;
// "Street 4B", "Road 12".
const STREET_NUMBER = '(?:Street|Road)\\s+\\d+[A-Z]?';
// "Al Moosa Tower 2", "Lantern Tower".
const TOWER = `(?:${CAP_WORD}\\s+){1,3}Tower(?:\\s+\\d+)?`;
const ADDRESS_START = new RegExp(
  `${NOT_ALNUM_BEFORE}(?:${UNIT_START}|${PO_BOX}|${NUMBERED_STREET}|${STREET_NUMBER}|${TOWER})${NOT_ALNUM_AFTER}`,
  'gu',
);
// One more comma-separated piece of the address: capitalised words or numbers ("Al Barsha 2",
// "Dubai", "UAE", "Dublin D99 X1Y2"), ending where the address does (punctuation, a bracket, a
// line break or the end). A piece followed by ":" ("Email:") is not part of it.
const ADDRESS_PIECE = new RegExp(
  `,[ \\t]+((?:\\p{Lu}|\\d)[\\p{L}\\p{N}'’\\-]*(?:[ \\t]+(?:(?:\\p{Lu}|\\d)[\\p{L}\\p{N}'’\\-]*|al|el|bin|de|of)){0,5})(?=[ \\t]*(?:[,.;()\\n"“”]|$))`,
  'uy',
);
const NOT_A_PIECE =
  /^(?:Emirates[ \t]+ID|PAN|GSTIN|GST|SSN|EIN|TRN|VAT|National[ \t]+(?:ID|Insurance)|Social[ \t]+Security|Email|E-mail|Tel|Telephone|Phone|Mobile|Fax|Attn|Attention|Website|Registered|Company|Trade|Licence|License|Passport|IBAN|Account|Represented|Signed|Dated)\b|\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\b/u;
const MAX_ADDRESS_PIECES = 6;

// Numbers that are never part of an address: a piece containing one ends the address, so
// "Dubai, UAE, Emirates ID 784-..." leaves the ID to its own detector.
const NOT_IN_ADDRESS: ((text: string) => Hit[])[] = [
  detectEmiratesIds,
  detectSsns,
  detectNationalInsurance,
  detectGstins,
  detectPans,
  detectIbans,
  detectCards,
  detectLongDigitRuns,
  detectPhones,
  detectEmails,
];

/**
 * Finds street addresses without any model: a unit ("Villa 17", "Office 1204", "Flat 2"), a PO
 * Box, a numbered street ("44 Palm Shade Road"), "Street 4B", or a named tower, joined with up to
 * six following comma-separated pieces made of capitalised words or numbers (area, city,
 * postcode, country). Stops at an email, phone, ID or other label, at a piece holding an ID,
 * account or phone number, at a date, or at lowercase text.
 */
export function detectAddresses(text: string): Hit[] {
  const blockers = NOT_IN_ADDRESS.flatMap((d) => d(text));
  const blocked = (s: number, e: number) => blockers.some((b) => s < b.end && b.start < e);
  const out: Hit[] = [];
  let lastEnd = -1;
  for (const m of text.matchAll(ADDRESS_START)) {
    if (m.index < lastEnd) continue; // already inside the previous address
    let end = m.index + m[0].length;
    for (let pieces = 0; pieces < MAX_ADDRESS_PIECES; pieces++) {
      ADDRESS_PIECE.lastIndex = end;
      const p = ADDRESS_PIECE.exec(text);
      if (!p || NOT_A_PIECE.test(p[1] ?? '') || blocked(p.index, p.index + p[0].length)) break;
      end = p.index + p[0].length;
    }
    const value = text.slice(m.index, end);
    out.push({ value, type: 'ADDRESS', start: m.index, end });
    lastEnd = end;
  }
  return out;
}

// On equal length, the more specific detector wins.
const DETECTORS: ((text: string) => Hit[])[] = [
  detectIbans,
  detectCards,
  detectSortCodes,
  detectEmiratesIds,
  detectSsns,
  detectPassports,
  detectLicences,
  detectNationalInsurance,
  detectGstins,
  detectPans,
  detectLongDigitRuns,
  detectEmails,
  detectUrls,
  detectPhones,
  detectOrganisations,
  detectAddresses,
  detectDates,
  detectMoney,
];

/** Runs every detector and resolves overlaps by keeping the longest match; results are in text order. */
export function detect(text: string): Hit[] {
  const all = DETECTORS.flatMap((d, priority) => d(text).map((h) => ({ h, priority })));
  all.sort(
    (a, b) =>
      b.h.end - b.h.start - (a.h.end - a.h.start) ||
      a.priority - b.priority ||
      a.h.start - b.h.start,
  );
  const kept: Hit[] = [];
  for (const { h } of all) {
    if (!kept.some((k) => h.start < k.end && k.start < h.end)) kept.push(h);
  }
  return kept.sort((a, b) => a.start - b.start);
}
