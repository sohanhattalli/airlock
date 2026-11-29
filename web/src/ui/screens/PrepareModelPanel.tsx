import { Cpu, Download } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../primitives/Button';
import type { Gateway } from '../../core/gateway';
import { downloadDeviceModel, useDeviceModel } from '../shell/deviceModel';

const SEEN = 'airlock-model-intro';

const seen = () => {
  try {
    return localStorage.getItem(SEEN) === '1';
  } catch {
    return false;
  }
};
const markSeen = () => {
  try {
    localStorage.setItem(SEEN, '1');
  } catch {
    // Storage blocked: the panel may show again next visit.
  }
};

/**
 * First visit only: one step to prepare Gemini Nano, with download progress, or to continue with
 * the Basic shield. Hidden when the model is already ready or the panel was dismissed before.
 */
export function PrepareModelPanel({ gateway }: { gateway: Gateway | null }) {
  const { phase, progress, error } = useDeviceModel();
  const [hidden, setHidden] = useState(seen);
  useEffect(() => {
    if (phase === 'ready' && !hidden) {
      markSeen();
    }
  }, [phase, hidden]);
  if (hidden || phase === 'ready' || phase === 'checking') return null;

  const dismiss = () => {
    markSeen();
    setHidden(true);
  };
  const pct = progress === null ? null : Math.round(progress * 100);

  return (
    <section
      aria-labelledby="prepare-title"
      className="surface mx-auto mb-8 flex max-w-[46rem] flex-col gap-4 rounded-card p-5 sm:flex-row sm:items-start"
    >
      <span className="grid size-10 shrink-0 place-items-center rounded-control bg-accent-wash text-accent-ink">
        <Cpu className="size-5" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 id="prepare-title" className="text-body font-semibold text-fg">
          {phase === 'unavailable'
            ? 'This browser can’t run the on-device model'
            : 'Prepare the on-device model'}
        </h2>
        <p className="mt-1 text-caption text-fg-2">
          {phase === 'unavailable'
            ? 'Airlock will use the Basic shield: emails, phone numbers, ID and account numbers, addresses and possible names are masked by pattern, and you check the possible names before anything is sent. The Full shield needs Chrome on a supported desktop.'
            : 'Chrome downloads Gemini Nano once and keeps it. Your name, ID and address are masked on this device before anything is sent. You check every one.'}
        </p>
        {phase === 'downloading' && (
          <div className="mt-3">
            <div
              className="h-1.5 overflow-hidden rounded-full bg-overlay"
              role="progressbar"
              aria-label="Downloading the on-device model"
              aria-valuemin={0}
              aria-valuemax={100}
              {...(pct !== null ? { 'aria-valuenow': pct } : {})}
            >
              <div
                className="h-full origin-left bg-accent transition-transform duration-300"
                style={{ transform: `scaleX(${progress ?? 0.08})` }}
              />
            </div>
            <p className="mt-1.5 font-mono text-caption text-fg-2">
              {pct === null ? 'Downloading…' : `Downloading ${pct}%`}. Keep this tab open.
            </p>
          </div>
        )}
        {error && (
          <p className="mt-2 text-caption text-sev-high" role="alert">
            The download stopped: {error}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {phase === 'downloadable' && (
            <Button
              size="sm"
              variant="primary"
              disabled={!gateway}
              onClick={() => gateway && void downloadDeviceModel(gateway)}
            >
              <Download className="size-3.5" aria-hidden="true" />
              Download the model
            </Button>
          )}
          <Button
            size="sm"
            variant={phase === 'unavailable' ? 'secondary' : 'ghost'}
            onClick={dismiss}
          >
            Continue with Basic shield
          </Button>
        </div>
      </div>
    </section>
  );
}
