// Turns any thrown value into a full, displayable report with likely-cause hints. Pure.

export type Cause = 'appCheck' | 'onDevice' | 'offline';

export const CAUSE_HINTS: Record<Cause, string> = {
  appCheck:
    'App Check token not registered. In development, copy the "AppCheck debug token" line from the ' +
    'browser console into the Firebase console: Security > App Check > Apps > (overflow menu) > ' +
    'Manage debug tokens. A 403 or PERMISSION_DENIED that mentions App Check points here.',
  onDevice:
    'On-device model not downloaded. Use "Prepare on-device model" in panel 2, wait for 100%, then ' +
    'check the model state at chrome://on-device-internals.',
  offline:
    'Offline. Cloud modes need a network connection. Check the DevTools Network tab is not set to Offline.',
};

export interface ErrorReport {
  name: string;
  message: string;
  code?: string;
  /** Every other own property of the error (customErrorData, cause and so on), as JSON text. */
  details?: string;
  /** Causes that match the error text, most likely first. All three hints are still shown. */
  likely: Cause[];
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

/** Builds a report that keeps the error's name, message, code and every other own property. */
export function describeError(error: unknown, online: boolean): ErrorReport {
  const isObj = typeof error === 'object' && error !== null;
  const name = isObj && 'name' in error ? String(error.name) : typeof error;
  const message = isObj && 'message' in error ? String(error.message) : String(error);
  const code = isObj && 'code' in error ? String(error.code) : undefined;

  let details: string | undefined;
  if (isObj) {
    const extra: Record<string, unknown> = {};
    for (const key of Object.getOwnPropertyNames(error)) {
      if (!['name', 'message', 'code', 'stack'].includes(key)) {
        extra[key] = (error as Record<string, unknown>)[key];
      }
    }
    if (Object.keys(extra).length > 0) details = safeJson(extra);
  }

  const text = `${name} ${code ?? ''} ${message} ${details ?? ''}`.toLowerCase();
  const likely: Cause[] = [];
  if (!online || /fetch-error|failed to fetch|network|offline/.test(text)) likely.push('offline');
  if (/app ?check|appcheck|403|permission_denied|permission-denied/.test(text))
    likely.push('appCheck');
  if (/on-device|on device|ondevice|languagemodel|only_on_device|unavailable|download/.test(text)) {
    likely.push('onDevice');
  }

  const report: ErrorReport = { name, message, likely };
  if (code !== undefined) report.code = code;
  if (details !== undefined) report.details = details;
  return report;
}
