// Checks that a flag's quote really is in the masked document (docs/SPEC.md section 4: quoteVerified).

/** Straightens curly quotes and collapses whitespace, so formatting differences do not count. */
export function normaliseQuote(s: string): string {
  return s
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐‑‒–—]/g, '-')
    .replace(/\s+/gu, ' ')
    .trim();
}

/** Lower-case words and placeholders in the text. */
export function words(s: string): string[] {
  return s.toLowerCase().match(/\[[a-z]+_\d+\]|[\p{L}\p{N}]+/gu) ?? [];
}

/** The document's sentences: split at . ! or ? followed by whitespace, and at line breaks. */
export function sentences(doc: string): string[] {
  return doc
    .split(/(?<=[.!?]["')\]]?)\s+|\n+/u)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export const NEAR_MATCH_THRESHOLD = 0.8;

export interface QuoteResult {
  quote: string;
  verified: boolean;
  /** True when the model's quote was replaced by the closest real sentence. */
  repaired: boolean;
}

/**
 * Verified when the quote occurs in the document after normalising whitespace and quotation
 * marks. Otherwise the sentence containing the largest share of the quote's words replaces it, if
 * that share is at least 80%. Otherwise the quote is kept and marked unverified.
 */
export function checkQuote(quote: string, maskedDoc: string): QuoteResult {
  const q = normaliseQuote(quote);
  if (q !== '' && normaliseQuote(maskedDoc).includes(q))
    return { quote, verified: true, repaired: false };
  const qWords = [...new Set(words(q))];
  if (qWords.length === 0) return { quote, verified: false, repaired: false };
  let best: { sentence: string; share: number } | null = null;
  for (const sentence of sentences(maskedDoc)) {
    const sWords = new Set(words(sentence));
    const share = qWords.filter((w) => sWords.has(w)).length / qWords.length;
    if (
      !best ||
      share > best.share ||
      (share === best.share && sentence.length < best.sentence.length)
    ) {
      best = { sentence, share };
    }
  }
  if (best && best.share >= NEAR_MATCH_THRESHOLD)
    return { quote: best.sentence, verified: true, repaired: true };
  return { quote, verified: false, repaired: false };
}
