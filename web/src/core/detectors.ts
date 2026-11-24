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

const LICENCE_WORDS = /licen[cs]e\s+number|driver['’]s\s+licen[cs]e/giu;
// An ID-like token: 5 to 24 letters, digits or dashes, at least one digit, starting and ending alphanumeric.
const LICENCE_NUMBER =
  /(?<![\p{L}\p{N}-])(?=[A-Za-z0-9-]*\d)[A-Za-z0-9][A-Za-z0-9-]{3,22}[A-Za-z0-9](?![\p{L}\p{N}-])/gu;

/**
 * Finds an ID-like token that starts within 20 characters after "licence number", "license
 * number", "driver's licence" or "driver's license" (any case). Each token is reported once.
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

// On equal length, the more specific detector wins.
const DETECTORS: ((text: string) => Hit[])[] = [
  detectIbans,
  detectCards,
  detectSortCodes,
  detectEmiratesIds,
  detectSsns,
  detectPassports,
  detectLicences,
  detectLongDigitRuns,
  detectEmails,
  detectUrls,
  detectPhones,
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
