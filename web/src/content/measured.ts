// Typed access to measured.json: the only source of numbers on the landing page.
import raw from './measured.json';

export interface ProofNumber {
  id: string;
  value: number;
  decimals: number;
  suffix: string;
  label: string;
  detail: string;
}

export interface Measured {
  provisional: boolean;
  label: string;
  machine: string;
  source: string;
  proof: ProofNumber[];
  /** The four user-facing results on the landing page. The detailed table is in docs/EVAL.md. */
  results: { id: string; value: string; label: string; detail: string }[];
  limits: string;
}

/** Throws if the file is missing a field, so a bad regeneration fails the build, not the page. */
export function parseMeasured(input: unknown): Measured {
  const m = input as Partial<Measured>;
  const ok =
    typeof m.provisional === 'boolean' &&
    typeof m.label === 'string' &&
    typeof m.machine === 'string' &&
    Array.isArray(m.proof) &&
    m.proof.every((p) => typeof p.value === 'number' && Number.isFinite(p.value) && !!p.label) &&
    Array.isArray(m.results) &&
    m.results.length === 4 &&
    m.results.every((r) => !!r.value && !!r.label && !!r.detail) &&
    typeof m.limits === 'string';
  if (!ok) throw new Error('measured.json is malformed');
  return m as Measured;
}

/** The measured numbers, validated once at import. */
export const measured: Measured = parseMeasured(raw);
