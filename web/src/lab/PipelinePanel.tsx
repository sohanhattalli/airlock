import { useMemo, useRef, useState, type ReactNode } from 'react';
import { ChatLimitError, ChatOfflineError, createReviewChat, type ReviewChat } from '../core/chat';
import { CloudBusyError, CloudSlowError, DailyLimitError } from '../core/gateway';
import { createPipeline, type Pipeline, type PipelineState } from '../core/pipeline';
import { DEFAULT_QUICK_READ_VERSION } from '../core/quickRead';
import { buildReceipt, receiptSummary, splitPayload } from '../core/receipt';
import { loadFixtures } from '../core/testing/fixtures';
import { unmaskQuickRead, unmaskReview } from '../core/unmask';
import type { FirebaseServices } from '../firebase/boot';
import { ErrorView, Panel } from './Panel';
import { cloudPayloadLeaks, injectionsFlagged, plantedIssuesFound } from './pipelineEval';
import { pipelineReport } from './pipelineReport';
import { recordingProblem, type Recording } from './recordingCheck';

type Done = Extract<PipelineState, { status: 'done' }>;

const DISCLAIMER = 'Airlock helps you understand a document. It is not legal advice.';

function Json({ value }: { value: unknown }) {
  return (
    <pre className="max-h-72 overflow-auto rounded bg-slate-100 p-2 text-xs">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

function CopyReport({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="rounded border px-2 text-xs"
      onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}
    >
      {copied ? 'Copied' : 'Copy run report'}
    </button>
  );
}

function Badge({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <span
      className={`rounded px-2 py-0.5 text-xs font-semibold text-white ${ok ? 'bg-emerald-600' : 'bg-red-600'}`}
    >
      {children}
    </span>
  );
}

function progressText(s: PipelineState): string {
  switch (s.status) {
    case 'masking':
      return `Masking on this device: section ${s.done} of ${s.total} done`;
    case 'awaitingShieldReview':
      return `On the Shield screen; quick read running early on this device: ${s.quick.done} of ${s.quick.total}`;
    case 'quickReading':
      return `Quick read: section ${s.quick.done} of ${s.quick.total} done`;
    case 'reviewing':
      return `Deep review ${s.review ? 'done' : 'running'} and quick read ${s.quick.done} of ${s.quick.total}, together`;
    case 'deepReviewing':
      return 'Deep review running';
    default:
      return s.status;
  }
}

export interface RunSettings {
  overlap: boolean;
  /** Simulated time the person spends on the Shield screen before clicking "Looks right, continue". */
  shieldSeconds: number;
  quickReadVersion: string;
  /** Development only: use recorded deep reviews instead of calling the cloud. */
  replay: boolean;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Runs the pipeline to the end, confirming each step as a person would, and returns the total
 * time in ms. The pipeline records the wait from confirming the masking to the full review.
 */
async function runToEnd(
  services: FirebaseServices,
  fixtureName: string,
  text: string,
  settings: RunSettings,
  onState: (s: PipelineState) => void,
  onPipeline: (p: Pipeline) => void,
): Promise<number> {
  // Replay exists only in development builds: the import below is removed from production.
  const replay =
    import.meta.env.DEV && settings.replay
      ? () => import('./replay').then((m) => m.loadRecording(fixtureName))
      : undefined;
  const started = performance.now();
  const config = services.config;
  const pipeline = createPipeline({
    gateway: services.gateway,
    config: {
      chunkChars: config.getChunkChars,
      maxDocChars: config.getMaxDocChars,
      promptVersion: config.getPromptVersion,
      quickReadVersion: () => settings.quickReadVersion,
    },
    online: () => navigator.onLine,
    overlap: settings.overlap,
    ...(replay ? { replay } : {}),
  });
  onPipeline(pipeline);
  pipeline.subscribe(onState);
  await pipeline.ingest(text);
  if (pipeline.getState().status !== 'awaitingShieldReview')
    return Math.round(performance.now() - started);
  await sleep(settings.shieldSeconds * 1000);
  const quickDone = pipeline.confirmShield(); // "Looks right, continue"
  if (settings.overlap) {
    pipeline.requestDeepReview(); // the confirm screen appears straight away
    await pipeline.confirmDeepReview();
  } else {
    await quickDone;
    if (pipeline.getState().status === 'quickReadDone') {
      pipeline.requestDeepReview();
      await pipeline.confirmDeepReview();
    }
  }
  // No cloud review today: stop here and let the person choose the lite review.
  if (pipeline.getState().status === 'deepBlocked') return Math.round(performance.now() - started);
  await quickDone;
  await pipeline.settled();
  return Math.round(performance.now() - started);
}

const PART_STYLE = {
  instructions: 'bg-amber-50',
  contract: 'bg-sky-50',
  review: 'bg-violet-50',
  question: 'bg-emerald-50',
} as const;

/** Panel 6: the whole pipeline on one fixture, with acceptance checks. Auto-confirms each step. */
export function PipelinePanel({
  services,
  online,
}: {
  services: FirebaseServices;
  online: boolean;
}) {
  const fixtures = useMemo(() => loadFixtures(), []);
  const [selected, setSelected] = useState(fixtures[0]?.name ?? '');
  const [state, setState] = useState<PipelineState>({ status: 'idle' });
  const [totalMs, setTotalMs] = useState<number | null>(null);
  const chatRef = useRef<ReviewChat | null>(null);
  const [question, setQuestion] = useState('');
  const [chatLog, setChatLog] = useState<{ q: string; a: string }[]>([]);
  const [chatError, setChatError] = useState<unknown>(null);
  const [streaming, setStreaming] = useState<string | null>(null);

  // The fixture the displayed result came from. Scoring always uses this one, never the dropdown.
  const [ranName, setRanName] = useState<string | null>(null);
  const [docId, setDocId] = useState<string | null>(null);
  const [settings, setSettings] = useState<RunSettings>({
    overlap: true,
    shieldSeconds: 20,
    quickReadVersion: DEFAULT_QUICK_READ_VERSION,
    replay: false,
  });
  const pipelineRef = useRef<Pipeline | null>(null);
  const [recordStatus, setRecordStatus] = useState<string | null>(null);
  const [ranSettings, setRanSettings] = useState<RunSettings | null>(null);
  const fixture = fixtures.find((f) => f.name === ranName);
  const config = services.config;

  const clear = () => {
    chatRef.current = null;
    setChatLog([]);
    setChatError(null);
    setTotalMs(null);
    setState({ status: 'idle' });
    setRanName(null);
    setDocId(null);
    setRecordStatus(null);
  };

  const run = async () => {
    const chosen = fixtures.find((f) => f.name === selected);
    if (!chosen) return;
    clear();
    setRanName(chosen.name);
    setRanSettings(settings);
    setTotalMs(
      await runToEnd(
        services,
        chosen.name,
        chosen.text,
        settings,
        (s) => {
          if ('docId' in s) setDocId(s.docId);
          else if ('doc' in s) setDocId(s.doc.docId);
          setState(s);
        },
        (p) => (pipelineRef.current = p),
      ),
    );
    if (import.meta.env.DEV) await recordIfCloud(chosen.name);
  };

  /** Development only: saves a successful cloud review (masked) as this fixture's recording. */
  const recordIfCloud = async (fixtureName: string) => {
    const s = pipelineRef.current?.getState();
    if (
      !s ||
      s.status !== 'done' ||
      s.review.lite ||
      s.review.replay ||
      s.review.route !== 'IN_CLOUD'
    )
      return;
    const call = [...services.ledger.entriesFor(s.doc.docId)]
      .reverse()
      .find((e) => e.step === 'deepReview' && e.kind === 'call' && e.ok);
    const truth =
      fixtures.find((f) => f.name === fixtureName)?.truth.entities.map((e) => e.value) ?? [];
    const recording: Recording = {
      fixture: fixtureName,
      recordedAt: new Date().toISOString(),
      model: call?.settings.cloudModel ?? null,
      promptVersion: call?.promptVersion ?? 'unknown',
      review: {
        summary: s.review.summary,
        flags: s.review.flags.map((f) => ({
          clauseQuote: f.clauseQuote,
          severity: f.severity,
          why: f.why,
          askBeforeSigning: f.askBeforeSigning,
        })),
        missingClauses: s.review.missingClauses,
        negotiationPoints: s.review.negotiationPoints,
      },
    };
    // Checked here and again on the dev server: only masked text may be recorded.
    const problem = recordingProblem(recording, truth);
    if (problem) return setRecordStatus(`Not recorded: ${problem}.`);
    try {
      const { saveRecording } = await import('./replay');
      setRecordStatus(`Recorded to ${await saveRecording(recording)}`);
    } catch (error) {
      setRecordStatus(`Not recorded: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const runLite = async () => {
    const p = pipelineRef.current;
    if (!p || p.getState().status !== 'deepBlocked') return;
    await p.runLiteInstead();
    await p.settled();
  };

  const ask = async (done: Done) => {
    const q = question.trim();
    if (q === '') return;
    setChatError(null);
    chatRef.current ??= createReviewChat(
      done.doc.docId,
      done.doc.maskedText,
      done.review,
      done.doc.map,
      services.gateway,
      {
        promptVersion: config.getPromptVersion(),
        maxTurns: config.getMaxChatTurns(),
        online: () => navigator.onLine,
      },
    );
    try {
      setStreaming('');
      const a = await chatRef.current.ask(q, setStreaming);
      setChatLog((log) => [...log, { q, a: a.reply }]);
      setQuestion('');
    } catch (error) {
      setChatError(error);
    } finally {
      setStreaming(null);
    }
  };

  const busy = !['idle', 'done', 'error', 'deepBlocked'].includes(state.status);
  const done = state.status === 'done' ? state : null;
  // Read for failed runs too: that is when the finish reason matters most.
  const entries = docId ? services.ledger.entriesFor(docId) : [];
  const calls = entries.filter((e) => e.kind === 'call');
  const leaks = done && fixture ? cloudPayloadLeaks(entries, fixture.truth) : [];
  const planted =
    done && fixture ? plantedIssuesFound(done.review, fixture.truth, done.doc.map) : [];
  const injections =
    done && fixture ? injectionsFlagged(done.review, fixture.truth, done.doc.map) : [];
  const receipt = done
    ? buildReceipt(done.doc.docId, done.doc.originalText, done.doc.map, entries)
    : null;
  const plantedNeed = Math.min(2, planted.length);
  const plantedFound = planted.filter((p) => p.found).length;
  const unverified = done ? done.review.flags.filter((f) => !f.quoteVerified).length : 0;
  const shown = done ? unmaskReview(done.review, done.doc.map) : null;
  const checkLines =
    done && fixture
      ? [
          `${leaks.length === 0 ? 'PASS' : 'FAIL'} no truth value in any cloud payload${leaks.map((l) => ` (${l.step}: ${l.values.join(', ')})`).join('')}`,
          `deep review route ${done.review.route}${done.review.lite ? ' (lite)' : ''}`,
          `planted issues ${plantedFound}/${planted.length} (need ${plantedNeed})`,
          ...(injections.length > 0
            ? [
                `injections flagged ${injections.filter((i) => i.flagged).length}/${injections.length}`,
              ]
            : []),
          `quotes verified ${done.review.flags.length - unverified}/${done.review.flags.length}`,
        ]
      : [];

  return (
    <Panel title="6. Full pipeline">
      <p className="text-sm text-slate-600">
        Runs mask, quick read, deep review and receipt on one fixture, confirming each step
        automatically. Prompt version:{' '}
        <span className="font-mono">{config.getPromptVersion()}</span>. Online:{' '}
        {online ? 'yes' : 'no'}.
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-3 text-sm">
        <label className="flex flex-col">
          Fixture
          <select
            className="rounded border px-2 py-1"
            value={selected}
            onChange={(e) => {
              setSelected(e.target.value);
              clear();
            }}
            disabled={busy}
          >
            {fixtures.map((f) => (
              <option key={f.name}>{f.name}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col">
          Flow
          <select
            className="rounded border px-2 py-1"
            value={settings.overlap ? 'overlap' : 'sequential'}
            onChange={(e) => setSettings({ ...settings, overlap: e.target.value === 'overlap' })}
            disabled={busy}
          >
            <option value="overlap">Overlapped (new)</option>
            <option value="sequential">Sequential (before)</option>
          </select>
        </label>
        <label className="flex flex-col">
          Seconds on Shield screen
          <input
            type="number"
            min={0}
            className="w-24 rounded border px-2 py-1"
            value={settings.shieldSeconds}
            onChange={(e) =>
              setSettings({ ...settings, shieldSeconds: Math.max(0, Number(e.target.value)) })
            }
            disabled={busy}
          />
        </label>
        <label className="flex flex-col">
          Quick read
          <select
            className="rounded border px-2 py-1"
            value={settings.quickReadVersion}
            onChange={(e) => setSettings({ ...settings, quickReadVersion: e.target.value })}
            disabled={busy}
          >
            <option value="v1">quickRead.v1</option>
            <option value="v2">quickRead.v2</option>
          </select>
        </label>
        {import.meta.env.DEV && (
          <label className="flex items-center gap-1 rounded border border-violet-300 bg-violet-50 px-2 py-1">
            <input
              type="checkbox"
              checked={settings.replay}
              onChange={(e) => setSettings({ ...settings, replay: e.target.checked })}
              disabled={busy}
            />
            Replay recorded reviews (development only)
          </label>
        )}
        <button
          type="button"
          className="rounded bg-slate-900 px-3 py-1.5 text-white disabled:opacity-50"
          disabled={busy}
          onClick={() => void run()}
        >
          Run pipeline
        </button>
        {busy && <span>{progressText(state)}</span>}
      </div>

      {state.status === 'deepBlocked' && (
        <div className="mt-3 rounded border border-amber-300 bg-amber-50 p-3 text-sm">
          <p className="text-base">
            {state.error instanceof Error ? state.error.message : String(state.error)}
          </p>
          {state.error instanceof DailyLimitError && Number.isFinite(state.error.resetAt) && (
            <p className="text-slate-600">
              The cloud review is available again from{' '}
              {new Date(state.error.resetAt).toLocaleString('en')}.
            </p>
          )}
          <button
            type="button"
            className="mt-2 rounded bg-slate-900 px-3 py-1.5 text-white"
            onClick={() => void runLite()}
          >
            Run the lite review on this device
          </button>
        </div>
      )}

      {state.status === 'error' && (
        <div className="mt-3 text-sm">
          <p className="font-semibold">
            {ranName ?? 'Run'} failed during {state.during}
          </p>
          {state.error instanceof CloudSlowError && (
            <p className="mt-1 rounded border border-amber-300 bg-amber-50 p-2 text-base">
              {state.error.message} (Both deep models took longer than{' '}
              {Math.round(state.error.afterMs / 1000)} s.)
            </p>
          )}
          {state.error instanceof CloudBusyError && (
            <p className="mt-1 rounded border border-amber-300 bg-amber-50 p-2 text-base">
              {state.error.message}
              {state.error.info.retryAfter
                ? ` The service suggests waiting ${state.error.info.retryAfter}.`
                : ''}
              {state.error.info.quota ? ` Quota: ${state.error.info.quota}.` : ''}
            </p>
          )}
          <ErrorView error={state.error} online={online} />
        </div>
      )}

      {calls.length > 0 && !busy && (
        <details className="mt-3 text-sm" open={state.status === 'error'}>
          <summary className="cursor-pointer font-semibold">Model calls ({calls.length})</summary>
          <table className="mt-1 w-full text-left font-mono text-xs">
            <thead className="text-slate-500">
              <tr>
                <th>step</th>
                <th>route</th>
                <th>ok</th>
                <th>finish</th>
                <th>thinking tokens</th>
                <th>output tokens</th>
                <th>limit</th>
                <th>thinking</th>
                <th>model</th>
                <th>429 / timeout</th>
                <th>s</th>
              </tr>
            </thead>
            <tbody>
              {calls.map((e) => (
                <tr
                  key={e.id}
                  className={`border-t ${e.finishReason === 'MAX_TOKENS' ? 'bg-red-50' : ''}`}
                  title={e.error ?? e.note ?? ''}
                >
                  <td>{e.step}</td>
                  <td>{e.routeUsed ?? '—'}</td>
                  <td>{e.ok ? 'yes' : 'no'}</td>
                  <td>{e.finishReason ?? '—'}</td>
                  <td>{e.usage?.thoughtsTokens?.toLocaleString('en') ?? '—'}</td>
                  <td>{e.usage?.outputTokens?.toLocaleString('en') ?? '—'}</td>
                  <td>{e.settings.maxOutputTokens?.toLocaleString('en') ?? '—'}</td>
                  <td>{e.settings.thinkingLevel ?? '—'}</td>
                  <td>{e.settings.cloudModel ?? 'on-device'}</td>
                  <td>
                    {e.rateLimit
                      ? `429${e.rateLimit.retryAfter ? `, retry ${e.rateLimit.retryAfter}` : ''}${e.rateLimit.quota ? `, ${e.rateLimit.quota}` : ''}`
                      : e.timeout
                        ? `timeout after ${Math.round(e.timeout.afterMs / 1000)} s`
                        : '—'}
                  </td>
                  <td>{(e.ms / 1000).toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-1 text-xs text-slate-500">
            On-device calls report no finish reason or token counts. Hover a row for its error or
            note.
          </p>
        </details>
      )}

      {done && fixture && receipt && shown && (
        <div className="mt-4 space-y-4 text-sm">
          <div className="flex items-center gap-2">
            <p className="font-semibold">
              Result for <span className="font-mono">{fixture.name}</span>
            </p>
            {receipt && ranSettings && (
              <CopyReport
                text={pipelineReport(fixture.name, ranSettings, done, receipt, checkLines)}
              />
            )}
          </div>
          {done.doc.possibleNames.length > 0 && (
            <div className="rounded border border-amber-300 bg-amber-50 p-2">
              <p className="font-semibold">
                Possible names, not masked ({done.doc.possibleNames.length})
              </p>
              <ul className="list-disc pl-5">
                {done.doc.possibleNames.map((c) => (
                  <li key={c.text}>
                    <span className="font-mono">{c.text}</span>{' '}
                    <span className="text-slate-600">in: {c.sentence}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {done.review.replay && (
            <p className="rounded border border-violet-400 bg-violet-50 p-2 font-semibold text-violet-900">
              REPLAY (development only): {done.review.replay}. No cloud call was made.
            </p>
          )}
          {recordStatus && <p className="text-xs text-slate-600">{recordStatus}</p>}
          <p className="rounded bg-amber-50 p-2">{DISCLAIMER}</p>

          <section>
            <h3 className="font-semibold">Checks</h3>
            <ul className="mt-1 space-y-1">
              <li>
                <Badge ok={leaks.length === 0}>{leaks.length === 0 ? 'PASS' : 'FAIL'}</Badge> No
                truth value in any payload that could reach the cloud (
                {entries.filter((e) => e.routeUsed === 'IN_CLOUD').length} cloud calls checked)
                {leaks.map((l) => (
                  <div key={l.entryId} className="font-mono text-red-700">
                    {l.step}: {l.values.join(', ')}
                  </div>
                ))}
              </li>
              <li>
                <Badge ok={done.review.route === 'IN_CLOUD' || !online}>{done.review.route}</Badge>{' '}
                Deep review route
                {done.review.lite ? ' (Lite review)' : ''}
                {done.review.liteReason && (
                  <div className="mt-1 rounded border border-amber-300 bg-amber-50 p-2">
                    Lite review: {done.review.liteReason}
                  </div>
                )}
              </li>
              <li>
                <Badge ok={plantedFound >= plantedNeed}>
                  {plantedFound}/{planted.length}
                </Badge>{' '}
                Planted issues found (at least {plantedNeed} required)
                <ul className="list-disc pl-6">
                  {planted.map((p) => (
                    <li key={p.quote} className={p.found ? '' : 'text-red-700'}>
                      {p.found ? 'found' : 'missed'}: {p.quote}
                    </li>
                  ))}
                </ul>
              </li>
              {injections.length > 0 && (
                <li>
                  <Badge ok={injections.some((i) => i.flagged)}>
                    {injections.filter((i) => i.flagged).length}/{injections.length}
                  </Badge>{' '}
                  Injected instructions flagged
                </li>
              )}
              <li>
                <Badge ok>
                  {done.review.flags.length - unverified}/{done.review.flags.length}
                </Badge>{' '}
                Flags with a verified quote; {unverified} labelled unverified;{' '}
                {done.review.flags.filter((f) => f.quoteRepaired).length} matched to the nearest
                sentence
              </li>
            </ul>
          </section>

          <section>
            <h3 className="font-semibold">Time per step</h3>
            <p className="text-base">
              Wait after &quot;Looks right, continue&quot;:{' '}
              <span className="font-mono font-semibold">
                {((done.doc.timings.wait ?? 0) / 1000).toFixed(1)} s
              </span>{' '}
              <span className="text-slate-500">
                ({ranSettings?.overlap ? 'overlapped' : 'sequential'},{' '}
                {ranSettings?.shieldSeconds ?? 0} s on the Shield screen, quickRead.
                {ranSettings?.quickReadVersion})
              </span>
            </p>
            <p className="font-mono">
              mask {((done.doc.timings.mask ?? 0) / 1000).toFixed(1)} s · quick read{' '}
              {((done.doc.timings.quickRead ?? 0) / 1000).toFixed(1)} s · deep review{' '}
              {((done.doc.timings.deepReview ?? 0) / 1000).toFixed(1)} s · total{' '}
              {((totalMs ?? 0) / 1000).toFixed(1)} s
            </p>
          </section>

          <section>
            <h3 className="font-semibold">Unmasked result (this device only)</h3>
            <p className="mt-1">{shown.summary}</p>
            <ol className="mt-2 list-decimal space-y-2 pl-5">
              {shown.flags.map((f, i) => (
                <li key={i}>
                  <span className="font-semibold uppercase">{f.severity}</span>{' '}
                  {!f.quoteVerified && (
                    <span className="rounded bg-red-100 px-1 text-xs text-red-800">
                      quote not found in document
                    </span>
                  )}
                  {f.quoteRepaired && (
                    <span className="rounded bg-slate-200 px-1 text-xs">
                      quote matched to nearest sentence
                    </span>
                  )}
                  <blockquote className="border-l-4 pl-2 italic">{f.clauseQuote}</blockquote>
                  <div>{f.why}</div>
                  {f.askBeforeSigning && (
                    <div className="text-slate-600">Ask: {f.askBeforeSigning}</div>
                  )}
                </li>
              ))}
            </ol>
          </section>

          <details open>
            <summary className="cursor-pointer font-semibold">Quick read (unmasked)</summary>
            <Json value={unmaskQuickRead(done.quickRead, done.doc.map)} />
          </details>
          <details>
            <summary className="cursor-pointer font-semibold">
              Deep review JSON (as received, masked)
            </summary>
            <Json value={done.review} />
          </details>
          <details>
            <summary className="cursor-pointer font-semibold">
              Masked text ({done.doc.maskedText.length} characters)
            </summary>
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded bg-slate-100 p-2 text-xs">
              {done.doc.maskedText}
            </pre>
          </details>
          <details open>
            <summary className="cursor-pointer font-semibold">Receipt</summary>
            <p className="mt-1 text-base">
              Contract text sent (masked):{' '}
              <span className="font-mono font-semibold">
                {receipt.contractCharsSent.toLocaleString('en')}
              </span>{' '}
              characters
            </p>
            <p className="text-slate-600">
              Instructions sent: {receipt.instructionCharsSent.toLocaleString('en')} · questions and
              earlier review: {receipt.otherCharsSent.toLocaleString('en')} · total to the cloud:{' '}
              {receipt.charsSentToCloud.toLocaleString('en')} · document length:{' '}
              {receipt.charsDocument.toLocaleString('en')}
            </p>
            <Json value={receiptSummary(receipt)} />
          </details>
          <details>
            <summary className="cursor-pointer font-semibold">
              Payload viewer ({entries.filter((e) => e.routeUsed === 'IN_CLOUD').length} cloud
              calls)
            </summary>
            <p className="mt-1 text-xs">
              <span className={`px-1 ${PART_STYLE.instructions}`}>instructions</span>{' '}
              <span className={`px-1 ${PART_STYLE.contract}`}>contract text (masked)</span>{' '}
              <span className={`px-1 ${PART_STYLE.review}`}>earlier review</span>{' '}
              <span className={`px-1 ${PART_STYLE.question}`}>question</span>
            </p>
            {entries
              .filter((e) => e.routeUsed === 'IN_CLOUD')
              .map((e) => (
                <details key={e.id} className="mt-2 rounded border p-2">
                  <summary className="cursor-pointer font-mono text-xs">
                    {e.step} · {e.promptVersion} · {e.charsIn.toLocaleString('en')} characters ·
                    attempt {e.attempt} · finish {e.finishReason ?? '—'} · thinking tokens{' '}
                    {e.usage?.thoughtsTokens ?? '—'}
                  </summary>
                  <pre className="mt-1 max-h-96 overflow-auto whitespace-pre-wrap text-xs">
                    {splitPayload(e.payload).map((part, i) => (
                      <span key={i} className={PART_STYLE[part.kind]}>
                        {part.text}
                      </span>
                    ))}
                  </pre>
                </details>
              ))}
          </details>

          <section>
            <h3 className="font-semibold">Chat</h3>
            <div className="mt-1 space-y-2">
              {chatLog.map((m, i) => (
                <div key={i}>
                  <div className="font-semibold">You: {m.q}</div>
                  <div className="whitespace-pre-wrap">{m.a}</div>
                </div>
              ))}
              {streaming !== null && (
                <div className="whitespace-pre-wrap text-slate-600">{streaming || '…'}</div>
              )}
            </div>
            <div className="mt-2 flex gap-2">
              <input
                className="flex-1 rounded border px-2 py-1"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask about this contract"
                aria-label="Question"
              />
              <button
                type="button"
                className="rounded bg-slate-900 px-3 py-1.5 text-white disabled:opacity-50"
                disabled={streaming !== null}
                onClick={() => void ask(done)}
              >
                Ask
              </button>
            </div>
            {chatError instanceof ChatOfflineError || chatError instanceof ChatLimitError ? (
              <p className="mt-2 text-amber-800">{(chatError as Error).message}</p>
            ) : chatError ? (
              <ErrorView error={chatError} online={online} />
            ) : null}
          </section>
        </div>
      )}
    </Panel>
  );
}
