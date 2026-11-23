// Text normalisation and value patterns shared by masking, leak checks and evaluation. Pure.

/** NFC, whitespace collapsed to single spaces, trimmed, lower case. Two values are "the same" when these match. */
export function normKey(s: string): string {
  return s.normalize('NFC').replace(/\s+/gu, ' ').trim().toLowerCase();
}

/** NFC, whitespace collapsed to single spaces, trimmed; case kept. */
export function normDisplay(s: string): string {
  return s.normalize('NFC').replace(/\s+/gu, ' ').trim();
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Regex source matching the value case-insensitively (with the "iu" flags) across any run of
 * whitespace, with word boundaries at either end that is a letter or digit.
 */
export function valuePattern(value: string): string {
  const v = normDisplay(value);
  const body = v.split(' ').map(escape).join('\\s+');
  const start = /^[\p{L}\p{N}]/u.test(v) ? '(?<![\\p{L}\\p{N}])' : '';
  const end = /[\p{L}\p{N}]$/u.test(v) ? '(?![\\p{L}\\p{N}])' : '';
  return `${start}${body}${end}`;
}

/** Every occurrence of the value in the text, case-insensitive and across whitespace, as [start, end) pairs. */
export function findOccurrences(text: string, value: string): [number, number][] {
  if (normDisplay(value) === '') return [];
  const re = new RegExp(valuePattern(value), 'giu');
  return [...text.normalize('NFC').matchAll(re)].map((m) => [m.index, m.index + m[0].length]);
}
