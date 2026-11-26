// Remote Config keys and in-code defaults (docs/SPEC.md section 6). Pure TypeScript.

/** In-code defaults; the app runs on these whenever Remote Config cannot be fetched. */
export const CONFIG_DEFAULTS = {
  cloud_model_fast: 'gemini-3.5-flash-lite',
  cloud_model_deep: 'gemini-3.8-flash',
  /** Used once if the deep model returns 429 (rate limit or quota). */
  cloud_model_deep_fallback: 'gemini-4-hydrogen',
  chunk_chars: 2500,
  max_doc_chars: 60000,
  prompt_version: 'v1',
  cloud_enabled: true,
  /** Seconds a deep model may take before it is abandoned and the other deep model is tried. */
  deep_timeout_s: 60,
  max_chat_turns: 10,
  ondevice_max_input_tokens: 6000,
} as const;

export type ConfigKey = keyof typeof CONFIG_DEFAULTS;

/** Returns the raw value as a finite number, or the fallback when it is empty or not numeric. */
export function coerceNumber(raw: string, fallback: number): number {
  if (raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

/** Returns true or false for the usual spellings, or the fallback for anything else. */
export function coerceBoolean(raw: string, fallback: boolean): boolean {
  const v = raw.trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(v)) return true;
  if (['false', '0', 'no', 'off'].includes(v)) return false;
  return fallback;
}

/** Returns the raw value, or the fallback when it is empty. */
export function coerceString(raw: string, fallback: string): string {
  return raw.trim() === '' ? fallback : raw;
}
