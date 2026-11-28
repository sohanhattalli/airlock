// The shape of docs/proof.json and the rule that keeps it honest: every section is written by a
// run, with when it ran, on what code, which model and how many fixtures. Pure.

/** Who ran what, attached to every section of proof.json. */
export interface RunMeta {
  /** ISO 8601 time the run finished. */
  ranAt: string;
  /** git rev-parse --short HEAD at the time of the run, with "+dirty" if files were modified. */
  gitCommit: string;
  /** The exact command that produced the section. */
  command: string;
  /** The model or models that answered, or what stood in for them (for example "none"). */
  model: string;
  fixtureCount: number;
  fixtures: string[];
}

export interface ProofSection<T> {
  meta: RunMeta;
  results: T;
}

export interface Proof {
  readme?: string;
  sections: Record<string, ProofSection<unknown>>;
}

export const PROOF_README =
  'Every section is written by the run named in its meta (command, date, commit, model, fixture count). Nothing here is estimated or typed in by hand. Sections that have not been run are absent.';

/** Problems that make a section unfit for proof.json; empty when it is fine. */
export function metaProblems(meta: Partial<RunMeta> | undefined): string[] {
  if (!meta) return ['no meta'];
  const out: string[] = [];
  if (!meta.ranAt || Number.isNaN(Date.parse(meta.ranAt))) out.push('ranAt is not a date');
  if (!meta.gitCommit) out.push('no gitCommit');
  if (!meta.command) out.push('no command');
  if (!meta.model) out.push('no model');
  if (!meta.fixtureCount || meta.fixtureCount < 1) out.push('no fixtures');
  if (!meta.fixtures || meta.fixtures.length !== meta.fixtureCount)
    out.push('fixtures list does not match fixtureCount');
  return out;
}

/** Returns proof with one section replaced; refuses a section whose meta is incomplete. */
export function withSection<T>(proof: Proof, key: string, section: ProofSection<T>): Proof {
  const problems = metaProblems(section.meta);
  if (problems.length > 0)
    throw new Error(`Refusing to write proof.json section "${key}": ${problems.join('; ')}.`);
  return { readme: PROOF_README, sections: { ...proof.sections, [key]: section } };
}

/** Percentage with one decimal, from counts (never typed in). */
export function pct(n: number, d: number): number | null {
  return d === 0 ? null : Math.round((n / d) * 1000) / 10;
}
