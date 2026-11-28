import { Clock, Cloud, CloudOff, Cpu, Hourglass, Sparkles, WifiOff } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { PipelineState } from '../../core/pipeline';
import { Button } from '../primitives/Button';
import { CLOUD_OFF, cloudActivity, explainError } from '../session/errors';
import type { Session } from '../session/store';
import { AirlockDialog } from './AirlockDialog';
import { ErrorPanel, LiveAnnouncer, SkeletonLines } from './parts';
import { ReviewResults } from './ReviewResults';
import { useElapsed, formatSeconds, samplePair, busyWait, reviewOf } from './lib';

const named = (e: unknown, n: string) => e instanceof Error && e.name === n;

/**
 * The deep review in every state: not started, confirming (the airlock dialog), working, busy,
 * daily limit, slow, offline, failed, and the result itself.
 */
export function DeepReviewPanel({
  session,
  state,
  online,
  located,
  onShow,
}: {
  session: Session;
  state: PipelineState;
  online: boolean;
  located: ReadonlySet<number>;
  onShow: (flag: number) => void;
}) {
  const pipeline = session.pipeline;
  const doc = 'doc' in state && state.doc ? state.doc : null;
  const review = reviewOf(state, doc?.map ?? null);
  // The dialog shows the answer as it came back (masked) and restores it itself.
  const rawReview =
    state.status === 'done' ? state.review : state.status === 'reviewing' ? state.review : null;
  const [dialog, setDialog] = useState<{ open: boolean; key: number; prompt: string }>({
    open: false,
    key: 0,
    prompt: '',
  });
  // When the last send started, so error messages describe only what that attempt did.
  const [since, setSince] = useState<string | null>(null);
  // True while a lite review the person asked for runs, so the working card does not say "cloud".
  const [liteAsked, setLiteAsked] = useState(false);
  const working =
    (state.status === 'reviewing' && !state.review) || state.status === 'deepReviewing';
  const activity = doc
    ? cloudActivity(
        session.services.ledger.entriesFor(doc.docId),
        ['deepReview', 'liteReview'],
        since,
      )
    : 'unknown';
  const stateError =
    state.status === 'error' || state.status === 'deepBlocked' ? state.error : null;
  const explained = stateError !== null ? explainError(stateError, activity) : null;
  const seconds = useElapsed(working);

  /** Asks the pipeline for the confirm step and opens the dialog on exactly that prompt. */
  const ask = () => {
    setLiteAsked(false);
    try {
      pipeline.requestDeepReview();
    } catch {
      return; // Not allowed in this state (for example the masking is not confirmed yet).
    }
    const s = pipeline.getState();
    if (s.status === 'awaitingDeepConfirm')
      setDialog((d) => ({ open: true, key: d.key + 1, prompt: s.toSend.prompt }));
  };
  const send = () => {
    setSince(new Date().toISOString());
    // Offline, the review runs on this device: there is no crossing to show.
    if (!online) setDialog((d) => ({ ...d, open: false }));
    pipeline.confirmDeepReview().catch(() => undefined);
  };
  const cancel = () => {
    setDialog((d) => ({ ...d, open: false }));
    if (pipeline.getState().status === 'awaitingDeepConfirm') pipeline.cancelDeepReview();
  };
  const close = useCallback(() => setDialog((d) => ({ ...d, open: false })), []);
  const retry = () => {
    if (pipeline.getState().status !== 'error') return;
    pipeline.retryAfterDeepError();
    ask();
  };
  const runLite = () => {
    setSince(new Date().toISOString());
    setLiteAsked(true);
    pipeline.runLiteInstead().catch(() => undefined);
  };
  /** After every deep model was busy or too slow: the on-device lite review, at the person's request. */
  const runLiteAfterError = () => {
    if (pipeline.getState().status !== 'error') return;
    setSince(new Date().toISOString());
    setLiteAsked(true);
    pipeline.runLiteAfterDeepError().catch(() => undefined);
  };
  const runFull = () => {
    pipeline.reopenForFullReview();
    ask();
  };

  // Remote Config kill switch: the deep review is refused before anything is sent.
  const cloudOff = !session.services.config.cloudEnabled();

  const failed =
    state.status === 'error' || state.status === 'deepBlocked' || (review !== null && review.lite);

  const dialogNode = doc && (
    <AirlockDialog
      key={dialog.key}
      open={dialog.open}
      prompt={dialog.prompt}
      map={doc.map}
      answered={rawReview && !rawReview.lite ? rawReview : null}
      failed={failed}
      sample={samplePair(doc.map)}
      onSend={send}
      onCancel={cancel}
      onClose={close}
    />
  );

  let body: ReactNode;
  if (review) {
    body = (
      <ReviewResults
        review={review}
        located={located}
        onShow={onShow}
        onRunFull={runFull}
        canRunFull={review.lite && online && !cloudOff && !session.saved && state.status === 'done'}
      />
    );
  } else if (state.status === 'awaitingShieldReview') {
    body = (
      <Card icon={<Sparkles />} title="Check the masking first">
        <p>The deep review runs after you confirm what is masked.</p>
        <Button asChild variant="secondary" className="mt-4">
          <Link to={`/shield/${session.id}`}>Back to the masking</Link>
        </Button>
      </Card>
    );
  } else if ((state.status === 'quickReading' || state.status === 'quickReadDone') && cloudOff) {
    body = (
      <Card icon={<CloudOff />} title={CLOUD_OFF} tone="warn">
        <p>
          The deep review and chat need the cloud, so they are not available right now. Nothing was
          sent. The quick read still runs on this device.
        </p>
      </Card>
    );
  } else if (state.status === 'quickReading' || state.status === 'quickReadDone') {
    body = (
      <Card icon={<Cloud />} title="Deep review">
        <p>
          Gemini in the cloud reads the whole contract, masked, and points out clauses worth asking
          about. You see exactly what will be sent before anything leaves.
        </p>
        {!online && (
          <p className="mt-3 flex items-start gap-2 text-fg">
            <WifiOff className="mt-1 size-4 shrink-0" aria-hidden="true" />
            You’re offline, so it will run as a lite review on this device instead.
          </p>
        )}
        <Button variant="primary" className="mt-5" onClick={ask}>
          Run deep review
        </Button>
      </Card>
    );
  } else if (state.status === 'awaitingDeepConfirm') {
    body = (
      <Card icon={<Cloud />} title="Waiting for you">
        <p>Check the text that will be sent, then send it or cancel.</p>
        <Button
          variant="secondary"
          className="mt-4"
          onClick={() => setDialog((d) => ({ ...d, open: true }))}
        >
          Show what will be sent
        </Button>
      </Card>
    );
  } else if (working) {
    body = (
      <Card
        icon={online && !liteAsked ? <Cloud /> : <Cpu />}
        title={online && !liteAsked ? 'Reviewing in the cloud' : 'Lite review on this device'}
      >
        <p>
          {liteAsked
            ? 'A shorter review is running here, one section at a time. Nothing more is sent to the cloud.'
            : online
              ? 'Gemini is reading the masked contract. This usually takes 20 to 60 seconds.'
              : 'You’re offline, so a shorter review is running here, one section at a time.'}
        </p>
        <p className="mt-3 font-mono text-caption text-fg-2 tabular-nums">
          <Clock className="mr-1.5 inline size-3.5 align-[-2px]" aria-hidden="true" />
          {formatSeconds(seconds)}
        </p>
        <div className="mt-4">
          <SkeletonLines lines={4} />
        </div>
      </Card>
    );
  } else if (
    state.status === 'deepBlocked' ||
    (state.status === 'error' && named(state.error, 'DailyLimitError'))
  ) {
    body = (
      <Card
        icon={<Hourglass />}
        title="Today’s free cloud review limit has been reached"
        tone="warn"
      >
        <p>{explained?.body}</p>
        {state.status === 'deepBlocked' ? (
          <Button variant="primary" className="mt-5" onClick={runLite}>
            <Cpu className="size-4" aria-hidden="true" />
            Run the lite review on this device
          </Button>
        ) : (
          <Button variant="secondary" className="mt-5" onClick={retry}>
            Try again
          </Button>
        )}
      </Card>
    );
  } else if (state.status === 'error' && named(state.error, 'CloudBusyError')) {
    body = (
      <BusyCard
        key={String(state.error)}
        wait={busyWait(state.error)}
        title={explained?.title ?? 'The cloud model is busy'}
        text={explained?.body ?? ''}
        onRetry={retry}
        onLite={runLiteAfterError}
      />
    );
  } else if (state.status === 'error' && named(state.error, 'CloudSlowError')) {
    body = (
      <Card icon={<CloudOff />} title="The cloud review is slow right now" tone="warn">
        <p>{explained?.body}</p>
        <p className="mt-3">{LITE_OFFER}</p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Button variant="secondary" onClick={retry}>
            Try again
          </Button>
          <LiteButton onClick={runLiteAfterError} />
        </div>
      </Card>
    );
  } else if (state.status === 'error') {
    const deep = ['reviewing', 'deepReviewing', 'awaitingDeepConfirm'].includes(state.during);
    body = (
      <ErrorPanel
        error={state.error}
        activity={activity}
        {...(deep && explainError(state.error).retry ? { onRetry: retry } : {})}
        extra={
          !deep ? (
            <Button asChild size="sm" variant="ghost">
              <Link to="/start">Start again</Link>
            </Button>
          ) : undefined
        }
      />
    );
  } else {
    body = <SkeletonLines lines={4} />;
  }

  const announce = review
    ? `${review.lite ? 'Lite review' : 'Deep review'} ready: ${review.flags.length} points.`
    : state.status === 'deepBlocked'
      ? 'The cloud review limit for today has been reached.'
      : '';

  return (
    <section aria-labelledby="deep-title">
      <h2 id="deep-title" className="mb-4 text-title font-semibold text-fg">
        {review?.lite ? 'Lite review' : 'Deep review'}
      </h2>
      {body}
      {dialogNode}
      <LiveAnnouncer message={announce} />
    </section>
  );
}

function Card({
  icon,
  title,
  tone,
  children,
}: {
  icon: ReactNode;
  title: string;
  tone?: 'warn';
  children: ReactNode;
}) {
  return (
    <div
      className={`surface rounded-card p-5 sm:p-6 ${tone === 'warn' ? 'border-sev-medium/50' : ''}`}
    >
      <p className="flex items-center gap-2 text-body font-semibold text-fg [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-fg-3">
        {icon}
        {title}
      </p>
      <div className="mt-2 text-body text-fg-2">{children}</div>
    </div>
  );
}

/** Offered after the cloud review was busy or too slow; the lite review sends nothing to the cloud. */
const LITE_OFFER =
  'Or run a shorter lite review on this device now. Nothing more is sent to the cloud.';

function LiteButton({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="secondary" onClick={onClick}>
      <Cpu className="size-4" aria-hidden="true" />
      Run the lite review on this device
    </Button>
  );
}

/** Per-minute busy: a countdown, then the retry button; the lite review is offered at once. */
function BusyCard({
  wait,
  title,
  text,
  onRetry,
  onLite,
}: {
  wait: number;
  title: string;
  text: string;
  onRetry: () => void;
  onLite: () => void;
}) {
  const [left, setLeft] = useState(wait);
  useEffect(() => {
    if (left <= 0) return;
    const t = window.setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => window.clearTimeout(t);
  }, [left]);
  return (
    <Card icon={<Hourglass />} title={title} tone="warn">
      <p>{text}</p>
      <p className="mt-3">{LITE_OFFER}</p>
      <div className="mt-5 flex flex-wrap gap-3">
        <Button variant="secondary" disabled={left > 0} onClick={onRetry}>
          {left > 0 ? `Try again in ${left} s` : 'Try again'}
        </Button>
        <LiteButton onClick={onLite} />
      </div>
    </Card>
  );
}
