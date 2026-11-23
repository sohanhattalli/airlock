import { InferenceMode } from 'firebase/ai';

export const MODES = [
  InferenceMode.PREFER_ON_DEVICE,
  InferenceMode.ONLY_ON_DEVICE,
  InferenceMode.PREFER_IN_CLOUD,
  InferenceMode.ONLY_IN_CLOUD,
] as const;

export type Mode = (typeof MODES)[number];

/** The SDK constant name for an InferenceMode value, for display. */
export function modeName(mode: Mode): string {
  return Object.entries(InferenceMode).find(([, v]) => v === mode)?.[0] ?? mode;
}
