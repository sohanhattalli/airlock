// Remote Config keys and in-code defaults (docs/SPEC.md section 6). Pure TypeScript.

/** In-code defaults; the app runs on these whenever Remote Config cannot be fetched. */
export const CONFIG_DEFAULTS = {
  cloud_model_fast: 'gemini-3.5-flash-lite',
  /**
   * Deep review and chat models, in order, comma-separated. The free-tier ("billing not required")
   * general-use models that support structured output, per the Firebase AI Logic models page.
   * Flash-Lite only: gemini-3.8-flash at LOW thinking did not complete within 35 s: 0 of 7 in the
   * evaluation (EVAL.md), plus 2 live timeouts on Nov 28 (free tier). The chain code stays: Remote
   * Config can list more models.
   */
  deep_models: 'gemini-3.5-flash-lite',
  /**
   * Thinking level per deep model, "model:LEVEL" pairs, comma-separated. Models not listed use
   * the built-in level for their family (gateway.deepThinkingLevel).
   */
  deep_thinking: 'gemini-3.8-flash:LOW',
  chunk_chars: 2500,
  max_doc_chars: 60000,
  prompt_version: 'v1',
  cloud_enabled: true,
  /** Seconds a deep model may take before it is abandoned and the other deep model is tried. */
  deep_timeout_s: 35,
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

/** Splits a comma-separated model list, trimming spaces and dropping empty and repeated names. */
export function parseModelList(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(',')
        .map((m) => m.trim())
        .filter((m) => m !== ''),
    ),
  ];
}

/** Returns the raw value, or the fallback when it is empty. */
export function coerceString(raw: string, fallback: string): string {
  return raw.trim() === '' ? fallback : raw;
}

const LEVELS = new Set(['MINIMAL', 'LOW', 'MEDIUM', 'HIGH']);

/**
 * Parses deep_thinking ("gemini-3.8-flash:LOW, gemini-4-hydrogen:HIGH") into model → level.
 * Entries with an unknown level or no model are ignored; level names are case-insensitive.
 */
export function parseThinkingLevels(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of raw.split(',')) {
    const [model, level] = pair.split(':').map((x) => x.trim());
    if (model && level && LEVELS.has(level.toUpperCase())) out[model] = level.toUpperCase();
  }
  return out;
}

/**
 * Production Remote Config fetch interval: 5 minutes, so the cloud_enabled kill switch reaches
 * open tabs within minutes. Development fetches every time the app starts (0).
 */
export const CONFIG_FETCH_INTERVAL_MS = 5 * 60_000;
/** How often a development build re-fetches while it runs. */
export const DEV_CONFIG_REFRESH_MS = 60_000;

export interface ConfigRefresher {
  /** Starts a background fetch if the last one began at least intervalMs ago and none is running. */
  maybeRefresh(): void;
  /** Resolves when the running fetch (if any) has settled. */
  settled(): Promise<void>;
}

/**
 * Throttles background Remote Config fetches: at most one at a time, and none within intervalMs
 * of the previous one (the start-up fetch counts). fetch must never reject the app: its errors
 * are swallowed here, so the app keeps the values it has.
 */
export function createConfigRefresher(
  fetch: () => Promise<unknown>,
  intervalMs: number,
  now: () => number,
): ConfigRefresher {
  let last = now();
  let running: Promise<void> | null = null;
  return {
    maybeRefresh() {
      if (running || now() - last < intervalMs) return;
      last = now();
      running = fetch()
        .then(
          () => undefined,
          () => undefined,
        )
        .finally(() => {
          running = null;
        });
    },
    settled: () => running ?? Promise.resolve(),
  };
}
