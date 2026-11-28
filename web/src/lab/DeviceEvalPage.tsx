// "/lab/eval?mode=mask|offline|speed" (development builds only): the on-device evaluations, run by
// hand in Chrome with Gemini Nano (automated Chrome has none). Results are posted to the dev
// server, which stamps the commit and writes the section of docs/proof.json.
import { useEffect, useRef, useState } from 'react';
import { CONFIG_DEFAULTS } from '../core/configDefaults';
import { readDeviceStatus } from '../core/deviceStatus';
import { DEFAULT_MASK_PROMPT_VERSION } from '../core/entities';
import { createGateway, type Gateway } from '../core/gateway';
import { createLedger, type Ledger } from '../core/ledger';
import { DEFAULT_LITE_REVIEW_VERSION } from '../core/liteReview';
import { NAME_CHECK_PROMPT_VERSION } from '../core/nameCheck';
import { DEFAULT_QUICK_READ_VERSION } from '../core/quickRead';
import { loadCleanFixtures, loadFixtures, type Fixture } from '../core/testing/fixtures';
import type { FirebaseServices } from '../firebase/boot';
import {
  fullShieldOnce,
  summariseFullShield,
  timedPipeline,
  type FullShieldRun,
  type PipelineRun,
} from './deviceEval';

export type DeviceMode = 'mask' | 'offline' | 'speed';

const RUNS = 3;
const CHUNK = CONFIG_DEFAULTS.chunk_chars;
/** The two documents for the offline and speed runs: the landing page's tenancy, and a job offer. */
const PIPELINE_FIXTURES = ['tenancy-dubai', 'employment-offer'];
const REVIEW_DELAY_MS = 30_000;

const SECTION: Record<DeviceMode, string> = {
  mask: 'fullShieldMasking',
  offline: 'offlineRun',
  speed: 'speed',
};

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const now = () => performance.now();

interface Environment {
  machine: string;
  chrome: string;
  platform: string;
  cpuCores: number;
  deviceMemoryGb: number | null;
  nanoModel: string;
  deviceAvailability: string;
  onlineAtStart: boolean;
}

/** Chrome's full version from User-Agent Client Hints, or the user agent string. */
async function chromeVersion(): Promise<string> {
  const uad = (
    navigator as Navigator & {
      userAgentData?: {
        getHighEntropyValues(h: string[]): Promise<{
          fullVersionList?: { brand: string; version: string }[];
          platformVersion?: string;
        }>;
      };
    }
  ).userAgentData;
  try {
    const v = await uad?.getHighEntropyValues(['fullVersionList', 'platformVersion']);
    const chrome = v?.fullVersionList?.find((b) => b.brand === 'Google Chrome');
    if (chrome)
      return `Google Chrome ${chrome.version}${v?.platformVersion ? `, platform ${v.platformVersion}` : ''}`;
  } catch {
    // fall through
  }
  return navigator.userAgent;
}

/** Posts a section to the dev server, retrying while the network is off (localhost may refuse). */
async function save(
  mode: DeviceMode,
  body: { model: string; fixtures: string[]; results: unknown },
  log: (l: string) => void,
): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch('/__airlock/proof', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key: SECTION[mode], mode, ...body }),
      });
      const out = (await res.json()) as { path?: string; error?: string };
      if (!res.ok) throw new Error(out.error ?? `HTTP ${res.status}`);
      return out.path ?? '';
    } catch (e) {
      if (attempt === 1 || attempt % 10 === 0)
        log(
          `Could not save yet (${e instanceof Error ? e.message : String(e)}). Retrying every 3 s; turn the network back on if it stays off.`,
        );
      await sleep(3000);
    }
  }
}

function gatewayFor(
  ai: FirebaseServices['ai'],
  config: FirebaseServices['config'],
  cloud: boolean,
): { gateway: Gateway; ledger: Ledger } {
  const ledger = createLedger();
  const gateway = createGateway({
    ai,
    ledger,
    config: {
      cloudEnabled: () => cloud && config.isCloudEnabled(),
      cloudModelFast: config.getCloudModelFast,
      deepModels: config.getDeepModels,
      deepThinking: config.getDeepThinking,
      deepTimeoutMs: () => config.getDeepTimeoutS() * 1000,
      ondeviceMaxInputTokens: config.getOndeviceMaxInputTokens,
    },
  });
  return { gateway, ledger };
}

const DESCRIPTION: Record<DeviceMode, string> = {
  mask: `Full shield masking: ${RUNS} runs of every fixture (8 sample and stress, 12 clean), on this device only. No cloud call. About 35 to 45 minutes; keep this tab in front and the Mac awake.`,
  offline: `Offline run on ${PIPELINE_FIXTURES.join(' and ')}: masking, quick read and the lite review with the network off. Turn Wi-Fi off when asked. About 5 minutes.`,
  speed: `Speed: ${PIPELINE_FIXTURES.join(' and ')}, each confirmed at once and after ${REVIEW_DELAY_MS / 1000} s on the Shield screen. Cloud switched off for this run (quick read on device, no deep review). About 8 minutes.`,
};

/** The on-device evaluation page for one mode. */
export default function DeviceEvalPage({ mode }: { mode: DeviceMode }) {
  const params = new URLSearchParams(window.location.search);
  const machine = params.get('machine') ?? '';
  const nanoModel = params.get('nano') ?? 'not given';
  const [lines, setLines] = useState<string[]>([]);
  const [state, setState] = useState<'idle' | 'running' | 'saving' | 'done' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState('');
  const [json, setJson] = useState('');
  const started = useRef(false);
  const log = (l: string) => setLines((prev) => [...prev, l]);

  useEffect(() => {
    let live = true;
    void readDeviceStatus().then(
      (s) =>
        live && log(`Gemini Nano availability: ${s.ok ? s.availability : 'error reading it'}.`),
    );
    return () => {
      live = false;
    };
  }, []);

  const run = async () => {
    if (started.current) return;
    started.current = true;
    setState('running');
    try {
      if (!machine)
        throw new Error('Add ?machine=... to the URL (for example MacBook Air M3 16 GB).');
      const status = await readDeviceStatus();
      if (!status.ok || status.availability !== 'available')
        throw new Error(
          `Gemini Nano is not available here (${status.ok ? status.availability : 'error'}). Open this page in desktop Chrome with the model downloaded.`,
        );
      const { services } = await import('../firebase/boot');
      await services.config.configReady;
      const env: Environment = {
        machine,
        chrome: await chromeVersion(),
        platform: navigator.platform,
        cpuCores: navigator.hardwareConcurrency,
        deviceMemoryGb: (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null,
        nanoModel,
        deviceAvailability: status.availability,
        onlineAtStart: navigator.onLine,
      };
      log(`Environment: ${env.machine}; ${env.chrome}; ${env.cpuCores} cores.`);
      const versions = {
        mask: DEFAULT_MASK_PROMPT_VERSION,
        nameCheck: NAME_CHECK_PROMPT_VERSION,
        quickRead: DEFAULT_QUICK_READ_VERSION,
        liteReview: DEFAULT_LITE_REVIEW_VERSION,
        chunkChars: CHUNK,
      };
      const model = `Gemini Nano (Chrome built-in, ${nanoModel}), ONLY_ON_DEVICE`;

      if (mode === 'mask') {
        const { gateway, ledger } = gatewayFor(services.ai, services.config, false);
        log('Preparing the on-device model…');
        await gateway.prepareDeviceModel();
        const sets: { f: Fixture; set: 'sample' | 'clean' }[] = [
          ...loadFixtures().map((f) => ({ f, set: 'sample' as const })),
          ...loadCleanFixtures().map((f) => ({ f, set: 'clean' as const })),
        ];
        const rows: FullShieldRun[] = [];
        const t0 = now();
        for (let r = 1; r <= RUNS; r++)
          for (const [i, { f, set }] of sets.entries()) {
            const row = await fullShieldOnce(f, set, r, gateway, ledger, CHUNK, now);
            rows.push(row);
            log(
              `Run ${r}/${RUNS} · ${i + 1}/${sets.length} ${f.name}: ${row.recalled}/${row.total}, ${row.falsePositives.length} false pos., shield ${row.shieldLevel}, ${(row.totalMs / 1000).toFixed(0)} s (elapsed ${((now() - t0) / 60000).toFixed(1)} min)`,
            );
          }
        const sample = summariseFullShield(
          rows.filter((r) => r.set === 'sample'),
          RUNS,
        );
        const clean = summariseFullShield(
          rows.filter((r) => r.set === 'clean'),
          RUNS,
        );
        const chunkMs = rows.flatMap((r) => r.chunkMs).sort((a, b) => a - b);
        const results = {
          setup: `Full shield: detectors, Gemini Nano extraction (${versions.mask}) and the name safety net (${versions.nameCheck}), all ONLY_ON_DEVICE, ${RUNS} runs of each fixture, chunk ${CHUNK} characters. Possible names the model rejected are not masked (Full shield behaviour). DATE and MONEY not scored. "Organisation detector added": truth organisations recalled only through detector entities; mask.v2 replaces detector hits before the model sees a chunk, so the model was never asked about these.`,
          environment: env,
          versions,
          sample,
          clean,
          timing: {
            chunks: chunkMs.length,
            medianChunkMs: chunkMs[Math.floor(chunkMs.length / 2)] ?? null,
            maxChunkMs: chunkMs.at(-1) ?? null,
            totalMinutes: Math.round((now() - t0) / 6000) / 10,
          },
          rows,
        };
        const line = (label: string, g: typeof sample) =>
          `${label}: ${g.overall.recalled}/${g.overall.total} (${g.overall.recallPct}%) pooled over ${RUNS} runs; per run ${g.overall.perRunPct.join(', ')}%; false pos. distinct ${g.falsePositives.distinct} (harmful ${g.falsePositives.harmful}); name net added ${g.nameNet.addedPerRun.join('/')}; org detector added ${g.orgDetector.addedPerRun.join('/')}; max spread ${g.stability.maxSpreadPts} pts`;
        setSummary([line('Sample and stress (8)', sample), line('Clean (12)', clean)].join('\n'));
        setJson(JSON.stringify(results));
        setState('saving');
        const path = await save(mode, { model, fixtures: sets.map((s) => s.f.name), results }, log);
        log(`Saved to ${path}.`);
      } else {
        const fixtures = loadFixtures().filter((f) => PIPELINE_FIXTURES.includes(f.name));
        const config = {
          chunkChars: () => CHUNK,
          maxDocChars: services.config.getMaxDocChars,
          promptVersion: services.config.getPromptVersion,
        };
        const runs: PipelineRun[] = [];
        if (mode === 'offline') {
          const { gateway, ledger } = gatewayFor(services.ai, services.config, true);
          log('Preparing the on-device model…');
          await gateway.prepareDeviceModel();
          log(
            'Now turn Wi-Fi off (and unplug any network cable). Waiting for the browser to report offline…',
          );
          while (navigator.onLine) await sleep(500);
          log('Offline. Starting.');
          for (const f of fixtures) {
            const r = await timedPipeline({
              fixture: f,
              scenario: 'offline',
              gateway,
              ledger,
              config,
              online: () => navigator.onLine,
              reviewDelayMs: 0,
              review: true,
              now,
              sleep,
            });
            runs.push(r);
            log(
              `${f.name}: quick read ${r.quickReadRoutes.join('/')}, review ${r.review ? (r.review.lite ? `lite (${r.review.liteReason ?? 'no reason'})` : r.review.route) : 'none'}, ${(r.totalMs / 1000).toFixed(1)} s${r.error ? `, ERROR ${r.error}` : ''}`,
            );
          }
          log('Done. You can turn Wi-Fi back on.');
        } else {
          const { gateway, ledger } = gatewayFor(services.ai, services.config, false);
          log('Preparing the on-device model…');
          await gateway.prepareDeviceModel();
          for (const f of fixtures)
            for (const [scenario, delay] of [
              ['continue at once', 0],
              [`continue after ${REVIEW_DELAY_MS / 1000} s`, REVIEW_DELAY_MS],
            ] as const) {
              const r = await timedPipeline({
                fixture: f,
                scenario,
                gateway,
                ledger,
                config,
                online: () => navigator.onLine,
                reviewDelayMs: delay,
                review: false,
                now,
                sleep,
              });
              runs.push(r);
              log(
                `${f.name} (${scenario}): mask ${(r.maskMs / 1000).toFixed(1)} s, quick read ${r.quickDoneAtConfirm.done}/${r.quickDoneAtConfirm.total} done at continue, wait after continue ${(r.waitAfterContinueMs / 1000).toFixed(1)} s${r.error ? `, ERROR ${r.error}` : ''}`,
              );
            }
        }
        const results = {
          setup:
            mode === 'offline'
              ? 'The real pipeline with the network off after the page loaded (Wi-Fi off, browser reported offline): masking, quick read (PREFER_ON_DEVICE), then the deep review step, which offline becomes the on-device lite review. Masking confirmed as soon as it finished.'
              : `The real pipeline with the cloud switched off for this run (quick read ONLY_ON_DEVICE, the same on-device route the app uses when Gemini Nano is ready; no deep review). Each document confirmed at once and after ${REVIEW_DELAY_MS / 1000} s on the Shield screen. "Wait after continue" runs from "Looks right, continue" until the complete quick read is on screen. Deep review latency is measured by npm run eval:cloud.`,
          environment: env,
          versions,
          runs,
        };
        setSummary(
          runs
            .map(
              (r) =>
                `${r.fixture} (${r.scenario}): mask ${(r.maskMs / 1000).toFixed(1)} s; wait after continue ${(r.waitAfterContinueMs / 1000).toFixed(1)} s; quick read ${r.quickReadRoutes.join('/')}; ${r.review ? `review ${r.review.lite ? 'lite' : r.review.route} ${(r.review.ms / 1000).toFixed(1)} s, ${r.review.flags} flags; ` : ''}cloud calls ${r.cloudCalls}; total ${(r.totalMs / 1000).toFixed(1)} s${r.error ? `; ERROR ${r.error}` : ''}`,
            )
            .join('\n'),
        );
        setJson(JSON.stringify(results));
        setState('saving');
        const path = await save(
          mode,
          { model, fixtures: fixtures.map((f) => f.name), results },
          log,
        );
        log(`Saved to ${path}.`);
      }
      setState('done');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState('error');
    }
  };

  return (
    <main className="mx-auto max-w-[60rem] p-6 font-mono text-[13px] text-fg">
      <h1 className="text-xl font-semibold">Airlock evaluation harness</h1>
      <p className="mt-2 text-fg-2">
        Mode: {mode}. {DESCRIPTION[mode]}
      </p>
      <p className="mt-1 text-fg-2">Machine: {machine || '(add ?machine=… to the URL)'}</p>
      {state === 'idle' && (
        <button
          type="button"
          className="mt-4 rounded border border-line px-3 py-1"
          onClick={() => void run()}
        >
          Run
        </button>
      )}
      <pre className="mt-4 whitespace-pre-wrap">{lines.join('\n')}</pre>
      {error && <p className="mt-4 text-sev-high">Error: {error}</p>}
      <p className="mt-4">State: {state}</p>
      {summary && (
        <>
          <p className="mt-4 font-semibold">Summary (paste this back)</p>
          <textarea
            readOnly
            className="mt-1 h-40 w-full rounded border p-2"
            value={summary}
            aria-label="Summary"
          />
          <button
            type="button"
            className="mt-2 rounded border border-line px-3 py-1"
            onClick={() => void navigator.clipboard.writeText(json)}
          >
            Copy full JSON
          </button>
        </>
      )}
    </main>
  );
}
