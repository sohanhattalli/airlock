import { ArrowUpRight } from 'lucide-react';
import { measured } from '../../content/measured';
import { REPO_URL } from '../shell/Footer';
import { Section } from './Section';

// Static class names, so Tailwind sees each one.
const COLUMNS = ['', 'lg:grid-cols-1', 'lg:grid-cols-2', 'lg:grid-cols-3', 'lg:grid-cols-4'];

/**
 * Measured results in place of testimonials: up to four user-facing results from docs/proof.json
 * and the one limit. A result whose run has not happened yet is not shown.
 */
export function MeasuredResults() {
  if (measured.results.length === 0) return null;
  return (
    <Section
      id="results"
      eyebrow="Measured results"
      title="Measured, not promised."
      lead={`${measured.label}${measured.machine ? ` on a ${measured.machine}` : ''}, with fictional contracts written for testing.`}
    >
      <ul className={`grid gap-4 sm:grid-cols-2 ${COLUMNS[measured.results.length] ?? ''}`}>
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
