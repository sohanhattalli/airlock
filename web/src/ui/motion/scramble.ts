// The decrypt timing, as pure functions so the "never rests scrambled" rule can be unit tested.

/** Hard ceiling for one value's scramble, in ms (design review 5A: under 500 ms). */
export const SCRAMBLE_MAX_MS = 450;

/** Glyphs for a scrambled placeholder: the alphabet a placeholder label is written in. */
export const LABEL_GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_';

const isSpace = (c: string) => /\s/.test(c);

/**
 * One frame of the scramble at `elapsed` ms. Letters lock in left to right; spaces never
 * scramble. Guarantees: the result has as many characters as `text`, and from `duration` on
 * (capped at SCRAMBLE_MAX_MS) it is exactly `text`.
 */
export function scrambleFrame(
  text: string,
  elapsed: number,
  duration: number = SCRAMBLE_MAX_MS,
  glyphs: string = LABEL_GLYPHS,
  random: () => number = Math.random,
): string[] {
  const chars = Array.from(text);
  const total = Math.min(Math.max(duration, 0), SCRAMBLE_MAX_MS);
  if (elapsed >= total || chars.length === 0) return chars;
  const pool = Array.from(glyphs);
  const letters = chars.filter((c) => !isSpace(c)).length;
  // A short lead where nothing has locked yet, then an even reveal over the rest.
  const lead = total * 0.25;
  const locked = elapsed <= lead ? 0 : Math.floor(((elapsed - lead) / (total - lead)) * letters);
  let seen = 0;
  return chars.map((c) => {
    if (isSpace(c)) return c;
    seen += 1;
    if (seen <= locked) return c;
    return pool[Math.floor(random() * pool.length)] ?? c;
  });
}
