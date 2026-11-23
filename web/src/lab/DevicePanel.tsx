import { useEffect, useMemo, useState } from 'react';
import { InferenceMode } from 'firebase/ai';
import { readDeviceStatus, type DeviceAvailability, type DeviceStatus } from '../core/deviceStatus';
import type { FirebaseServices } from '../firebase/boot';
import { chromeMajor, MIN_CHROME } from './chrome';
import { createTextModel } from './labModels';
import { ErrorView, Panel } from './Panel';

type PrepState =
  | { state: 'idle' }
  | { state: 'preparing'; progress: number }
  | { state: 'ready'; ms: number }
  | { state: 'failed'; error: unknown };

const AVAILABILITY_TEXT: Record<DeviceAvailability, string> = {
  available: 'available: the model is downloaded and ready.',
  downloadable: 'downloadable: click Prepare to download it.',
  downloading: 'downloading: click Prepare to follow progress.',
  unavailable: 'unavailable: this device or browser cannot run the on-device model.',
  unsupported: 'unsupported: this browser has no on-device Prompt API.',
};

/** Panel 2: shows on-device availability, prepares the model after a click and shows download progress. */
export function DevicePanel({ services, online }: { services: FirebaseServices; online: boolean }) {
  const model = useMemo(
    () =>
      createTextModel(
        services.ai,
        InferenceMode.PREFER_ON_DEVICE,
        services.config.getCloudModelFast(),
      ),
    [services],
  );
  const [status, setStatus] = useState<DeviceStatus | null>(null);
  const [s, setS] = useState<PrepState>({ state: 'idle' });

  useEffect(() => {
    void readDeviceStatus().then(setStatus);
  }, []);

  const recheck = () => {
    setStatus(null);
    void readDeviceStatus().then(setStatus);
  };

  const prepare = () => {
    const started = performance.now();
    setS({ state: 'preparing', progress: 0 });
    model
      .initializeDeviceModel((p) => setS({ state: 'preparing', progress: p }))
      .then(
        () => setS({ state: 'ready', ms: Math.round(performance.now() - started) }),
        (error: unknown) => setS({ state: 'failed', error }),
      )
      .finally(() => void readDeviceStatus().then(setStatus));
  };

  const pct =
    s.state === 'preparing' ? Math.round(s.progress * 10000) / 100 : s.state === 'ready' ? 100 : 0;
  const chrome = chromeMajor(navigator.userAgent);
  const notAvailable =
    s.state === 'failed' ||
    (status?.ok === true &&
      (status.availability === 'unavailable' || status.availability === 'unsupported'));

  return (
    <Panel title="2. On-device model">
      <p className="text-sm">
        <span className="font-semibold">Availability: </span>
        {status === null && 'checking…'}
        {status?.ok === true && AVAILABILITY_TEXT[status.availability]}
        {status?.ok === false && 'could not be read (see below).'}{' '}
        <button type="button" className="ml-2 rounded border px-2 text-xs" onClick={recheck}>
          Check again
        </button>
      </p>
      {status?.ok === false && <ErrorView error={status.error} online={online} />}
      <p className="mt-1 text-sm">
        <span className="font-semibold">Prepare: </span>
        {s.state === 'idle' && 'not run yet.'}
        {s.state === 'preparing' && `preparing… ${pct}%`}
        {s.state === 'ready' &&
          `finished in ${s.ms} ms. Run ONLY_ON_DEVICE in panel 3 to confirm the route is ON_DEVICE.`}
        {s.state === 'failed' && 'failed (see below).'}
      </p>

      <button
        type="button"
        className="mt-3 rounded bg-slate-900 px-3 py-1.5 text-sm text-white disabled:opacity-50"
        onClick={prepare}
        disabled={s.state === 'preparing'}
      >
        Prepare on-device model
      </button>

      <div
        className="mt-3 h-3 w-full overflow-hidden rounded bg-slate-200"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="On-device model download"
      >
        <div className="h-full bg-emerald-600 transition-all" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1 text-xs text-slate-500">{pct}%</p>

      {notAvailable && (
        <>
          {s.state === 'failed' && <ErrorView error={s.error} online={online} />}
          <div className="mt-3 text-sm">
            <p className="font-semibold">The on-device model is not available. Things to check:</p>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>
                A current Chrome Desktop. The Firebase hybrid docs require version {MIN_CHROME} or
                higher; this browser reports {chrome ?? 'not Chrome'}.
              </li>
              <li>
                At least 22 GB of free disk space on the volume that holds your Chrome profile.
              </li>
              <li>
                The model state at <code className="font-mono">chrome://on-device-internals</code>{' '}
                (paste it into the address bar; the Broker State tab shows errors).
              </li>
              <li>
                The hardware requirements at{' '}
                <a
                  className="text-blue-700 underline"
                  href="https://developer.chrome.com/docs/ai/get-started"
                  target="_blank"
                  rel="noreferrer"
                >
                  developer.chrome.com/docs/ai/get-started
                </a>{' '}
                (macOS 13 or later; a GPU with more than 4 GB of VRAM, or 16 GB of RAM and 4 CPU
                cores).
              </li>
              <li>An unmetered network connection for the first download.</li>
            </ul>
          </div>
        </>
      )}
    </Panel>
  );
}
