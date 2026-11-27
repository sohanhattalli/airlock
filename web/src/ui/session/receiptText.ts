// The receipt as plain text, for "Copy receipt" and "Download receipt (.txt)". Pure. It holds what
// was sent (masked text only) and counts; original values appear nowhere in it.
import { splitPayload } from '../../core/receipt';
import type { LedgerEntry, Receipt } from '../../core/types';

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

/** Which model answered: Gemini Nano on the device, the named cloud model, or a dash. */
export function modelName(e: LedgerEntry): string {
  if (e.routeUsed === 'ON_DEVICE') return 'Gemini Nano';
  if (e.routeUsed === 'IN_CLOUD') return e.settings.cloudModel ?? 'Cloud model';
  return '—';
}

/** Total details withheld across types. */
export function withheldTotal(r: Receipt): number {
  return Object.values(r.withheldByType).reduce((a, n) => a + (n ?? 0), 0);
}

/** A readable receipt: headline numbers, every step, then each cloud payload exactly as sent. */
export function receiptText(r: Receipt, title: string): string {
  const lines = [
    `Airlock privacy receipt: ${title}`,
    '',
    `Shield level: ${r.shieldLevel === 'full' ? 'Full shield' : 'Basic shield'}`,
    `Details kept on this device: ${withheldTotal(r)}`,
    `Contract characters sent to the cloud (masked): ${r.contractCharsSent}`,
    `Instruction characters sent: ${r.instructionCharsSent}`,
    `Other characters sent (questions, earlier review): ${r.otherCharsSent}`,
    `All characters sent to the cloud: ${r.charsSentToCloud}`,
    '',
    'Steps:',
  ];
  for (const e of r.entries) {
    if (e.kind === 'event') {
      lines.push(`- ${stepName(e.step)}: note: ${e.note ?? ''}`);
      continue;
    }
    lines.push(
      `- ${stepName(e.step)} | asked ${e.modeRequested} | ran ${e.kind === 'blocked' ? 'nowhere (blocked, nothing sent)' : (e.routeUsed ?? 'no answer')} | ${modelName(e)} | ${(e.ms / 1000).toFixed(1)} s${e.ok ? '' : ' | failed'}`,
    );
  }
  const cloud = r.entries.filter((e) => e.routeUsed === 'IN_CLOUD');
  lines.push('', 'Exactly what was sent:');
  if (cloud.length === 0) lines.push('Nothing was sent to the cloud.');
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
