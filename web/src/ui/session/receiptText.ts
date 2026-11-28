// The receipt as plain text, for "Copy receipt" and "Download receipt (.txt)". Pure. It holds what
// was sent (masked text only) and counts; original values appear nowhere in it.
import { maskedLabel, promptVersionsUsed, splitPayload } from '../../core/receipt';
import { detailsKeptOnDevice } from '../../core/shieldView';
import type { EntityMap, LedgerEntry, Receipt } from '../../core/types';

const STEP: Record<string, string> = {
  mask: 'Mask',
  transcribe: 'Transcribe photo',
  quickRead: 'Quick read',
  deepReview: 'Deep review',
  liteReview: 'Lite review',
  chat: 'Chat',
  diagnostic: 'Diagnostic',
};

/** The step's plain name. */
export const stepName = (step: string): string => STEP[step] ?? step;

/**
 * The model that answered, or for a failed or timed-out call the model that was tried: Gemini
 * Nano on the device, the named cloud model, or both when the mode allowed either. A dash only
 * for refusals and events, where no model was called.
 */
export function modelName(e: LedgerEntry): string {
  if (e.routeUsed === 'ON_DEVICE') return 'Gemini Nano';
  if (e.routeUsed === 'IN_CLOUD') return e.settings.cloudModel ?? 'Cloud model';
  if (e.kind !== 'call') return '—';
  const cloud = e.timeout?.model ?? e.rateLimit?.model ?? e.settings.cloudModel;
  if (e.modeRequested === 'ONLY_ON_DEVICE') return 'Gemini Nano';
  if (e.modeRequested === 'ONLY_IN_CLOUD') return cloud ?? 'Cloud model';
  return cloud ? `Gemini Nano or ${cloud}` : 'Gemini Nano';
}

/** How a failed call ended, briefly: "timed out", "rate limited (429)", "HTTP 500" or "failed". */
export function failureKind(e: LedgerEntry): string {
  if (e.timeout) return `timed out after ${Math.round(e.timeout.afterMs / 1000)} s`;
  if (e.rateLimit) return `rate limited (${e.rateLimit.status})`;
  const status = /\[(\d{3})\b/.exec(e.error ?? '')?.[1];
  return status ? `HTTP ${status}` : 'failed';
}

/** A readable receipt: headline numbers, every step, then each cloud payload exactly as sent. */
export function receiptText(
  r: Receipt,
  map: EntityMap,
  title: string,
  saved?: { promptVersion: string; detailsKept: number },
): string {
  const versions = saved ? saved.promptVersion : promptVersionsUsed(r.entries).join(' ');
  const models = modelsUsed(r.entries);
  const lines = [
    `Airlock privacy receipt: ${title}`,
    '',
    `Shield level: ${r.shieldLevel === 'full' ? 'Full shield' : 'Basic shield'}`,
    saved
      ? `Details kept on the original device: ${saved.detailsKept}`
      : `Details kept on this device: ${detailsKeptOnDevice(map)}`,
    `Contract characters sent to the cloud (${maskedLabel(r.unmaskedByChoice)}): ${r.contractCharsSent}`,
    `Instruction characters sent: ${r.instructionCharsSent}`,
    `Other characters sent (questions, earlier review): ${r.otherCharsSent}`,
    `All characters sent to the cloud: ${r.charsSentToCloud}`,
    `Prompt versions: ${versions || '—'}`,
    `Models: ${models.length > 0 ? models.join(', ') : saved ? 'recorded on the original device' : '—'}`,
    '',
    'Steps:',
  ];
  if (saved)
    lines.push(
      'The step-by-step log and the exact text sent are stored only on the device where this review was created.',
    );
  for (const e of r.entries) {
    if (e.kind === 'event') {
      lines.push(`- ${stepName(e.step)}: note: ${e.note ?? ''}`);
      continue;
    }
    lines.push(
      `- ${stepName(e.step)} | asked ${e.modeRequested} | ran ${e.kind === 'blocked' ? 'nowhere (blocked, nothing sent)' : (e.routeUsed ?? 'no answer')} | ${e.kind === 'call' && e.routeUsed === null ? `tried ${modelName(e)}` : modelName(e)} | ${(e.ms / 1000).toFixed(1)} s${e.ok ? '' : ` | ${e.kind === 'call' ? failureKind(e) : 'failed'}`}`,
    );
  }
  const cloud = r.entries.filter((e) => e.routeUsed === 'IN_CLOUD');
  lines.push('', 'Exactly what was sent:');
  if (cloud.length === 0 && !saved) lines.push('Nothing was sent to the cloud.');
  cloud.forEach((e, i) => {
    lines.push('', `--- ${i + 1}. ${stepName(e.step)} (${e.charsIn} characters) ---`);
    for (const p of splitPayload(e.payload)) lines.push(`[${p.kind}]`, p.text);
  });
  lines.push(
    '',
    'On-device steps never left the browser.',
    'Airlock helps you understand a document. It is not legal advice.',
  );
  return lines.join('\n');
}

/** Distinct models that answered, in the order first used: "Gemini Nano" and cloud model names. */
export function modelsUsed(entries: readonly LedgerEntry[]): string[] {
  return [
    ...new Set(entries.filter((e) => e.kind === 'call' && e.routeUsed !== null).map(modelName)),
  ];
}
