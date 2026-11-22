import { useMemo, useState } from 'react';
import { InferenceMode, type GenerativeModel } from 'firebase/ai';
import type { Route } from '../core/types';
import type { FirebaseServices } from '../firebase/boot';
import { createTextModel, modeName, MODES, type Mode } from './labModels';
import { ErrorView, Panel } from './Panel';
import { toRoute } from './route';

const DEFAULT_PROMPT = 'Summarise in two sentences why contracts have termination clauses.';

type Run =
  | { state: 'idle' }
  | { state: 'running' }
  | { state: 'done'; text: string; route: Route | null; ms: number }
  | { state: 'error'; error: unknown; ms: number };

/** Sends the prompt through one model and times it; never throws. */
async function runOnce(model: GenerativeModel, prompt: string): Promise<Run> {
  const started = performance.now();
  try {
    const result = await model.generateContent(prompt);
    const text = result.response.text();
    return {
      state: 'done',
      text,
      route: toRoute(result.response.inferenceSource),
      ms: Math.round(performance.now() - started),
    };
  } catch (error) {
    return { state: 'error', error, ms: Math.round(performance.now() - started) };
  }
}

/** Panel 3: the same prompt through each of the four inference modes, side by side. */
export function ModesPanel({ services, online }: { services: FirebaseServices; online: boolean }) {
  const cloudModel = services.config.getCloudModelFast();
  const cloudEnabled = services.config.isCloudEnabled();
  const models = useMemo(
    () =>
      Object.fromEntries(
        MODES.map((m) => [m, createTextModel(services.ai, m, cloudModel)]),
      ) as Record<Mode, GenerativeModel>,
    [services, cloudModel],
  );
  const [prompt, setPrompt] = useState(DEFAULT_PROMPT);
  const [runs, setRuns] = useState<Record<Mode, Run>>(
    () => Object.fromEntries(MODES.map((m) => [m, { state: 'idle' }])) as Record<Mode, Run>,
  );

  const run = async (mode: Mode) => {
    setRuns((r) => ({ ...r, [mode]: { state: 'running' } }));
    const result = await runOnce(models[mode], prompt);
    setRuns((r) => ({ ...r, [mode]: result }));
  };

  return (
    <Panel title="3. Mode comparison">
      <p className="mb-2 text-sm text-slate-600">
        Cloud model: <span className="font-mono">{cloudModel}</span>
        {!cloudEnabled && ' (cloud_enabled is false: only ONLY_ON_DEVICE can run)'}
      </p>
      <textarea
        className="h-20 w-full rounded border p-2 font-mono text-sm"
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        aria-label="Prompt"
      />
      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        {MODES.map((mode) => {
          const r = runs[mode];
          const blocked = !cloudEnabled && mode !== InferenceMode.ONLY_ON_DEVICE;
          return (
            <div key={mode} className="flex flex-col rounded border p-3">
              <button
                type="button"
                className="rounded bg-slate-900 px-3 py-1.5 text-sm text-white disabled:opacity-50"
                onClick={() => void run(mode)}
                disabled={r.state === 'running' || blocked || prompt.trim() === ''}
              >
                {modeName(mode)}
              </button>
              <dl className="mt-2 text-sm">
                <dt className="text-slate-500">Route used</dt>
                <dd className="font-mono font-semibold">
                  {r.state === 'done'
                    ? (r.route ?? 'not reported')
                    : r.state === 'running'
                      ? '…'
                      : '—'}
                </dd>
                <dt className="mt-1 text-slate-500">Latency</dt>
                <dd className="font-mono">
                  {r.state === 'done' || r.state === 'error' ? `${r.ms} ms` : '—'}
                </dd>
              </dl>
              {r.state === 'done' && (
                <pre className="mt-2 whitespace-pre-wrap break-words text-sm">{r.text}</pre>
              )}
              {r.state === 'error' && <ErrorView error={r.error} online={online} />}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}
