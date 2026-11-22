import { useMemo, useState } from 'react';
import { InferenceMode, type GenerativeModel } from 'firebase/ai';
import type { Route } from '../core/types';
import type { FirebaseServices } from '../firebase/boot';
import { createStructuredModel, modeName, type Mode } from './labModels';
import { ErrorView, Panel } from './Panel';
import { toRoute } from './route';
import {
  buildStructuredPrompt,
  STRUCTURED_INPUT,
  validatePeopleOrgs,
  type Validation,
} from './structured';

// PREFER_ON_DEVICE is the mode under test. ONLY_IN_CLOUD forces the cloud route so both routes can be checked.
const STRUCTURED_MODES = [InferenceMode.PREFER_ON_DEVICE, InferenceMode.ONLY_IN_CLOUD] as const;

type Run =
  | { state: 'idle' }
  | { state: 'running' }
  | { state: 'done'; raw: string; route: Route | null; ms: number; validation: Validation }
  | { state: 'error'; error: unknown; ms: number };

/** Sends the structured prompt, times it and validates the result; never throws. */
async function runStructured(model: GenerativeModel, prompt: string): Promise<Run> {
  const started = performance.now();
  try {
    const result = await model.generateContent(prompt);
    const raw = result.response.text();
    return {
      state: 'done',
      raw,
      route: toRoute(result.response.inferenceSource),
      ms: Math.round(performance.now() - started),
      validation: validatePeopleOrgs(raw),
    };
  } catch (error) {
    return { state: 'error', error, ms: Math.round(performance.now() - started) };
  }
}

/** Panel 4: JSON output under the same schema on both routes, parsed and validated. */
export function StructuredPanel({
  services,
  online,
}: {
  services: FirebaseServices;
  online: boolean;
}) {
  const cloudModel = services.config.getCloudModelFast();
  const models = useMemo(
    () =>
      Object.fromEntries(
        STRUCTURED_MODES.map((m) => [m, createStructuredModel(services.ai, m, cloudModel)]),
      ) as Record<(typeof STRUCTURED_MODES)[number], GenerativeModel>,
    [services, cloudModel],
  );
  const [runs, setRuns] = useState<Partial<Record<Mode, Run>>>({});
  const prompt = buildStructuredPrompt(STRUCTURED_INPUT);

  const run = async (mode: (typeof STRUCTURED_MODES)[number]) => {
    setRuns((r) => ({ ...r, [mode]: { state: 'running' } }));
    const next = await runStructured(models[mode], prompt);
    setRuns((r) => ({ ...r, [mode]: next }));
  };

  return (
    <Panel title="4. Structured output">
      <p className="text-sm text-slate-600">
        Schema: {'{ people: string[], organisations: string[] }'}. Fixed input:
      </p>
      <pre className="mt-1 whitespace-pre-wrap rounded bg-slate-100 p-2 text-sm">
        {STRUCTURED_INPUT}
      </pre>
      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
        {STRUCTURED_MODES.map((mode) => {
          const r = runs[mode] ?? { state: 'idle' };
          return (
            <div key={mode} className="rounded border p-3">
              <button
                type="button"
                className="rounded bg-slate-900 px-3 py-1.5 text-sm text-white disabled:opacity-50"
                onClick={() => void run(mode)}
                disabled={r.state === 'running'}
              >
                Run with {modeName(mode)}
              </button>
              {r.state === 'running' && <p className="mt-2 text-sm">Running…</p>}
              {r.state === 'done' && (
                <div className="mt-2 text-sm">
                  <p
                    className={
                      r.validation.ok
                        ? 'font-semibold text-emerald-700'
                        : 'font-semibold text-red-700'
                    }
                  >
                    {r.validation.ok ? 'PASS' : `FAIL: ${r.validation.reason}`}
                  </p>
                  <p className="font-mono">
                    route {r.route ?? 'not reported'} · {r.ms} ms
                  </p>
                  <p className="mt-2 text-slate-500">Raw text</p>
                  <pre className="whitespace-pre-wrap break-words rounded bg-slate-100 p-2 font-mono text-xs">
                    {r.raw}
                  </pre>
                </div>
              )}
              {r.state === 'error' && (
                <>
                  <p className="mt-2 font-mono text-sm">{r.ms} ms</p>
                  <ErrorView error={r.error} online={online} />
                </>
              )}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}
