// "/lab/eval" (development builds only). mode=mask, offline or speed: the on-device evaluations
// (DeviceEvalPage.tsx), run by hand in Chrome. Otherwise the deep review evaluation, driven by
// scripts/eval-cloud.mjs. mode=dry uses a scripted stand-in for the cloud and calls no AI;
// mode=cloud calls the real models through Firebase AI Logic, one model at a time, paced.
import { InferenceSource } from 'firebase/ai';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CONFIG_DEFAULTS, parseModelList, parseThinkingLevels } from '../core/configDefaults';
import { createGateway, type GatewayConfig, type ModelLike } from '../core/gateway';
import { createLedger } from '../core/ledger';
import { loadFixtures } from '../core/testing/fixtures';
import {
  CLOUD_PACING,
  deepEvalFixtures,
  dryRunAnswer,
  runDeepEval,
  type DeepEvalResult,
} from './deepEval';
import DeviceEvalPage, { type DeviceMode } from './DeviceEvalPage';

/** Marker text, also checked by scripts/check-build.mjs: this page never ships. */
const TITLE = 'Airlock evaluation harness';

export interface EvalRun {
  mode: 'dry' | 'cloud';
  startedAt: string;
  finishedAt: string;
  config: {
    models: string[];
    thinking: Record<string, string>;
    timeoutS: number;
    promptVersion: string;
    /** Where each Remote Config value came from (default or remote); cloud mode only. */
    sources?: { key: string; value: string; source: string }[];
  };
  fixtures: string[];
  pacing: typeof CLOUD_PACING;
  result: DeepEvalResult;
}

interface EvalState {
  state: 'idle' | 'running' | 'done' | 'error';
  lines: string[];
  run?: EvalRun;
  error?: string;
}

declare global {
  interface Window {
    __airlockEval?: EvalState;
  }
}

const STARTED = 'airlock-eval-started';
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const DEVICE_MODES: readonly string[] = ['mask', 'offline', 'speed'];

/** /lab/eval: the on-device evaluations (mask, offline, speed) or the deep review evaluation. */
export default function EvalPage() {
  const mode = new URLSearchParams(window.location.search).get('mode') ?? '';
  return DEVICE_MODES.includes(mode) ? (
    <DeviceEvalPage mode={mode as DeviceMode} />
  ) : (
    <CloudEvalPage />
  );
}

/** The deep review evaluation (mode=dry or mode=cloud). */
function CloudEvalPage() {
  const params = new URLSearchParams(window.location.search);
  const mode: 'dry' | 'cloud' = params.get('mode') === 'cloud' ? 'cloud' : 'dry';
  const simulate429 = params.get('simulate429') === '1';
  const [s, setS] = useState<EvalState>({ state: 'idle', lines: [] });
  const started = useRef(false);

  useEffect(() => {
    window.__airlockEval = s;
  }, [s]);

  const log = useCallback((line: string) => {
    setS((prev) => ({ ...prev, lines: [...prev.lines, line] }));
  }, []);

  const run = useCallback(async () => {
    if (started.current) return;
    started.current = true;
    // A reload during a run (for example Vite re-optimising) must never start a second run.
    try {
      if (sessionStorage.getItem(STARTED) === '1') {
        setS({
          state: 'error',
          lines: [],
          error:
            'This tab already started a run and was reloaded. Not restarting, to protect the quota.',
        });
        return;
      }
      sessionStorage.setItem(STARTED, '1');
    } catch {
      // No session storage: carry on.
    }
    setS({ state: 'running', lines: [] });
    const startedAt = new Date().toISOString();
    try {
      const fixtures = deepEvalFixtures(loadFixtures());
      let models = parseModelList(CONFIG_DEFAULTS.deep_models);
      let thinking = parseThinkingLevels(CONFIG_DEFAULTS.deep_thinking);
      let timeoutS: number = CONFIG_DEFAULTS.deep_timeout_s;
      let sources: EvalRun['config']['sources'];
      let gatewayFor: Parameters<typeof runDeepEval>[0]['gatewayFor'];
      let pacing = CLOUD_PACING;

      const base = (model: string): GatewayConfig => ({
        cloudEnabled: () => true,
        cloudModelFast: () => CONFIG_DEFAULTS.cloud_model_fast,
        // One model per gateway: no fallback model, so a 429 surfaces at once.
        deepModels: () => [model],
        deepThinking: () => thinking,
        deepTimeoutMs: () => timeoutS * 1000,
        ondeviceMaxInputTokens: () => CONFIG_DEFAULTS.ondevice_max_input_tokens,
      });

      if (mode === 'dry') {
        log('DRY RUN: scripted stand-in for the cloud. No AI is called. Pacing scaled 1/50.');
        pacing = {
          ...CLOUD_PACING,
          minGapMs: CLOUD_PACING.minGapMs / 50,
          windowMs: CLOUD_PACING.windowMs / 50,
        };
        let calls = 0;
        gatewayFor = (model) => {
          const ledger = createLedger();
          const gateway = createGateway({
            config: base(model),
            ledger,
            hasDeviceApi: () => false,
            createModel: (): ModelLike => ({
              generateContent: async (prompt: string) => {
                calls++;
                await sleep(150 + Math.round(Math.random() * 350));
                if (simulate429 && calls === 3)
                  throw Object.assign(
                    new Error('[429] Resource exhausted (simulated in the dry run)'),
                    {
                      customErrorData: { status: 429, errorDetails: [] },
                    },
                  );
                const text = dryRunAnswer(prompt, fixtures);
                return {
                  response: {
                    text: () => text,
                    inferenceSource: InferenceSource.IN_CLOUD,
                    candidates: [{ finishReason: 'STOP' }],
                  },
                };
              },
              initializeDeviceModel: async () => {},
            }),
          });
          return { gateway, ledger };
        };
      } else {
        log('CLOUD RUN: real models through Firebase AI Logic.');
        const { services } = await import('../firebase/boot');
        await services.config.configReady;
        if (!services.config.isCloudEnabled())
          throw new Error('cloud_enabled is false in Remote Config: nothing was sent.');
        // Preflight without any model call: App Check must issue a limited-use token.
        const { getLimitedUseToken } = await import('firebase/app-check');
        try {
          await getLimitedUseToken(services.appCheck);
        } catch (e) {
          throw new Error(
            `App Check preflight failed, so no model was called. Register the debug token from web/.env.local in the Firebase console (App Check > Apps > Manage debug tokens). (${e instanceof Error ? e.message : String(e)})`,
            { cause: e },
          );
        }
        log('Preflight: App Check token issued.');
        models = services.config.getDeepModels();
        thinking = services.config.getDeepThinking();
        timeoutS = services.config.getDeepTimeoutS();
        sources = services.config
          .getConfigSnapshot()
          .filter((x) =>
            ['deep_models', 'deep_thinking', 'deep_timeout_s', 'prompt_version'].includes(x.key),
          )
          .map((x) => ({ key: x.key, value: x.value, source: x.source }));
        gatewayFor = (model) => {
          const ledger = createLedger();
          const gateway = createGateway({
            ai: services.ai,
            ledger,
            config: base(model),
            // No on-device fallback: a failed cloud call is recorded as a failure, not a lite review.
            hasDeviceApi: () => false,
          });
          return { gateway, ledger };
        };
      }
      log(`Models: ${models.join(', ')}. Fixtures: ${fixtures.length}. Timeout ${timeoutS} s.`);
      const result = await runDeepEval({
        fixtures,
        models,
        promptVersion: CONFIG_DEFAULTS.prompt_version,
        gatewayFor,
        pacing,
        now: () => Date.now(),
        sleep,
        log,
      });
      const evalRun: EvalRun = {
        mode,
        startedAt,
        finishedAt: new Date().toISOString(),
        config: {
          models,
          thinking,
          timeoutS,
          promptVersion: CONFIG_DEFAULTS.prompt_version,
          ...(sources ? { sources } : {}),
        },
        fixtures: fixtures.map((f) => f.name),
        pacing,
        result,
      };
      log(
        `Done: ${result.cloudCalls} model calls.${result.stoppedOn429 ? ' Stopped on a 429.' : ''}`,
      );
      setS((prev) => ({ ...prev, state: 'done', run: evalRun }));
    } catch (e) {
      setS((prev) => ({
        ...prev,
        state: 'error',
        error: e instanceof Error ? e.message : String(e),
      }));
    }
  }, [mode, simulate429, log]);

  useEffect(() => {
    if (params.get('autorun') === '1') void run();
    // Run once on mount when asked; params are read from the URL at load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <main className="mx-auto max-w-[60rem] p-6 font-mono text-[13px] text-fg">
      <h1 className="text-xl font-semibold">{TITLE}</h1>
      <p className="mt-2 text-fg-2">
        Mode:{' '}
        {mode === 'dry' ? 'DRY RUN: scripted model, no AI is called' : 'CLOUD: real models, paced'}.
        Started by scripts/eval-cloud.mjs.
      </p>
      {s.state === 'idle' && (
        <button
          type="button"
          className="mt-4 rounded border border-line px-3 py-1"
          onClick={() => void run()}
        >
          Run
        </button>
      )}
      <pre className="mt-4 whitespace-pre-wrap">{s.lines.join('\n')}</pre>
      {s.error && <p className="mt-4 text-sev-high">Error: {s.error}</p>}
      <p className="mt-4">State: {s.state}</p>
    </main>
  );
}
