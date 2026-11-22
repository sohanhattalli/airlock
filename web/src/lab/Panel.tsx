import type { ReactNode } from 'react';
import { CAUSE_HINTS, describeError, type Cause } from './diagnose';

/** A titled diagnostics panel. */
export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-slate-300 bg-white p-4">
      <h2 className="mb-3 text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

const CAUSE_LABEL: Record<Cause, string> = {
  appCheck: 'App Check',
  onDevice: 'On-device model',
  offline: 'Offline',
};

/** Shows an error in full (name, code, message, details) with the three likely-cause hints. Text only. */
export function ErrorView({ error, online }: { error: unknown; online: boolean }) {
  const r = describeError(error, online);
  const order: Cause[] = [
    ...r.likely,
    ...(['appCheck', 'onDevice', 'offline'] as Cause[]).filter((c) => !r.likely.includes(c)),
  ];
  return (
    <div className="mt-2 rounded border border-red-300 bg-red-50 p-3 text-sm text-red-900">
      <p className="font-mono font-semibold">
        {r.name}
        {r.code ? ` (${r.code})` : ''}
      </p>
      <pre className="mt-1 whitespace-pre-wrap break-words font-mono">{r.message}</pre>
      {r.details && (
        <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-xs">
          {r.details}
        </pre>
      )}
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {order.map((c) => (
          <li key={c}>
            <span className="font-semibold">
              {CAUSE_LABEL[c]}
              {r.likely.includes(c) ? ' (likely)' : ''}:
            </span>{' '}
            {CAUSE_HINTS[c]}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Formats a value as a short text row label and value. */
export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[12rem_1fr] gap-2 py-1 text-sm">
      <dt className="text-slate-500">{label}</dt>
      <dd className="break-all font-mono">{children}</dd>
    </div>
  );
}
