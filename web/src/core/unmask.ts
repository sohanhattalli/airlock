// Puts original values back in place of placeholders, for display on this device only. Pure.
import type { DeepReview, EntityMap, EntityType, QuickRead } from './types';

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

/** The review with original details restored in every text field, for display on this device only. */
export function unmaskReview(review: DeepReview, map: EntityMap): DeepReview {
  const u = (s: string) => unmask(s, map);
  return {
    ...review,
    summary: u(review.summary),
    flags: review.flags.map((f) => ({
      ...f,
      clauseQuote: u(f.clauseQuote),
      why: u(f.why),
      askBeforeSigning: u(f.askBeforeSigning),
    })),
    missingClauses: review.missingClauses.map(u),
    negotiationPoints: review.negotiationPoints.map(u),
  };
}

/** The quick read with original details restored, for display on this device only. */
export function unmaskQuickRead(qr: QuickRead, map: EntityMap): QuickRead {
  const u = (s: string) => unmask(s, map);
  return {
    ...qr,
    docType: u(qr.docType),
    parties: qr.parties.map(u),
    keyDates: qr.keyDates.map((d) => ({ label: u(d.label), date: u(d.date) })),
    money: qr.money.map((m) => ({ label: u(m.label), amount: u(m.amount) })),
    obligations: qr.obligations.map(u),
    watchOuts: qr.watchOuts.map(u),
  };
}
