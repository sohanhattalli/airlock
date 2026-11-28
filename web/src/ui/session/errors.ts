// Plain sentences for every failure a screen can show: what happened, whether anything was sent,
// and what to do next. Whether anything was sent comes from the ledger, never from a guess.
import { ChatLimitError, ChatOfflineError } from '../../core/chat';
import { IngestError } from '../../core/pipeline';
import type { LedgerEntry, Step } from '../../core/types';

export interface Explained {
  title: string;
  body: string;
  /** Whether trying the same thing again can help. */
  retry: boolean;
  /** A short technical reference (status, code), for a bug report; never document content. */
  detail?: string;
}

/**
 * What the ledger says about requests since `since` (ISO time, or all when null) for these steps:
 * "none": nothing left the browser (no call, or only refusals and on-device calls);
 * "reached": the cloud received a request (it answered, refused it, or timed out);
 * "unknown": a request was attempted but failed before any answer (for example a network error).
 */
export type CloudActivity = 'none' | 'reached' | 'unknown';

/** Reads the ledger for the given steps; see CloudActivity. */
export function cloudActivity(
  entries: readonly LedgerEntry[],
  steps: readonly Step[],
  since: string | null = null,
): CloudActivity {
  const mine = entries.filter(
    (e) => steps.includes(e.step) && e.kind === 'call' && (since === null || e.at >= since),
  );
  const cloudCapable = mine.filter((e) => e.modeRequested !== 'ONLY_ON_DEVICE');
  if (
    mine.some(
      (e) =>
        e.routeUsed === 'IN_CLOUD' ||
        e.rateLimit !== undefined ||
        e.timeout !== undefined ||
        /\[(?:4\d\d|5\d\d)\b/.test(e.error ?? ''),
    )
  )
    return 'reached';
  if (cloudCapable.some((e) => e.routeUsed === null && !e.ok)) return 'unknown';
  return 'none';
}

const NOTHING_SENT = 'Nothing about your document was sent.';

/** Shown wherever a cloud step is refused because Remote Config's cloud_enabled is false. */
export const CLOUD_OFF = 'Cloud review is temporarily switched off.';
const MASKED_ONLY = 'Only the masked text was sent.';
const MAYBE_SENT =
  'The masked request may or may not have reached the cloud; it held only masked text.';

const named = (e: unknown, name: string) =>
  e instanceof Error && (e.name === name || e.constructor.name === name);

const sentLine = (a: CloudActivity) =>
  a === 'none' ? NOTHING_SENT : a === 'reached' ? MASKED_ONLY : MAYBE_SENT;

/** A short status/code reference from an SDK or gateway error, without its message text. */
export function errorDetail(error: unknown): string | undefined {
  const e = error as {
    name?: unknown;
    code?: unknown;
    customErrorData?: { status?: unknown };
    info?: { status?: unknown };
  } | null;
  const parts: string[] = [];
  const status = Number(e?.customErrorData?.status ?? e?.info?.status);
  if (Number.isFinite(status) && status > 0) parts.push(`HTTP ${status}`);
  if (typeof e?.code === 'string') parts.push(e.code);
  else if (typeof e?.name === 'string' && e.name !== 'Error') parts.push(e.name);
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

const isAppCheck = (e: unknown) => {
  const x = e as { code?: unknown; message?: unknown; customErrorData?: { status?: unknown } };
  const text = `${String(x?.code ?? '')} ${String(x?.message ?? '')}`;
  return /app ?check|appCheck\//i.test(text);
};

const isNetwork = (e: unknown) => {
  const x = e as { message?: unknown; customErrorData?: { status?: unknown } };
  if (x?.customErrorData?.status !== undefined) return false;
  return (
    (e instanceof TypeError && /fetch|network/i.test(String(x?.message))) ||
    /Failed to fetch|NetworkError|ERR_INTERNET_DISCONNECTED|network/i.test(String(x?.message ?? ''))
  );
};

/**
 * Maps an error to a title and plain sentences that are exactly true: they say what happened and,
 * from `activity` (read from the ledger), whether anything left the device. Never shows a stack.
 */
export function explainError(error: unknown, activity: CloudActivity = 'unknown'): Explained {
  const detail = errorDetail(error);
  const withDetail = (x: Omit<Explained, 'detail'>): Explained => (detail ? { ...x, detail } : x);

  if (error instanceof IngestError)
    return { title: 'This document can’t be read', body: error.message, retry: false };
  if (named(error, 'LeakError'))
    return withDetail({
      title: 'Airlock stopped the send',
      body: `An original detail was still in the outgoing text, so the request was refused before it left. ${NOTHING_SENT} Check the masking and try again.`,
      retry: true,
    });
  if (named(error, 'DeviceUnavailableError'))
    return withDetail({
      title: 'This browser has no on-device model',
      body: `This step only runs on this computer, so it did not run. ${NOTHING_SENT} The Full shield needs Chrome on a supported desktop.`,
      retry: false,
    });
  if (named(error, 'RawRouteError'))
    return withDetail({
      title: 'The step did not run on this device',
      body: 'It must run on this computer, but the model reported a different route, so Airlock discarded the answer. Try again, or reload the page.',
      retry: true,
    });
  if (named(error, 'CloudDisabledError'))
    return withDetail({
      title: CLOUD_OFF,
      body: `${NOTHING_SENT} Masking and the quick read still work on this device.`,
      retry: false,
    });
  if (named(error, 'DailyLimitError'))
    return withDetail({
      title: 'Today’s free cloud review limit has been reached',
      body: `${activity === 'none' ? `Every cloud model had already reached today’s limit, so nothing was tried. ${NOTHING_SENT}` : `The cloud reported today’s free limit. ${MASKED_ONLY}`} Masking and the quick read still work on this device.`,
      retry: false,
    });
  if (named(error, 'CloudBusyError')) {
    const status = Number((error as { info?: { status?: unknown } }).info?.status);
    return withDetail({
      title: 'The cloud model is busy',
      body: `${status >= 500 ? `The cloud model reported high demand (server error ${status}).` : 'The cloud model turned the request away because of its rate limit.'} ${MASKED_ONLY} Try again in a minute.`,
      retry: true,
    });
  }
  if (named(error, 'CloudSlowError') || named(error, 'AbortError') || named(error, 'TimeoutError'))
    return withDetail({
      title: 'The cloud review is slow right now',
      body: `The masked request was sent, but no answer came in time, so Airlock stopped waiting. ${MASKED_ONLY} Try again in a minute.`,
      retry: true,
    });
  if (isAppCheck(error))
    return withDetail({
      title: 'App Check did not accept this browser',
      body: `Firebase App Check refused the request, so nothing was reviewed. ${sentLine(activity === 'reached' ? 'unknown' : activity)} Reload the page and try again.`,
      retry: true,
    });
  if (isNetwork(error))
    return withDetail({
      title: 'The cloud could not be reached',
      body: `A network error stopped the request. ${activity === 'none' ? NOTHING_SENT : MAYBE_SENT} Check the connection and try again.`,
      retry: true,
    });
  if (named(error, 'SchemaError'))
    return withDetail({
      title: 'The answer came back incomplete',
      body: `The reply did not have the expected shape, even after a second try, so nothing broken was shown. ${sentLine(activity)} Try again.`,
      retry: true,
    });
  if (named(error, 'OutputGuardError'))
    return withDetail({
      title: 'Airlock held back the answer',
      body: `The reply broke one of Airlock’s safety rules twice, so it was not shown. ${sentLine(activity)} Try again.`,
      retry: true,
    });
  if (named(error, 'ResponseTooLongError'))
    return withDetail({
      title: 'The review was too long',
      body: `It did not fit in the model’s answer, even with a higher limit, so nothing cut off was shown. ${MASKED_ONLY} Try again in a moment.`,
      retry: true,
    });
  if (named(error, 'BudgetError'))
    return withDetail({
      title: 'A section was too long for the device',
      body: `Airlock splits long sections and tries again. ${NOTHING_SENT} If this stays, try a shorter document.`,
      retry: true,
    });
  if (error instanceof ChatOfflineError)
    return { title: 'You’re offline', body: `${error.message} ${NOTHING_SENT}`, retry: false };
  if (error instanceof ChatLimitError)
    return {
      title: 'Question limit reached',
      body: `${error.message} ${NOTHING_SENT}`,
      retry: false,
    };
  return withDetail({
    title: 'Something went wrong',
    body: `Airlock could not finish this step. ${sentLine(activity)} Try again.`,
    retry: true,
  });
}

/**
 * Plain sentences for a failure to load, save or delete saved reviews (Firestore or this
 * device's store). Never includes the error's message, only its code.
 */
export function explainStorageError(
  error: unknown,
  action: 'load' | 'open' | 'save' | 'delete',
): Explained {
  const detail = errorDetail(error);
  const code = String((error as { code?: unknown } | null)?.code ?? '');
  const what = {
    load: 'Your saved reviews could not be loaded',
    open: 'This saved review could not be opened',
    save: 'This review could not be saved to your history',
    delete: 'Your saved reviews could not be deleted',
  }[action];
  const offline =
    code === 'unavailable' ||
    code === 'firestore/unavailable' ||
    isNetwork(error) ||
    (typeof navigator !== 'undefined' && navigator.onLine === false);
  const body = offline
    ? 'Saved reviews need an internet connection. Check the connection and try again.'
    : named(error, 'LeakError')
      ? 'An original detail was still in it, so Airlock refused to save it. Nothing was saved.'
      : /permission-denied/.test(code)
        ? 'Firebase refused the request. Reload the page and try again.'
        : isAppCheck(error)
          ? 'Firebase App Check did not accept this browser. Reload the page and try again.'
          : 'Try again in a moment.';
  return { title: what, body, retry: !named(error, 'LeakError'), ...(detail ? { detail } : {}) };
}
