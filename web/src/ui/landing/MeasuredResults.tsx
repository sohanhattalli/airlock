import { ArrowUpRight } from 'lucide-react';
import { measured } from '../../content/measured';
import { REPO_URL } from '../shell/Footer';
import { Section } from './Section';

/** Measured results in place of testimonials: four user-facing results and the one limit. */
export function MeasuredResults() {
  return (
    <Section
      id="results"
      eyebrow="Measured results"
      title="Measured, not promised."
      lead={`${measured.label} on a ${measured.machine}, with fictional contracts written for testing. ${
        measured.provisional ? 'Provisional until the full evaluation is published.' : ''
      }`}
    >
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {measured.results.map((r) => (
          <li key={r.id} className="surface flex flex-col rounded-card p-5">
            <span className="text-heading font-semibold text-fg tabular-nums">{r.value}</span>
            <span className="mt-2 text-body text-fg">{r.label}</span>
            <span className="mt-2 text-caption text-fg-2">{r.detail}</span>
          </li>
        ))}
      </ul>
      <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-body text-fg-2">
          <span className="font-medium text-fg">Limits. </span>
          {measured.limits}
        </p>
        <a
          href={`${REPO_URL}/blob/main/docs/EVAL.md`}
          className="inline-flex items-center gap-1 self-start text-caption text-fg-2 underline underline-offset-4 hover:text-fg sm:self-auto"
        >
          Full results and run history
          <ArrowUpRight className="size-3.5" aria-hidden="true" />
        </a>
      </div>
    </Section>
  );
}
