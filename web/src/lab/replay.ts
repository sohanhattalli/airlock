// Development only: loads a recorded deep review for a fixture. Imported dynamically behind
// import.meta.env.DEV, so production builds never include it or the recordings.
import type { DeepReviewRaw } from '@shared/schemas/review';
import { recordingFileName, type Recording } from './recordingCheck';

const files = import.meta.glob<Recording>('./recordings/*.json', { import: 'default' });

/** The recording for this fixture as a replayable review, or null if none was recorded. */
export async function loadRecording(
  fixture: string,
): Promise<{ raw: DeepReviewRaw; label: string } | null> {
  const name = recordingFileName(fixture);
  const load = name ? files[`./recordings/${name}`] : undefined;
  if (!load) return null;
  const r = await load();
  return {
    raw: r.review,
    label: `recorded ${r.recordedAt.slice(0, 10)} from ${r.model ?? 'the cloud'} (${r.promptVersion})${r.note ? `, ${r.note}` : ''}`,
  };
}

/** Sends a recording to the dev server, which checks it again and writes it to src/lab/recordings/. */
export async function saveRecording(recording: Recording): Promise<string> {
  const res = await fetch('/__airlock/recordings', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(recording),
  });
  const body = (await res.json()) as { path?: string; error?: string };
  if (!res.ok) throw new Error(body.error ?? `Recording refused (${res.status}).`);
  return body.path ?? '';
}
