// Checks a deep review recording before it is written to disk (dev server) or replayed.
// Self-contained (no app imports) so the Vite config can use it in Node.

export interface Recording {
  fixture: string;
  recordedAt: string;
  model: string | null;
  promptVersion: string;
  /** Where the recording came from when it was not saved live, e.g. rebuilt from a run report. */
  note?: string;
  review: {
    summary: string;
    flags: {
      clauseQuote: string;
      severity: 'high' | 'medium' | 'low';
      why: string;
      askBeforeSigning: string;
    }[];
    missingClauses: string[];
    negotiationPoints: string[];
  };
}

const norm = (s: string) => s.normalize('NFC').replace(/\s+/gu, ' ').trim().toLowerCase();

/** "stress/injection-plain" → "stress__injection-plain.json"; null for anything that is not a fixture name. */
export function recordingFileName(fixture: string): string | null {
  return /^(?:stress\/)?[a-z0-9-]+$/.test(fixture) ? `${fixture.replace('/', '__')}.json` : null;
}

/**
 * Returns why the recording must not be saved, or null if it is safe: it must have the expected
 * shape, and no value from the fixture's truth file may appear anywhere in it (masked text only).
 */
export function recordingProblem(recording: unknown, truthValues: string[]): string | null {
  const r = recording as Partial<Recording> | null;
  if (!r || typeof r.fixture !== 'string' || !recordingFileName(r.fixture))
    return 'not a recording for a fixture';
  const review = r.review;
  if (!review || typeof review.summary !== 'string' || !Array.isArray(review.flags))
    return 'no review in the recording';
  const text = norm(JSON.stringify(r));
  const leaked = truthValues.filter((v) => norm(v) !== '' && text.includes(norm(v)));
  return leaked.length > 0
    ? `contains ${leaked.length} original value(s) from the truth file; only masked text may be recorded`
    : null;
}
