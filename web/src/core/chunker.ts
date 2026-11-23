// Splits a document into chunks of at most maxChars characters. Joining the chunk texts in order
// reproduces the input exactly. Pure TypeScript.
import type { Chunk } from './types';

interface Piece {
  start: number;
  end: number;
}

// A paragraph runs up to and including the blank-line separator that follows it.
const PARAGRAPH = /[\s\S]*?(?:\r?\n[ \t]*\r?\n\s*|$)/g;
// A sentence runs up to and including its end punctuation, any closing quotes or brackets, and the
// whitespace after it.
const SENTENCE = /[\s\S]*?(?:[.!?]+["'”’)\]]*(?:\s+|$)|$)/g;
// A word with its trailing whitespace, or leading whitespace on its own.
const WORD = /\s+|\S+\s*/g;

function spans(text: string, start: number, end: number, pattern: RegExp): Piece[] {
  const out: Piece[] = [];
  const slice = text.slice(start, end);
  pattern.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(slice)) !== null) {
    if (m[0].length === 0) {
      if (pattern.lastIndex >= slice.length) break;
      pattern.lastIndex++;
      continue;
    }
    out.push({ start: start + m.index, end: start + m.index + m[0].length });
  }
  return out;
}

function fit(text: string, piece: Piece, maxChars: number, level: 0 | 1 | 2 | 3): Piece[] {
  if (piece.end - piece.start <= maxChars) return [piece];
  if (level === 3) {
    const out: Piece[] = [];
    for (let s = piece.start; s < piece.end; s += maxChars)
      out.push({ start: s, end: Math.min(s + maxChars, piece.end) });
    return out;
  }
  const pattern = level === 0 ? PARAGRAPH : level === 1 ? SENTENCE : WORD;
  const parts = spans(text, piece.start, piece.end, pattern);
  const next = (level + 1) as 1 | 2 | 3;
  // If the pattern found no smaller boundary, drop to the next level.
  if (parts.length <= 1) return fit(text, piece, maxChars, next);
  return parts.flatMap((p) => fit(text, p, maxChars, next));
}

/**
 * Splits on blank lines, packs paragraphs greedily up to maxChars, and splits an oversized
 * paragraph on sentence ends, then on whitespace, then hard. No chunk exceeds maxChars, and the
 * chunk texts joined in order equal the input.
 */
export function chunk(text: string, maxChars: number): Chunk[] {
  if (!Number.isInteger(maxChars) || maxChars < 1)
    throw new RangeError(`maxChars must be a positive integer, got ${maxChars}`);
  if (text.length === 0) return [];

  const pieces = fit(text, { start: 0, end: text.length }, maxChars, 0);
  const chunks: Chunk[] = [];
  let start = pieces[0]?.start ?? 0;
  let end = start;
  for (const p of pieces) {
    if (p.end - start > maxChars && end > start) {
      chunks.push({ index: chunks.length, text: text.slice(start, end), start, end });
      start = p.start;
    }
    end = p.end;
  }
  chunks.push({ index: chunks.length, text: text.slice(start, end), start, end });
  return chunks;
}
