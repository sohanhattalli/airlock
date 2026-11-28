// The landing page's numbers: derived from docs/proof.json at build time (headlines.ts), so every
// number shown matches the generated tables in docs/EVAL.md. Nothing here is typed in by hand.
import proof from '../../../docs/proof.json';
import {
  headlines,
  measuredLabel,
  type ProofLike,
  type ProofNumber,
  type ResultCard,
} from './headlines';

export type { ProofNumber, ResultCard };

export interface Measured {
  /** "Measured on 28 Nov 2026"; empty when no number is shown. */
  label: string;
  /** The machine of the on-device runs, or null when none is shown. */
  machine: string | null;
  proof: ProofNumber[];
  /** Up to four user-facing results. The detailed tables are in docs/EVAL.md. */
  results: ResultCard[];
  limits: string;
}

/** Builds the landing page numbers from a proof file; a run that is absent gives no number. */
export function measuredFrom(input: ProofLike): Measured {
  const h = headlines(input);
  return {
    label: measuredLabel(h.dates),
    machine: h.machine,
    proof: h.proof,
    results: h.results,
    limits: "Masking isn't perfect, so you review every detail before anything is sent.",
  };
}

/** The measured numbers from docs/proof.json, derived once at import. */
export const measured: Measured = measuredFrom(proof as unknown as ProofLike);
