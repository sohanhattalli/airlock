import { useMemo, useState } from 'react';
import type { Gateway } from '../core/gateway';
import { runShield } from '../core/shield';
import { loadFixtures, type Fixture } from '../core/testing/fixtures';
import type { FirebaseServices } from '../firebase/boot';
import { scoreMasking, summaryTable, type EvalRow } from './maskEval';
import { ErrorView, Panel } from './Panel';

interface Result extends EvalRow {
  hallucinatedSpans: string[];
  /** IBAN-shaped values the detector masked, with the mod-97 result (lab report only). */
  ibans: { value: string; checksumValid: boolean }[];
  errors: unknown[];
}

/** Runs detectors plus real on-device extraction on one fixture and scores it; never throws. */
async function evaluate(f: Fixture, gateway: Gateway, chunkChars: number): Promise<Result> {
  const started = performance.now();
  const docId = `lab-eval:${f.name}:${new Date().toISOString()}`;
  const { map, extraction } = await runShield(f.text, docId, gateway, chunkChars);
  const errors = extraction.chunks.filter((c) => c.error !== undefined).map((c) => c.error);
  return {
    fixture: f.name,
    score: scoreMasking(f.text, f.truth, map),
    hallucinated: extraction.hallucinated.length,
    hallucinatedSpans: extraction.hallucinated,
    chunkMs: extraction.chunks.filter((c) => c.error === undefined).map((c) => c.ms),
    totalMs: Math.round(performance.now() - started),
    shieldLevel: map.shieldLevel,
    chunkErrors: errors.length,
    ibans: map.entities.flatMap((e) =>
      e.checksumValid === undefined ? [] : [{ value: e.value, checksumValid: e.checksumValid }],
    ),
    errors,
  };
}

const pct = (r: number, t: number) => (t === 0 ? '—' : `${((100 * r) / t).toFixed(1)}%`);

/** Panel 5: mask recall against the truth files, using the real on-device model. */
export function MaskEvalPanel({
  services,
  online,
}: {
  services: FirebaseServices;
  online: boolean;
}) {
  const fixtures = useMemo(() => loadFixtures(), []);
  const [selected, setSelected] = useState(fixtures[0]?.name ?? '');
  const [chunkChars, setChunkChars] = useState(() => services.config.getChunkChars());
  const [results, setResults] = useState<Result[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const run = async (list: Fixture[]) => {
    setResults([]);
    setCopied(false);
    const out: Result[] = [];
    for (const [i, f] of list.entries()) {
      setProgress(`Running ${f.name} (${i + 1} of ${list.length})…`);
      out.push(await evaluate(f, services.gateway, chunkChars));
      setResults([...out]);
    }
    setProgress(null);
  };

  const table = results.length > 0 ? summaryTable(results) : '';
  const busy = progress !== null;

  return (
    <Panel title="5. Mask evaluation">
      <p className="text-sm text-slate-600">
        Detectors plus on-device extraction (prompt mask.v1), scored against the truth files. A
        value counts only if every letter and digit of every occurrence is masked. DATE and MONEY
        are not scored. Target: 95% overall, 100% for EMAIL, PHONE and ACCOUNT.
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-3 text-sm">
        <label className="flex flex-col">
          Fixture
          <select
            className="rounded border px-2 py-1"
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
            disabled={busy}
          >
            {fixtures.map((f) => (
              <option key={f.name}>{f.name}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col">
          Chunk size (chars)
          <input
            type="number"
            min={500}
            step={250}
            className="w-28 rounded border px-2 py-1"
            value={chunkChars}
            onChange={(e) => setChunkChars(Number(e.target.value))}
            disabled={busy}
          />
        </label>
        <button
          type="button"
          className="rounded bg-slate-900 px-3 py-1.5 text-white disabled:opacity-50"
          disabled={busy}
          onClick={() => void run(fixtures.filter((f) => f.name === selected))}
        >
          Run
        </button>
        <button
          type="button"
          className="rounded bg-slate-900 px-3 py-1.5 text-white disabled:opacity-50"
          disabled={busy}
          onClick={() => void run(fixtures)}
        >
          Run all fixtures
        </button>
        {progress && <span>{progress}</span>}
      </div>

      {results.map((r) => (
        <details
          key={r.fixture}
          className="mt-3 rounded border p-3 text-sm"
          open={results.length === 1}
        >
          <summary className="cursor-pointer font-semibold">
            {r.fixture}: {pct(r.score.recalled, r.score.total)} ({r.score.recalled}/{r.score.total})
            · shield {r.shieldLevel} · {(r.totalMs / 1000).toFixed(1)} s
          </summary>
          <table className="mt-2 text-left">
            <tbody className="font-mono">
              {r.score.perType.map((t) => (
                <tr key={t.type}>
                  <td className="pr-4">{t.type}</td>
                  <td className="pr-4">{pct(t.recalled, t.total)}</td>
                  <td>
                    {t.recalled}/{t.total}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 font-semibold">Missed ({r.score.missed.length})</p>
          <ul className="list-disc pl-5 font-mono">
            {r.score.missed.map((m) => (
              <li key={m.type + m.value}>
                {m.type}: {m.value}
                {m.partial ? ' (partly masked)' : ''}
              </li>
            ))}
          </ul>
          <p className="mt-2 font-semibold">False positives ({r.score.falsePositives.length})</p>
          <ul className="list-disc pl-5 font-mono">
            {r.score.falsePositives.map((m) => (
              <li key={m.type + m.value}>
                {m.type}: {m.value} ({m.source})
              </li>
            ))}
          </ul>
          <p className="mt-2 font-semibold">IBAN checksums ({r.ibans.length})</p>
          <ul className="list-disc pl-5 font-mono">
            {r.ibans.map((b) => (
              <li key={b.value}>
                {b.value}: mod-97 {b.checksumValid ? 'passed' : 'failed (masked anyway)'}
              </li>
            ))}
          </ul>
          <p className="mt-2 font-semibold">Hallucinated spans dropped ({r.hallucinated})</p>
          <ul className="list-disc pl-5 font-mono">
            {r.hallucinatedSpans.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
          <p className="mt-2">
            Chunks: {r.chunkMs.length} ok{r.chunkErrors > 0 ? `, ${r.chunkErrors} failed` : ''} ·
            per chunk{' '}
            <span className="font-mono">
              {r.chunkMs.map((ms) => `${(ms / 1000).toFixed(1)} s`).join(', ') || '—'}
            </span>
          </p>
          {r.errors.slice(0, 1).map((e, i) => (
            <ErrorView key={i} error={e} online={online} />
          ))}
        </details>
      ))}

      {table && (
        <div className="mt-3">
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold">Summary (Markdown)</p>
            <button
              type="button"
              className="rounded border px-2 text-xs"
              onClick={() => void navigator.clipboard.writeText(table).then(() => setCopied(true))}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <textarea
            readOnly
            className="mt-1 h-48 w-full rounded border p-2 font-mono text-xs"
            value={table}
            aria-label="Summary table"
          />
        </div>
      )}
    </Panel>
  );
}
