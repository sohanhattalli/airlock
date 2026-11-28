import { useEffect } from 'react';
import { useFirebase } from '../firebaseContext';
import { cn } from '../lib/cn';
import { Button } from '../primitives/Button';
import { Popover, PopoverContent, PopoverTrigger } from '../primitives/Popover';
import {
  downloadDeviceModel,
  landingLabel,
  refreshDeviceModel,
  useDeviceModel,
  type DeviceModelState,
  type DevicePhase,
} from './deviceModel';

const LABEL: Record<DevicePhase, string> = {
  checking: 'Checking device',
  ready: 'On-device ready',
  downloadable: 'Model not downloaded',
  downloading: 'Downloading',
  unavailable: 'On-device unavailable',
};

const SHORT: Record<DevicePhase, string> = {
  checking: 'Checking',
  ready: 'Ready',
  downloadable: 'Not downloaded',
  downloading: 'Downloading',
  unavailable: 'Unavailable',
};

const pct = (p: number | null) => (p === null ? '' : ` ${Math.round(p * 100)}%`);

/**
 * The top bar pill: the on-device model's state, opening a short explainer with the next step.
 * On the landing page it shows only the neutral landingLabel and has no download button.
 */
export function DeviceStatusPill({
  className,
  preview,
  landing = false,
}: {
  className?: string;
  /** /lab/design only: show this state instead of the live one. */
  preview?: DeviceModelState;
  /** The landing page's neutral version. */
  landing?: boolean;
}) {
  const live = useDeviceModel();
  const { phase, progress, error } = preview ?? live;

  // Re-check when the person comes back to the tab, for example after Chrome finished a download.
  useEffect(() => {
    const onFocus = () => void refreshDeviceModel();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  const label = landing
    ? landingLabel(phase).long
    : `${LABEL[phase]}${phase === 'downloading' ? pct(progress) : ''}`;
  const short = landing
    ? landingLabel(phase).short
    : `${SHORT[phase]}${phase === 'downloading' ? pct(progress) : ''}`;
  const dot: DevicePhase = landing && phase !== 'ready' ? 'checking' : phase;

  return (
    <Popover>
      <PopoverTrigger
        className={cn(
          'group inline-flex h-8 items-center gap-2 rounded-full border border-line bg-raised/70 pr-3 pl-2.5 font-mono text-caption tracking-[0.01em] text-fg-2 transition-colors hover:border-line-strong hover:text-fg',
          className,
        )}
        aria-label={`${label}. About the on-device model`}
      >
        <StatusDot phase={dot} progress={progress} />
        <span className="whitespace-nowrap max-sm:hidden" aria-hidden="true">
          {label}
        </span>
        <span className="whitespace-nowrap sm:hidden" aria-hidden="true">
          {short}
        </span>
      </PopoverTrigger>
      <PopoverContent aria-label="On-device model">
        {landing ? (
          <LandingExplainer ready={phase === 'ready'} />
        ) : (
          <>
            <AppDetail phase={phase} progress={progress} error={error} />
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

function AppDetail({
  phase,
  progress,
  error,
}: {
  phase: DevicePhase;
  progress: number | null;
  error: string | null;
}) {
  return (
    <>
      <Explainer phase={phase} progress={progress} />
      {error && (
        <p className="mt-3 text-caption text-sev-high" role="alert">
          The download stopped: {error}
        </p>
      )}
      {phase === 'downloadable' && <DownloadButton />}
    </>
  );
}

function LandingExplainer({ ready }: { ready: boolean }) {
  return (
    <div>
      <p className="text-body font-medium text-fg">
        {ready ? 'The on-device model is ready' : 'The full shield runs in Chrome'}
      </p>
      <p className="mt-1.5 text-caption text-fg-2">
        {ready
          ? 'Gemini Nano runs inside Chrome on this computer. Airlock uses it to find names, IDs and addresses before anything is sent.'
          : 'Airlock finds names, IDs and addresses with Gemini Nano, which runs inside Chrome on desktop. Elsewhere it still masks emails, phone numbers, ID and account numbers, addresses and possible names by pattern. The app shows this computer’s status when you open a contract.'}
      </p>
    </div>
  );
}

function StatusDot({ phase, progress }: { phase: DevicePhase; progress: number | null }) {
  if (phase === 'downloading') {
    const r = 5;
    const c = 2 * Math.PI * r;
    return (
      <svg viewBox="0 0 14 14" className="size-3.5 -rotate-90" aria-hidden="true">
        <circle cx="7" cy="7" r={r} fill="none" stroke="var(--line-strong)" strokeWidth="2" />
        <circle
          cx="7"
          cy="7"
          r={r}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - (progress ?? 0.15))}
          strokeLinecap="round"
          className={progress === null ? 'origin-center animate-spin' : ''}
        />
      </svg>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        'size-2 rounded-full',
        phase === 'ready' &&
          'bg-accent shadow-[0_0_0_3px_var(--accent-wash),0_0_10px_var(--accent)]',
        phase === 'downloadable' && 'bg-sev-medium',
        phase === 'checking' && 'bg-fg-3',
        phase === 'unavailable' && 'border border-fg-3 bg-transparent',
      )}
    />
  );
}

function Explainer({ phase, progress }: { phase: DevicePhase; progress: number | null }) {
  const title = {
    checking: 'Checking the on-device model',
    ready: 'The on-device model is ready',
    downloadable: 'The on-device model is not downloaded yet',
    downloading: `Chrome is downloading the model${pct(progress)}`,
    unavailable: 'The on-device model is unavailable here',
  }[phase];
  const body = {
    checking: 'Asking Chrome whether Gemini Nano can run on this computer.',
    ready:
      'Gemini Nano runs inside Chrome on this computer. Airlock uses it to find names, IDs and addresses and to write the quick read, without sending your document anywhere.',
    downloadable:
      'Chrome downloads Gemini Nano once and keeps it. Until then Airlock masks by pattern only: emails, phone numbers, ID and account numbers, addresses and possible names.',
    downloading:
      'Keep this tab open. When it finishes, masking of names and addresses runs on this computer.',
    unavailable:
      'This browser or computer cannot run Gemini Nano. Airlock still masks emails, phone numbers, ID and account numbers, addresses and possible names by pattern and labels the result "basic shield". Full masking needs Chrome on a supported desktop.',
  }[phase];
  return (
    <div>
      <p className="text-body font-medium text-fg">{title}</p>
      <p className="mt-1.5 text-caption text-fg-2">{body}</p>
      {phase === 'downloading' && progress !== null && (
        <div
          className="mt-3 h-1 overflow-hidden rounded-full bg-overlay"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
        >
          <div
            className="h-full origin-left bg-accent transition-transform duration-300"
            style={{ transform: `scaleX(${progress})` }}
          />
        </div>
      )}
    </div>
  );
}

/** Rendered only inside the open popover, so Firebase starts only when someone may download. */
function DownloadButton() {
  const firebase = useFirebase();
  return (
    <Button
      variant="primary"
      size="sm"
      className="mt-4"
      loading={firebase.status === 'loading'}
      disabled={firebase.status === 'error'}
      onClick={() => {
        if (firebase.status === 'ready') void downloadDeviceModel(firebase.services.gateway);
      }}
    >
      Download the on-device model
    </Button>
  );
}
