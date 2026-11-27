import { CalendarDays, Coins } from 'lucide-react';
import type { QuickRead } from '../../core/types';
import { RouteBadge, Skeleton, SkeletonLines } from './parts';

/**
 * The quick read, filling in as sections finish: type, parties, a date timeline, amounts, what
 * you agree to do, what is worth asking about, and where it ran. Text is already unmasked.
 */
export function QuickReadCard({
  quickRead,
  done,
  total,
}: {
  quickRead: QuickRead | null;
  done: number;
  total: number;
}) {
  const complete = total > 0 && done >= total;
  return (
    <section
      aria-labelledby="qr-title"
      aria-busy={!complete}
      className="surface rounded-card p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="qr-title" className="text-title font-semibold text-fg">
          Quick read
        </h2>
        {quickRead && <RouteBadge routes={quickRead.routes} />}
      </div>
      <p className="mt-1 text-caption text-fg-2" aria-live="polite">
        {complete
          ? 'Every section read.'
          : `${done} of ${total || '…'} sections read so far, on this device first.`}
      </p>

      {quickRead ? (
        <div className="mt-5 flex flex-col gap-6">
          <div>
            <p className="text-caption text-fg-3">Document</p>
            <p className="mt-0.5 text-body font-medium text-fg">{quickRead.docType}</p>
            {quickRead.parties.length > 0 && (
              <p className="mt-1 text-caption text-fg-2">Between {quickRead.parties.join(', ')}</p>
            )}
          </div>

          {quickRead.keyDates.length > 0 && (
            <div>
              <p className="flex items-center gap-1.5 text-caption text-fg-3">
                <CalendarDays className="size-3.5" aria-hidden="true" />
                Key dates
              </p>
              <ol className="relative mt-3 ml-1.5 border-l border-line-strong">
                {quickRead.keyDates.map((d, i) => (
                  <li key={`${d.date}-${i}`} className="relative pb-3 pl-4 last:pb-0">
                    <span
                      aria-hidden="true"
                      className="absolute top-1.5 -left-[5px] size-[9px] rounded-full border border-line-strong bg-accent"
                    />
                    <span className="block font-mono text-caption text-fg tabular-nums">
                      {d.date}
                    </span>
                    <span className="block text-caption text-fg-2">{d.label}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {quickRead.money.length > 0 && (
            <div>
              <p className="flex items-center gap-1.5 text-caption text-fg-3">
                <Coins className="size-3.5" aria-hidden="true" />
                Amounts
              </p>
              <table className="mt-2 w-full text-caption">
                <caption className="sr-only">Amounts in the contract</caption>
                <tbody className="divide-y divide-line">
                  {quickRead.money.map((m, i) => (
                    <tr key={`${m.amount}-${i}`}>
                      <th scope="row" className="py-1.5 pr-3 text-left font-normal text-fg-2">
                        {m.label}
                      </th>
                      <td className="py-1.5 text-right font-mono text-fg tabular-nums">
                        {m.amount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <List title="What you are agreeing to do" items={quickRead.obligations} />
          <List title="Worth asking about" items={quickRead.watchOuts} tone="watch" />
          {!complete && <SkeletonLines lines={2} />}
        </div>
      ) : (
        <div className="mt-5 flex flex-col gap-4" aria-hidden="true">
          <Skeleton className="h-4 w-1/2" />
          <SkeletonLines lines={3} />
          <SkeletonLines lines={2} />
        </div>
      )}
    </section>
  );
}

function List({ title, items, tone }: { title: string; items: string[]; tone?: 'watch' }) {
  if (items.length === 0) return null;
  return (
    <div>
      <p className="text-caption text-fg-3">{title}</p>
      <ul className="mt-2 flex flex-col gap-1.5">
        {items.map((t, i) => (
          <li key={i} className="flex gap-2 text-body text-fg">
            <span
              aria-hidden="true"
              className={`mt-2.5 size-1.5 shrink-0 rounded-full ${tone === 'watch' ? 'bg-sev-medium' : 'bg-accent'}`}
            />
            {t}
          </li>
        ))}
      </ul>
    </div>
  );
}
