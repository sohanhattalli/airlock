import { useMemo, useRef, useState, type ReactNode } from 'react';
import { ChatLimitError, ChatOfflineError, createReviewChat, type ReviewChat } from '../core/chat';
import { createPipeline, type PipelineState } from '../core/pipeline';
import { buildReceipt, receiptSummary } from '../core/receipt';
import { loadFixtures } from '../core/testing/fixtures';
import { unmaskQuickRead, unmaskReview } from '../core/unmask';
import type { FirebaseServices } from '../firebase/boot';
import { ErrorView, Panel } from './Panel';
import { cloudPayloadLeaks, injectionsFlagged, plantedIssuesFound } from './pipelineEval';

type Done = Extract<PipelineState, { status: 'done' }>;

const DISCLAIMER = 'Airlock helps you understand a document. It is not legal advice.';

function Json({ value }: { value: unknown }) {
  return (
    <pre className="max-h-72 overflow-auto rounded bg-slate-100 p-2 text-xs">
      {JSON.stringify(value, null, 2)}
    </pre>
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
    case 'quickReading':
      return `Quick read: section ${s.done} of ${s.total} done`;
    case 'deepReviewing':
      return 'Deep review running';
    default:
      return s.status;
  }
}

/** Runs the pipeline to the end, confirming each step, and returns the total time in ms; never throws past the pipeline. */
async function runToEnd(
  services: FirebaseServices,
  text: string,
  onState: (s: PipelineState) => void,
): Promise<number> {
  const started = performance.now();
  const config = services.config;
  const pipeline = createPipeline({
    gateway: services.gateway,
    config: {
      chunkChars: config.getChunkChars,
      maxDocChars: config.getMaxDocChars,
      promptVersion: config.getPromptVersion,
    },
    online: () => navigator.onLine,
  });
  pipeline.subscribe(onState);
  await pipeline.ingest(text);
  if (pipeline.getState().status === 'awaitingShieldReview') await pipeline.confirmShield();
  if (pipeline.getState().status === 'quickReadDone') {
    pipeline.requestDeepReview();
    await pipeline.confirmDeepReview();
  }
  return Math.round(performance.now() - started);
}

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

  const fixture = fixtures.find((f) => f.name === selected);
  const config = services.config;

  const run = async () => {
    if (!fixture) return;
    chatRef.current = null;
    setChatLog([]);
    setChatError(null);
    setTotalMs(null);
    setTotalMs(await runToEnd(services, fixture.text, setState));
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

  const busy = !['idle', 'done', 'error'].includes(state.status);
  const done = state.status === 'done' ? state : null;
  const entries = done ? services.ledger.entriesFor(done.doc.docId) : [];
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
            onChange={(e) => setSelected(e.target.value)}
            disabled={busy}
          >
            {fixtures.map((f) => (
              <option key={f.name}>{f.name}</option>
            ))}
          </select>
        </label>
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

      {state.status === 'error' && (
        <div className="mt-3 text-sm">
          <p className="font-semibold">Failed during {state.during}</p>
          <ErrorView error={state.error} online={online} />
        </div>
      )}

      {done && fixture && receipt && shown && (
        <div className="mt-4 space-y-4 text-sm">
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
                {done.review.lite ? ' (Lite review (offline))' : ''}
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

          <details>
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
            <Json value={receiptSummary(receipt)} />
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
