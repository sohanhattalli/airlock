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
  coerceBoolean,
  coerceNumber,
  coerceString,
  parseModelList,
  type ConfigKey,
  parseThinkingLevels,
} from '../core/configDefaults';

const remoteConfig = getRemoteConfig(app);
remoteConfig.settings.minimumFetchIntervalMillis = import.meta.env.DEV ? 0 : 3_600_000;
remoteConfig.defaultConfig = { ...CONFIG_DEFAULTS };

export type ConfigFetchStatus = { ok: true; activated: boolean } | { ok: false; error: unknown };

/** Settles once the startup fetch finishes; never rejects, so the app keeps running on defaults. */
export const configReady: Promise<ConfigFetchStatus> = fetchAndActivate(remoteConfig).then(
  (activated) => ({ ok: true, activated }),
  (error: unknown) => {
    console.warn('Remote Config fetch failed; using in-code defaults', error);
    return { ok: false, error };
  },
);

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
/** False means no cloud call may be made (kill switch). */
export function isCloudEnabled(): boolean {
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
