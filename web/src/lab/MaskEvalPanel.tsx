import { useMemo, useState } from 'react';
import {
  DEFAULT_MASK_PROMPT_VERSION,
  MASK_PROMPTS,
  type MaskPromptVersion,
} from '../core/entities';
import type { Gateway } from '../core/gateway';
import { runShield } from '../core/shield';
import { loadFixtures, type Fixture } from '../core/testing/fixtures';
import type { EntityType } from '../core/types';
import type { FirebaseServices } from '../firebase/boot';
import {
  detailReport,
  scoreMasking,
  summaryTable,
  type DetailInput,
  type FalsePositive,
} from './maskEval';
import { ErrorView, Panel } from './Panel';

interface Result extends DetailInput {
  /** IBAN-shaped values the detector masked, with the mod-97 result (lab report only). */
  ibans: { value: string; checksumValid: boolean }[];
  errors: unknown[];
}

const VERSIONS = Object.keys(MASK_PROMPTS) as MaskPromptVersion[];

/** Runs detectors plus real on-device extraction on one fixture and scores it; never throws. */
async function evaluate(
  f: Fixture,
  gateway: Gateway,
  chunkChars: number,
  promptVersion: MaskPromptVersion,
  onSection: (done: number, total: number) => void,
): Promise<Result> {
  const started = performance.now();
  const docId = `lab-eval:${f.name}:${promptVersion}:${new Date().toISOString()}`;
  const { map, extraction, nameNet } = await runShield(f.text, docId, gateway, chunkChars, {
    promptVersion,
    onProgress: (p) => onSection(p.done, p.total),
  });
  const errors = extraction.chunks.filter((c) => c.error !== undefined).map((c) => c.error);
  return {
    fixture: f.name,
    promptVersion,
    score: scoreMasking(f.text, f.truth, map),
    hallucinated: extraction.hallucinated.length,
    hallucinatedSpans: extraction.hallucinated,
    filtered: extraction.filtered.length,
    filteredSpans: extraction.filtered,
    placeholderSpans: extraction.placeholderSpans,
    joined: extraction.joined,
    nameNet: {
      confirmed: nameNet.confirmed.map((c) => c.text),
      possible: nameNet.possible.map((c) => c.text),
    },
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
const VERDICT_STYLE = {
  harmful: 'text-red-700',
  harmless: 'text-slate-500',
  review: 'text-amber-700',
} as const;

function CopyButton({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="rounded border px-2 text-xs"
      onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}
    >
      {copied ? 'Copied' : label}
    </button>
  );
}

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
  const [version, setVersion] = useState<MaskPromptVersion>(DEFAULT_MASK_PROMPT_VERSION);
  const [results, setResults] = useState<Result[]>([]);
  const [progress, setProgress] = useState<string | null>(null);

  const run = async (list: Fixture[]) => {
    setResults([]);
    const out: Result[] = [];
    for (const [i, f] of list.entries()) {
      const label = `${f.name} (${i + 1} of ${list.length})`;
      setProgress(`Running ${label}…`);
      out.push(
        await evaluate(f, services.gateway, chunkChars, version, (done, total) =>
          setProgress(`Running ${label}: section ${done} of ${total} done`),
        ),
      );
      setResults([...out]);
    }
    setProgress(null);
  };

  const busy = progress !== null;

  return (
    <Panel title="5. Mask evaluation">
      <p className="text-sm text-slate-600">
        Detectors plus on-device extraction, scored against the truth files. A value counts only if
        every letter and digit of every occurrence is masked. DATE and MONEY are not scored. Target:
        95% overall, 100% for EMAIL, PHONE and ACCOUNT. The app default is{' '}
        {DEFAULT_MASK_PROMPT_VERSION}.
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
          Prompt
          <select
            className="rounded border px-2 py-1"
            value={version}
            onChange={(e) => setVersion(e.target.value as MaskPromptVersion)}
            disabled={busy}
          >
            {VERSIONS.map((v) => (
              <option key={v}>{v}</option>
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

      {results.map((r) => {
        const byType = new Map<EntityType, FalsePositive[]>();
        for (const f of r.score.falsePositives)
          byType.set(f.type, [...(byType.get(f.type) ?? []), f]);
        return (
          <details
            key={r.fixture}
            className="mt-3 rounded border p-3 text-sm"
            open={results.length === 1}
          >
            <summary className="cursor-pointer font-semibold">
              {r.fixture} ({r.promptVersion}): {pct(r.score.recalled, r.score.total)} (
              {r.score.recalled}/{r.score.total}) · shield {r.shieldLevel} ·{' '}
              {(r.totalMs / 1000).toFixed(1)} s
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
            <ul className="list-disc space-y-1 pl-5">
              {r.score.missed.map((m) => (
                <li key={m.type + m.value}>
                  <span className="font-mono">
                    {m.type}: {m.value}
                  </span>
                  {m.partial ? ' (partly masked)' : ''}
                  <div className="text-slate-600">Sentence: {m.sentence}</div>
                  <div className="font-mono text-slate-600">Masked: {m.maskedSentence}</div>
                </li>
              ))}
            </ul>

            <p className="mt-2 font-semibold">False positives ({r.score.falsePositives.length})</p>
            {[...byType].map(([type, list]) => (
              <div key={type} className="pl-2">
                <p className="font-mono">{type}</p>
                <ul className="list-disc pl-5">
                  {list.map((f) => (
                    <li key={f.text}>
                      <span className={`font-semibold ${VERDICT_STYLE[f.verdict]}`}>
                        {f.verdict}
                      </span>{' '}
                      <span className="font-mono">"{f.text}"</span>
                      {f.text !== f.entityValue && (
                        <span className="font-mono"> (as "{f.entityValue}")</span>
                      )}{' '}
                      · {f.source} · {f.reason}
                    </li>
                  ))}
                </ul>
              </div>
            ))}

            <p className="mt-2 font-semibold">Filtered spans ({r.filteredSpans.length})</p>
            <ul className="list-disc pl-5 font-mono">
              {r.filteredSpans.map((f, i) => (
                <li key={i}>
                  "{f.text}": {f.reason}
                </li>
              ))}
            </ul>

            <p className="mt-2 font-semibold">
              Spans dropped for containing a placeholder ({r.placeholderSpans.length})
            </p>
            <ul className="list-disc pl-5 font-mono">
              {r.placeholderSpans.map((p, i) => (
                <li key={i}>{p}</li>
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
        );
      })}

      {results.length > 0 && (
        <div className="mt-3">
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold">Summary (Markdown)</p>
            <CopyButton label="Copy table" text={summaryTable(results)} />
            <CopyButton label="Copy details" text={detailReport(results)} />
          </div>
          <textarea
            readOnly
            className="mt-1 h-48 w-full rounded border p-2 font-mono text-xs"
            value={summaryTable(results)}
            aria-label="Summary table"
          />
        </div>
      )}
    </Panel>
  );
}
