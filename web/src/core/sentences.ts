// Sentence boundaries for showing context. Pure.

/** The sentence (bounded by . ! ? or a blank line, at most 240 characters each side) around [start, end). */
export function sentenceAround(text: string, start: number, end: number): [number, number] {
  let s = start;
  while (s > 0 && start - s < 240) {
    const before = text.slice(Math.max(0, s - 2), s);
    if (/[.!?]\s/.test(before) || before === '\n\n') break;
    s--;
  }
  let e = end;
  while (e < text.length && e - end < 240) {
    if (text.slice(e, e + 2) === '\n\n') break;
    // A sentence ends at . ! or ? followed by whitespace or the end of the text.
    if (/[.!?]/.test(text.charAt(e)) && /^\s?$/.test(text.charAt(e + 1))) {
      e++;
      break;
    }
    e++;
  }
  return [s, e];
}
