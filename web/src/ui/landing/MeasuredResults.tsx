import { measured } from '../../content/measured';
import { Section } from './Section';

/** Measured results in place of testimonials: a table, short statements and the limits. */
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
      <div className="grid gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-14">
        <div className="surface overflow-x-auto rounded-card">
          <table className="w-full text-left text-caption">
            <caption className="sr-only">Airlock test results</caption>
            <thead className="font-mono text-[0.75rem] text-fg-3">
              <tr className="border-b border-line">
                <th scope="col" className="px-5 py-3 font-normal">
                  What we measured
                </th>
                <th scope="col" className="px-5 py-3 font-normal">
                  Result
                </th>
                <th scope="col" className="hidden px-5 py-3 font-normal sm:table-cell">
                  Run
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {measured.table.map((row) => (
                <tr key={row.what}>
                  <th scope="row" className="px-5 py-3.5 font-normal text-fg-2">
                    {row.what}
                    <span className="mt-1 block font-mono text-[0.75rem] text-fg-3 sm:hidden">
                      {row.run}
                    </span>
                  </th>
                  <td className="px-5 py-3.5 align-top font-medium text-fg sm:align-middle">
                    {row.result}
                  </td>
                  <td className="hidden px-5 py-3.5 font-mono text-[0.75rem] text-fg-3 sm:table-cell">
                    {row.run}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <ul className="space-y-5">
            {measured.statements.map((s) => (
              <li key={s} className="border-l border-line-strong pl-4 text-body text-fg">
                {s}
              </li>
            ))}
          </ul>
          <p className="mt-8 rounded-card border border-dashed border-line-strong p-4 text-caption text-fg-2">
            <span className="font-medium text-fg">Limits. </span>
            {measured.limits}
          </p>
        </div>
      </div>
    </Section>
  );
}
