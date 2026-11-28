import './appCheck';
import {
  fetchAndActivate,
  getRemoteConfig,
  getValue,
  type ValueSource,
} from 'firebase/remote-config';
import { app } from './app';
import {
  CONFIG_DEFAULTS,
  CONFIG_FETCH_INTERVAL_MS,
  createConfigRefresher,
  DEV_CONFIG_REFRESH_MS,
  coerceBoolean,
  coerceNumber,
  coerceString,
  parseModelList,
  type ConfigKey,
  parseThinkingLevels,
} from '../core/configDefaults';

const remoteConfig = getRemoteConfig(app);
// Production: 5 minutes, so the cloud_enabled kill switch reaches open tabs within minutes.
remoteConfig.settings.minimumFetchIntervalMillis = import.meta.env.DEV
  ? 0
  : CONFIG_FETCH_INTERVAL_MS;
remoteConfig.defaultConfig = { ...CONFIG_DEFAULTS };

export type ConfigFetchStatus = { ok: true; activated: boolean } | { ok: false; error: unknown };

/**
 * The start-up fetch: runs as soon as Firebase starts (the first app screen; the landing page
 * never starts Firebase). Settles when done; never rejects, so the app keeps running on defaults.
 */
export const configReady: Promise<ConfigFetchStatus> = fetchAndActivate(remoteConfig).then(
  (activated) => ({ ok: true, activated }),
  (error: unknown) => {
    console.warn('Remote Config fetch failed; using in-code defaults', error);
    return { ok: false, error };
  },
);

// Later fetches run in the background: whenever a value is read and the last fetch is older than
// the interval, every 5 minutes while the tab is visible, and when the tab becomes visible again.
const refresher = createConfigRefresher(
  () => fetchAndActivate(remoteConfig),
  import.meta.env.DEV ? DEV_CONFIG_REFRESH_MS : CONFIG_FETCH_INTERVAL_MS,
  () => Date.now(),
);
if (typeof window !== 'undefined') {
  window.setInterval(() => {
    if (document.visibilityState === 'visible') refresher.maybeRefresh();
  }, CONFIG_FETCH_INTERVAL_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refresher.maybeRefresh();
  });
}

type StringKey = {
  [K in ConfigKey]: (typeof CONFIG_DEFAULTS)[K] extends string ? K : never;
}[ConfigKey];
type NumberKey = {
  [K in ConfigKey]: (typeof CONFIG_DEFAULTS)[K] extends number ? K : never;
}[ConfigKey];

function str(key: StringKey): string {
  return coerceString(getValue(remoteConfig, key).asString(), CONFIG_DEFAULTS[key]);
}
function num(key: NumberKey): number {
  return coerceNumber(getValue(remoteConfig, key).asString(), CONFIG_DEFAULTS[key]);
}

/** Cloud model for the quick read fallback. */
export function getCloudModelFast(): string {
  return str('cloud_model_fast');
}
/** Deep review and chat models, in order of preference. Falls back to the default list if empty. */
export function getDeepModels(): string[] {
  const list = parseModelList(str('deep_models'));
  return list.length > 0 ? list : parseModelList(CONFIG_DEFAULTS.deep_models);
}
/** Thinking level per deep model from deep_thinking ("gemini-3.8-flash:LOW"). */
export function getDeepThinking(): Record<string, string> {
  return parseThinkingLevels(str('deep_thinking'));
}
/** Maximum chunk size in characters. */
export function getChunkChars(): number {
  return num('chunk_chars');
}
/** Maximum document size in characters. */
export function getMaxDocChars(): number {
  return num('max_doc_chars');
}
/** The prompt set in use, for example "v1". */
export function getPromptVersion(): string {
  return str('prompt_version');
}
/**
 * False means no cloud call may be made (kill switch). The gateway reads this before every cloud
 * attempt; each read also starts a background fetch when the last one is older than the interval.
 */
export function isCloudEnabled(): boolean {
  refresher.maybeRefresh();
  return coerceBoolean(
    getValue(remoteConfig, 'cloud_enabled').asString(),
    CONFIG_DEFAULTS.cloud_enabled,
  );
}
/** Seconds before a deep review call is abandoned for the other deep model. */
export function getDeepTimeoutS(): number {
  return num('deep_timeout_s');
}
/** Maximum follow-up chat turns. */
export function getMaxChatTurns(): number {
  return num('max_chat_turns');
}
/** Safety budget for on-device input tokens. */
export function getOndeviceMaxInputTokens(): number {
  return num('ondevice_max_input_tokens');
}

/** Every config key with the value in effect and where it came from (default or remote). */
export function getConfigSnapshot(): { key: ConfigKey; value: string; source: ValueSource }[] {
  return (Object.keys(CONFIG_DEFAULTS) as ConfigKey[]).map((key) => {
    const v = getValue(remoteConfig, key);
    return { key, value: v.asString(), source: v.getSource() };
  });
}
