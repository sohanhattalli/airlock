// A Markdown report of one panel 6 run, for pasting back: copying page text skips closed sections.
import type { PipelineState } from '../core/pipeline';
import type { Receipt } from '../core/types';
import { unmaskQuickRead, unmaskReview } from '../core/unmask';

type Done = Extract<PipelineState, { status: 'done' }>;

const s = (ms: number | undefined) => `${((ms ?? 0) / 1000).toFixed(1)} s`;
const cell = (t: string) => t.replace(/\|/g, '\\|').replace(/\s+/g, ' ');

/** Everything panel 6 shows, as Markdown, including the parts inside closed sections. */
export function pipelineReport(
  fixture: string,
  settings: { overlap: boolean; shieldSeconds: number; quickReadVersion: string },
  done: Done,
  receipt: Receipt,
  checks: string[],
): string {
  const { doc } = done;
  const calls = receipt.entries.filter((e) => e.kind === 'call');
  const out = [
    `# ${fixture}: ${settings.overlap ? 'overlapped' : 'sequential'}, quickRead.${settings.quickReadVersion}, ${settings.shieldSeconds} s on the Shield screen`,
    '',
    '## Checks',
    ...checks.map((c) => `- ${c}`),
    '',
    '## Time',
    `Wait after "Looks right, continue": ${s(doc.timings.wait)}. Mask ${s(doc.timings.mask)}, quick read ${s(doc.timings.quickRead)}, deep review ${s(doc.timings.deepReview)}.`,
    '',
    `## Model calls (${calls.length})`,
    '| step | prompt | model | route | ok | finish | thinking | output | limit | 429 | s | error or note |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...calls.map(
      (e) =>
        `| ${e.step} | ${e.promptVersion} | ${e.settings.cloudModel ?? 'on-device'} | ${e.routeUsed ?? '—'} | ${e.ok ? 'yes' : 'no'} | ${e.finishReason ?? '—'} | ${e.usage?.thoughtsTokens ?? '—'} | ${e.usage?.outputTokens ?? '—'} | ${e.settings.maxOutputTokens ?? '—'} | ${e.rateLimit ? `429 retry ${e.rateLimit.retryAfter ?? '?'} ${e.rateLimit.quota ?? ''}` : e.timeout ? `timeout ${Math.round(e.timeout.afterMs / 1000)} s` : '—'} | ${(e.ms / 1000).toFixed(1)} | ${cell(e.error ?? e.note ?? '')} |`,
    ),
    '',
    `## Entities (${doc.map.entities.length}; shield ${doc.map.shieldLevel})`,
    '| placeholder | type | source | masked | value |',
    '| --- | --- | --- | --- | --- |',
    ...doc.map.entities.map(
      (e) =>
        `| ${e.placeholder} | ${e.type} | ${e.source} | ${e.enabled ? 'yes' : 'no'} | ${cell(e.value)} |`,
    ),
    '',
    `## Possible names, not masked (${doc.possibleNames.length})`,
    ...doc.possibleNames.map((c) => `- "${c.text}" in: ${cell(c.sentence)}`),
    '',
    '## Quick read (unmasked)',
    '```json',
    JSON.stringify(unmaskQuickRead(done.quickRead, doc.map), null, 2),
    '```',
    '',
    `## Review (unmasked${done.review.lite ? `, lite: ${done.review.liteReason ?? ''}` : ''})`,
    '```json',
    JSON.stringify(unmaskReview(done.review, doc.map), null, 2),
    '```',
    '',
    '## Receipt',
    `Contract text sent (masked): ${receipt.contractCharsSent}; instructions ${receipt.instructionCharsSent}; other ${receipt.otherCharsSent}; total ${receipt.charsSentToCloud}; document ${receipt.charsDocument}.`,
    '',
    `## Masked text (${doc.maskedText.length} characters)`,
    '```',
    doc.maskedText,
    '```',
  ];
  return out.join('\n');
}
