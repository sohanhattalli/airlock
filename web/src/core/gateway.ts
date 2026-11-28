// The model gateway: the only module that creates models or calls them (AGENTS.md R4b).
// Every call is checked (kill switch, leak, budget, route) and written to the ledger.
import {
  FinishReason,
  getGenerativeModel,
  InferenceMode,
  Schema,
  ThinkingLevel,
  type AI,
  type Content,
  type HybridParams,
  type LanguageModelExpected,
} from 'firebase/ai';
import { validate, type NamedSchema, type SchemaDef } from '@shared/schemas/def';
import { maskSchema } from '@shared/schemas/mask';
import { hasOnDeviceApi, readDeviceStatus, type DeviceStatus } from './deviceStatus';
import type { Ledger, NewLedgerEntry } from './ledger';
import { dailyResetAt, isPerDay, memorySkips, type ModelSkips } from './modelSkips';
import { findLeaks } from './mask';
import { toRoute } from './route';
import type { EntityMap, ModeRequested, ModelSettings, Route, Step, TokenUsage } from './types';

// ---------- errors ----------

/** Base class for every refusal or failure the gateway raises itself. */
export class GatewayError extends Error {
  constructor(name: string, message: string) {
    super(message);
    this.name = name;
  }
}

/** The kill switch (cloud_enabled) is off and the step can only be answered through the cloud route. */
export class CloudDisabledError extends GatewayError {
  constructor(step: Step) {
    super(
      'CloudDisabledError',
      `Cloud processing is switched off (cloud_enabled = false), and step "${step}" needs the cloud. Nothing was sent.`,
    );
  }
}

/** The prompt still contains an original value. Names placeholders only, never values. */
export class LeakError extends GatewayError {
  readonly placeholders: string[];
  constructor(placeholders: string[]) {
    super(
      'LeakError',
      `Prompt still contains original values for ${placeholders.join(', ')}. Nothing was sent.`,
    );
    this.placeholders = placeholders;
  }
}

/** A raw-input step (mask, transcribe) did not run on-device. The response was discarded. */
export class RawRouteError extends GatewayError {
  constructor(step: Step, route: Route | null) {
    super(
      'RawRouteError',
      `Step "${step}" must run ON_DEVICE but the route was ${route ?? 'not reported'}. Response discarded.`,
    );
  }
}

/** The response did not match the step's schema after one retry. */
export class SchemaError extends GatewayError {
  constructor(step: Step, reason: string) {
    super(
      'SchemaError',
      `Step "${step}" returned output that does not match its schema twice: ${reason}`,
    );
  }
}

/** The estimated input is over the on-device budget. Nothing was sent; re-chunk smaller and retry. */
export class BudgetError extends GatewayError {
  readonly estimatedTokens: number;
  readonly budget: number;
  constructor(estimatedTokens: number, budget: number) {
    super(
      'BudgetError',
      `Estimated ${estimatedTokens} input tokens exceeds the on-device budget of ${budget}.`,
    );
    this.estimatedTokens = estimatedTokens;
    this.budget = budget;
  }
}

/** The response broke an output guard rule twice (for example an unknown placeholder). */
export class OutputGuardError extends GatewayError {
  readonly rule: string;
  constructor(step: Step, rule: string) {
    super(
      'OutputGuardError',
      `Step "${step}" returned output that broke a safety rule twice: ${rule}`,
    );
    this.rule = rule;
  }
}

/** The response stopped at the output limit even after one retry with a higher limit. */
export class ResponseTooLongError extends GatewayError {
  constructor(step: Step, maxOutputTokens: number | null) {
    super(
      'ResponseTooLongError',
      step === 'deepReview'
        ? `The review was too long to finish within ${maxOutputTokens ?? 'the'} output tokens, even after one retry with a higher limit. Nothing was shown, so you never see a cut-off review.`
        : `The ${step} response was too long to finish within ${maxOutputTokens ?? 'the'} output tokens, even after one retry with a higher limit.`,
    );
  }
}

export interface RateLimitInfo {
  status: number;
  /** The server's suggested wait, from RetryInfo.retryDelay, if it sent one. */
  retryAfter?: string;
  /** The quota that was hit, from QuotaFailure, if the server named it. */
  quota?: string;
}

/** Returns 429 details from an SDK error, or null if it is not a rate-limit or quota error. */
export function rateLimitInfo(error: unknown): RateLimitInfo | null {
  const e = error as {
    message?: unknown;
    customErrorData?: { status?: unknown; errorDetails?: unknown };
  } | null;
  const status = Number(e?.customErrorData?.status);
  if (status !== 429 && !/RESOURCE_EXHAUSTED|\[429\b/.test(String(e?.message ?? ''))) return null;
  const details = Array.isArray(e?.customErrorData?.errorDetails)
    ? (e.customErrorData.errorDetails as Record<string, unknown>[])
    : [];
  const info: RateLimitInfo = { status: 429 };
  const retry = details.find((d) => String(d['@type'] ?? '').includes('RetryInfo'));
  if (typeof retry?.retryDelay === 'string') info.retryAfter = retry.retryDelay;
  const quota = details.find((d) => String(d['@type'] ?? '').includes('QuotaFailure'));
  const violations = Array.isArray(quota?.violations)
    ? (quota.violations as Record<string, unknown>[])
    : [];
  const names = violations
    .map((v) => String(v.quotaId ?? v.quotaMetric ?? ''))
    .filter((n) => n !== '');
  if (names.length > 0) info.quota = names.join(', ');
  return info;
}

/** Both deep models were too slow. Nothing was shown, and no on-device review ran in its place. */
export class CloudSlowError extends GatewayError {
  readonly afterMs: number;
  constructor(afterMs: number) {
    super('CloudSlowError', 'The cloud review is slow right now. Try again in a minute.');
    this.afterMs = afterMs;
  }
}

/** The HTTP status of a server error (500 when it cannot be read). */
export function serverStatus(error: unknown): number {
  const e = error as { message?: unknown; customErrorData?: { status?: unknown } } | null;
  const status = Number(e?.customErrorData?.status);
  if ([500, 502, 503, 504].includes(status)) return status;
  const m = /\[(50[0234])\b/.exec(String(e?.message ?? ''));
  return m ? Number(m[1]) : 500;
}

/** True for HTTP 500, 502, 503 or 504 from the cloud. */
export function isServerError(error: unknown): boolean {
  const e = error as { message?: unknown; customErrorData?: { status?: unknown } } | null;
  const status = Number(e?.customErrorData?.status);
  return [500, 502, 503, 504].includes(status) || /\[50[0234]\b/.test(String(e?.message ?? ''));
}

/**
 * Every deep model has hit its per-day free quota. Nothing was sent; the person can still use the
 * on-device lite review.
 */
export class DailyLimitError extends GatewayError {
  /** Epoch ms when the first model becomes usable again (Infinity if unknown). */
  readonly resetAt: number;
  constructor(step: Step, resetAt: number) {
    super(
      'DailyLimitError',
      step === 'chat'
        ? "Today's free cloud chat limit has been reached. Your review is still available on this device."
        : "Today's free cloud review limit has been reached. Masking and the quick read still work on this device.",
    );
    this.resetAt = resetAt;
  }
}

/** Both deep models answered 429. Nothing was shown, and no on-device review ran in its place. */
export class CloudBusyError extends GatewayError {
  readonly info: RateLimitInfo;
  constructor(step: Step, info: RateLimitInfo) {
    super(
      'CloudBusyError',
      step === 'chat'
        ? 'The cloud chat is busy. Try again in a minute.'
        : 'The cloud review is busy. Try again in a minute.',
    );
    this.info = info;
  }
}

/**
 * An ONLY_ON_DEVICE step was asked for in a browser without the on-device API. The SDK would send
 * such a request to the cloud, so it was refused before any call: nothing was sent.
 */
export class DeviceUnavailableError extends GatewayError {
  constructor(step: Step) {
    super(
      'DeviceUnavailableError',
      `Step "${step}" must run on this device, but this browser has no on-device model, so it was not run. Nothing was sent.`,
    );
  }
}

/** The gateway was called in a way the code must never do (a bug, not a runtime condition). */
export class GatewayMisuseError extends GatewayError {
  constructor(message: string) {
    super('GatewayMisuseError', message);
  }
}

// ---------- step configuration ----------

type CloudModelKey = 'fast' | 'deep';

interface StepSpec {
  mode: InferenceMode;
  /** True for the two documented steps that run on raw input (AGENTS.md R4d). */
  raw: boolean;
  cloudModel: CloudModelKey | null;
  maxOutputTokens: number | null;
  /** If a cloud response stops at maxOutputTokens, one retry uses this higher limit. */
  retryMaxOutputTokens: number | null;
  /** Cloud thinking level (Gemini 3.x and later); null keeps the model's default. */
  thinkingLevel: string | null;
  needsSchema: boolean;
  inputs: LanguageModelExpected[];
}

const EN_TEXT: LanguageModelExpected[] = [{ type: 'text', languages: ['en'] }];
const IMAGE_AND_TEXT: LanguageModelExpected[] = [
  { type: 'image' },
  { type: 'text', languages: ['en'] },
];

/** The deep steps' thinking level depends on which deep model runs. */
const BY_MODEL = 'byModel';

const STEP_SPECS: Record<Exclude<Step, 'diagnostic'>, StepSpec> = {
  transcribe: {
    mode: InferenceMode.ONLY_ON_DEVICE,
    raw: true,
    cloudModel: null,
    maxOutputTokens: null,
    retryMaxOutputTokens: null,
    thinkingLevel: null,
    needsSchema: false,
    inputs: IMAGE_AND_TEXT,
  },
  mask: {
    mode: InferenceMode.ONLY_ON_DEVICE,
    raw: true,
    cloudModel: null,
    maxOutputTokens: null,
    retryMaxOutputTokens: null,
    thinkingLevel: null,
    needsSchema: true,
    inputs: EN_TEXT,
  },
  quickRead: {
    mode: InferenceMode.PREFER_ON_DEVICE,
    raw: false,
    cloudModel: 'fast',
    maxOutputTokens: 4096,
    retryMaxOutputTokens: 8192,
    // The fast model's default thinking level is used (MINIMAL for gemini-3.5-flash-lite).
    thinkingLevel: null,
    needsSchema: true,
    inputs: EN_TEXT,
  },
  deepReview: {
    // ONLY_IN_CLOUD on purpose: with PREFER_IN_CLOUD the SDK silently ran the whole review on the
    // device after a 429. The on-device fallback is the explicit lite review (deepReview.ts).
    mode: InferenceMode.ONLY_IN_CLOUD,
    raw: false,
    cloudModel: 'deep',
    // Thinking counts against this limit, and gemini-4-hydrogen cannot turn thinking off. A
    // ten-flag review is about 2,000 tokens; the rest is room for thinking.
    maxOutputTokens: 16384,
    retryMaxOutputTokens: 32768,
    thinkingLevel: BY_MODEL,
    needsSchema: true,
    inputs: EN_TEXT,
  },
  liteReview: {
    mode: InferenceMode.ONLY_ON_DEVICE,
    raw: false,
    cloudModel: null,
    maxOutputTokens: null,
    retryMaxOutputTokens: null,
    thinkingLevel: null,
    needsSchema: true,
    inputs: EN_TEXT,
  },
  chat: {
    mode: InferenceMode.ONLY_IN_CLOUD,
    raw: false,
    // The fast model first, then the deep models (startChat builds the chain).
    cloudModel: 'fast',
    maxOutputTokens: 8192,
    retryMaxOutputTokens: 16384,
    thinkingLevel: BY_MODEL,
    needsSchema: false,
    inputs: EN_TEXT,
  },
};

/**
 * Thinking level for a deep model, from the Firebase AI Logic thinking docs: Gemini 4.x supports
 * LOW, MEDIUM and HIGH (default HIGH); gemini-3.8-flash and 3.7-flash support LOW, MEDIUM and HIGH
 * (default MEDIUM) and reject MINIMAL. Unknown models keep their own default.
 */
export function deepThinkingLevel(model: string): string | null {
  if (/^gemini-4-/.test(model)) return ThinkingLevel.HIGH;
  if (/^gemini-3\.[78]-flash/.test(model)) return ThinkingLevel.MEDIUM;
  return null;
}

/** The step's thinking level; for deep models the configured level wins over the family default. */
function thinkingFor(
  spec: StepSpec,
  model: string | null,
  configured: Record<string, string> = {},
): string | null {
  if (spec.thinkingLevel !== BY_MODEL) return spec.thinkingLevel;
  return model ? (configured[model] ?? deepThinkingLevel(model)) : null;
}

/** Used when the config does not provide deep_timeout_s. */
export const DEFAULT_DEEP_TIMEOUT_MS = 60_000;

const DIAGNOSTIC_MAX_OUTPUT_TOKENS = 2048;

/** Wait before the one same-model retry after HTTP 500 or 503, plus up to SERVER_RETRY_JITTER_MS. */
export const SERVER_RETRY_MS = 2000;
export const SERVER_RETRY_JITTER_MS = 400;

/** True for the server errors worth one retry on the same model: 500 and 503. */
export function retriesSameModel(error: unknown): boolean {
  // serverStatus reads 500 when it cannot find a status, so check that it is a server error first.
  if (!isServerError(error)) return false;
  const status = serverStatus(error);
  return status === 500 || status === 503;
}

/** Exponential backoff before retries 1, 2 and 3 of a busy, quota or network failure. */
export const BACKOFF_MS = [500, 1500, 4000] as const;

/** Characters per token used when no supported on-device token count exists. */
export const CHARS_PER_TOKEN = 3.5;

/** Estimated input tokens: characters divided by 3.5, rounded up. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

function modeName(mode: InferenceMode): ModeRequested {
  const entry = Object.entries(InferenceMode).find(([, v]) => v === mode);
  if (!entry) throw new GatewayMisuseError(`Unknown inference mode ${mode}`);
  return entry[0] as ModeRequested;
}

const canReachCloud = (mode: InferenceMode) => mode !== InferenceMode.ONLY_ON_DEVICE;

const DOWNGRADE_NOTE = 'cloud_enabled is false: PREFER_ON_DEVICE ran as ONLY_ON_DEVICE.';

/**
 * The mode actually used. With the kill switch off, PREFER_ON_DEVICE becomes ONLY_ON_DEVICE so it
 * can never fall back to the cloud; modes that need or prefer the cloud stay as they are and are
 * then refused before any call.
 */
export function effectiveMode(mode: InferenceMode, cloudEnabled: boolean): InferenceMode {
  return !cloudEnabled && mode === InferenceMode.PREFER_ON_DEVICE
    ? InferenceMode.ONLY_ON_DEVICE
    : mode;
}
const canRunOnDevice = (mode: InferenceMode) => mode !== InferenceMode.ONLY_IN_CLOUD;

/** Converts an SDK-independent schema description into a Firebase AI Logic Schema. */
export function toFirebaseSchema(def: SchemaDef): Schema {
  switch (def.kind) {
    case 'object':
      return Schema.object({
        properties: Object.fromEntries(
          Object.entries(def.properties).map(([k, v]) => [k, toFirebaseSchema(v)]),
        ),
        ...(def.optional ? { optionalProperties: [...def.optional] } : {}),
      });
    case 'array':
      return Schema.array({
        items: toFirebaseSchema(def.items),
        ...(def.maxItems !== undefined ? { maxItems: def.maxItems } : {}),
      });
    case 'string':
      return Schema.string();
    case 'enum':
      return Schema.enumString({ enum: [...def.values] });
    case 'number':
      return Schema.number();
    case 'boolean':
      return Schema.boolean();
  }
}

function hybridParams(
  mode: InferenceMode,
  cloudModel: string | null,
  maxOutputTokens: number | null,
  schema: NamedSchema | undefined,
  inputs: LanguageModelExpected[],
  systemInstruction?: string,
  thinkingLevel?: string | null,
): HybridParams {
  const fb = schema ? toFirebaseSchema(schema.def) : undefined;
  const params: HybridParams = { mode };
  if (canReachCloud(mode) && cloudModel !== null) {
    params.inCloudParams = {
      model: cloudModel,
      ...(systemInstruction !== undefined ? { systemInstruction } : {}),
      generationConfig: {
        ...(maxOutputTokens !== null ? { maxOutputTokens } : {}),
        ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
        ...(fb ? { responseMimeType: 'application/json', responseSchema: fb } : {}),
      },
    };
  }
  if (canRunOnDevice(mode)) {
    // The SDK's on-device options have no output limit or sampling settings (AGENTS.md R11).
    params.onDeviceParams = {
      createOptions: { expectedInputs: inputs, expectedOutputs: EN_TEXT },
      ...(fb ? { promptOptions: { responseConstraint: fb } } : {}),
    };
  }
  return params;
}

// ---------- transient errors ----------

/** True for busy, quota and network failures that are worth retrying; false for everything else. */
export function isTransient(error: unknown): boolean {
  if (error instanceof GatewayError) return false;
  const e = error as {
    code?: unknown;
    message?: unknown;
    customErrorData?: { status?: unknown };
  } | null;
  // The SDK's "no on-device model" error (code "unsupported") will not fix itself by retrying.
  if (/unsupported/i.test(String(e?.code ?? ''))) return false;
  const status = Number(e?.customErrorData?.status);
  if ([408, 429, 500, 502, 503, 504].includes(status)) return true;
  if ([400, 401, 403, 404].includes(status)) return false;
  const text = `${String(e?.code ?? '')} ${String(e?.message ?? '')}`.toLowerCase();
  return /\b(429|500|502|503|504)\b|resource_exhausted|unavailable|overloaded|quota|busy|rate limit|failed to fetch|networkerror|network error|timed? ?out/.test(
    text,
  );
}

/** finishReason and token usage as recorded in the ledger. */
function responseMeta(r: ResponseLike): { finishReason?: string; usage?: TokenUsage } {
  const finishReason = r.candidates?.[0]?.finishReason;
  const u = r.usageMetadata;
  const usage: TokenUsage = {};
  if (u?.promptTokenCount !== undefined) usage.promptTokens = u.promptTokenCount;
  if (u?.candidatesTokenCount !== undefined) usage.outputTokens = u.candidatesTokenCount;
  if (u?.thoughtsTokenCount !== undefined) usage.thoughtsTokens = u.thoughtsTokenCount;
  return {
    ...(finishReason !== undefined ? { finishReason } : {}),
    ...(Object.keys(usage).length > 0 ? { usage } : {}),
  };
}

function describe(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}

function parseJson(text: string): { ok: true; value: unknown } | { ok: false; reason: string } {
  const body = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  try {
    return { ok: true, value: JSON.parse(body) };
  } catch (e) {
    return { ok: false, reason: `not valid JSON (${(e as Error).message})` };
  }
}

// ---------- gateway ----------

/** The parts of a GenerativeModel the gateway uses. Tests supply fakes. */
/** The parts of a response the gateway reads. On-device responses have no finishReason or usage. */
export interface ResponseLike {
  text(): string;
  inferenceSource?: string;
  candidates?: { finishReason?: string }[];
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
  };
}

export interface ModelLike {
  generateContent(
    prompt: string,
    options?: { signal?: AbortSignal },
  ): Promise<{ response: ResponseLike }>;
  initializeDeviceModel(onDownloadProgress?: (progressValue: number) => void): Promise<void>;
  startChat?(params: { history: Content[] }): ChatLike;
}

/** The parts of the SDK's ChatSession the gateway uses. */
export interface ChatLike {
  /** SingleRequestOptions.signal (Firebase AI Logic): aborting cancels the HTTP request. */
  sendMessageStream(
    message: string,
    options?: { signal?: AbortSignal },
  ): Promise<{
    stream: AsyncIterable<{ text(): string }>;
    response: Promise<ResponseLike>;
  }>;
}

export interface GatewayConfig {
  cloudEnabled(): boolean;
  cloudModelFast(): string;
  /** Deep models in order of preference (Remote Config deep_models). */
  deepModels?(): string[];
  /** Older form of the deep model list: the first model, then cloudModelDeepFallback. */
  cloudModelDeep?(): string;
  cloudModelDeepFallback?(): string;
  /** Thinking level per deep model (Remote Config deep_thinking); overrides the family default. */
  deepThinking?(): Record<string, string>;
  /** How long a deep review call may take before it is abandoned (default 60 s). */
  deepTimeoutMs?(): number;
  ondeviceMaxInputTokens(): number;
}

export interface GatewayDeps {
  /** The AI Logic instance. Required unless createModel is supplied (tests). */
  ai?: AI;
  config: GatewayConfig;
  ledger: Ledger;
  /** Schemas for steps that need one; mask is built in. Steps are added as they are built. */
  schemas?: Partial<Record<Step, NamedSchema>>;
  /** Test seam: replaces getGenerativeModel. */
  createModel?: (params: HybridParams) => ModelLike;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Random number in [0, 1), for retry jitter (Math.random by default). */
  random?: () => number;
  readStatus?: () => Promise<DeviceStatus>;
  /**
   * Whether the browser exposes the on-device API (deviceStatus.hasOnDeviceApi by default; always
   * true with createModel, the test seam, whose models stand in for both routes).
   */
  hasDeviceApi?: () => boolean;
  /** Deep models that hit a per-day quota; the browser keeps them in localStorage. */
  skips?: ModelSkips;
  /** Wall-clock time in epoch ms, for quota reset times. */
  clock?: () => number;
}

export interface RunRequest {
  docId: string;
  step: Exclude<Step, 'diagnostic'>;
  prompt: string;
  /** The current document's entity map, used for the leak check. */
  entityMap: EntityMap;
  /** Only for mask and transcribe, the two documented raw-input steps. */
  allowRaw?: boolean;
  /** For example "mask.v1". */
  promptVersion: string;
  /** The response schema; overrides the one registered for the step. */
  schema?: NamedSchema;
  /**
   * Checks the validated output. Returns the rule that was broken, or null. A broken rule is
   * written to the ledger and retried once, then OutputGuardError is thrown.
   */
  guard?: (json: unknown, text: string) => string | null;
  /**
   * Never use the cloud for this call: PREFER_ON_DEVICE runs as ONLY_ON_DEVICE. Used for work done
   * before the person has confirmed the masking. A step that needs the cloud is refused.
   */
  onDeviceOnly?: boolean;
}

export interface RunResult {
  text: string;
  /** Parsed and validated JSON when the step has a schema. */
  json?: unknown;
  route: Route | null;
  ms: number;
}

export interface DiagnosticRequest {
  mode: InferenceMode;
  prompt: string;
  schema?: NamedSchema;
}

export interface Gateway {
  /** Runs one pipeline step through every check; always writes to the ledger. */
  runModel(req: RunRequest): Promise<RunResult>;
  /** Runs a /lab diagnostic prompt in any mode; ledgered under docId "lab". */
  runDiagnostic(req: DiagnosticRequest): Promise<RunResult>;
  /** Writes a pipeline event (no model call) to the ledger, such as a re-chunk. */
  recordEvent(event: {
    docId: string;
    step: Step;
    promptVersion: string;
    note: string;
    /** "Send anyway": how many name-like values the person chose to send as written. */
    unmaskedByChoice?: number;
  }): void;
  /** Downloads or warms the on-device model; call only after a user gesture. */
  prepareDeviceModel(onProgress?: (fraction: number) => void): Promise<void>;
  /** Reads on-device availability without creating a session. */
  deviceModelStatus(): Promise<DeviceStatus>;
  /** The current on-device input budget in estimated tokens. */
  ondeviceBudget(): number;
  /** Starts a cloud-only chat for one review; every send goes through the gateway's checks. */
  startChat(req: ChatRequest): GatewayChat;
}

export interface ChatRequest {
  docId: string;
  entityMap: EntityMap;
  promptVersion: string;
  systemInstruction: string;
  /** The first user turn: the masked document and the review, already wrapped in data blocks. */
  context: string;
  /** The first model turn, acknowledging the context. */
  contextReply: string;
}

export interface GatewayChat {
  /**
   * Sends one prompt (already masked and wrapped by the caller) and returns the reply.
   * onDelta receives the reply so far while it streams.
   */
  send(prompt: string, onDelta?: (soFar: string) => void): Promise<RunResult>;
}

/** Creates the gateway. Model instances are created lazily and cached per step and configuration. */
export function createGateway(deps: GatewayDeps): Gateway {
  const { config, ledger } = deps;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? (() => performance.now());
  const random = deps.random ?? Math.random;
  /** The wait before the one same-model retry after HTTP 500 or 503: about 2 s, with jitter. */
  const serverRetryWait = () => SERVER_RETRY_MS + Math.round(random() * SERVER_RETRY_JITTER_MS);
  const schemas: Partial<Record<Step, NamedSchema>> = { mask: maskSchema, ...deps.schemas };
  const deviceApi = deps.hasDeviceApi ?? (deps.createModel ? () => true : () => hasOnDeviceApi());
  const factory =
    deps.createModel ??
    ((params: HybridParams): ModelLike => {
      if (!deps.ai) throw new GatewayMisuseError('createGateway needs an AI instance.');
      return getGenerativeModel(deps.ai, params);
    });
  const cache = new Map<string, ModelLike>();

  const skips = deps.skips ?? memorySkips();
  const clock = deps.clock ?? (() => Date.now());
  /** Every configured deep model, in order, without duplicates. */
  const deepChain = (): string[] => {
    const list = config.deepModels?.() ?? [
      config.cloudModelDeep?.(),
      config.cloudModelDeepFallback?.(),
    ];
    return [
      ...new Set(
        list
          .filter((m): m is string => typeof m === 'string' && m.trim() !== '')
          .map((m) => m.trim()),
      ),
    ];
  };
  /** Deep models not skipped for today, in order. */
  const usableDeep = () => deepChain().filter((m) => skips.skippedUntil(m, clock()) === null);
  /** The earliest time a skipped deep model becomes usable again. */
  const nextReset = () =>
    Math.min(...deepChain().map((m) => skips.skippedUntil(m, clock()) ?? Number.POSITIVE_INFINITY));
  const cloudModelFor = (key: CloudModelKey | null) =>
    key === 'fast'
      ? config.cloudModelFast()
      : key === 'deep'
        ? (usableDeep()[0] ?? deepChain()[0] ?? null)
        : null;

  function model(key: string, make: () => HybridParams): ModelLike {
    let m = cache.get(key);
    if (!m) cache.set(key, (m = factory(make())));
    return m;
  }

  interface CallContext {
    base: Omit<
      NewLedgerEntry,
      'kind' | 'routeUsed' | 'charsIn' | 'charsOut' | 'payload' | 'ms' | 'attempt' | 'ok'
    >;
    mode: InferenceMode;
    entityMap: EntityMap | null;
    allowRaw: boolean;
    raw: boolean;
    schema: NamedSchema | undefined;
    step: Step;
    guard?: ((json: unknown, text: string) => string | null) | undefined;
    /** Deep steps stop on 429 (after one switch of model) instead of backing off. */
    busyStops?: boolean;
    /** Abandon a call that has not answered in this many milliseconds (deep review only). */
    timeoutMs?: number;
  }

  function refuse(ctx: CallContext, error: GatewayError): never {
    ledger.append({
      ...ctx.base,
      kind: 'blocked',
      routeUsed: null,
      charsIn: 0,
      charsOut: 0,
      payload: '',
      ms: 0,
      attempt: 0,
      ok: false,
      error: describe(error),
    });
    throw error;
  }

  /** A second model instance with a higher output limit, used once if a response stops at MAX_TOKENS. */
  interface Longer {
    maxOutputTokens: number;
    model: () => ModelLike;
  }

  /** The other deep model, tried once when the first answers 429. */
  interface Alternate {
    cloudModel: string;
    thinkingLevel: string | null;
    model: () => ModelLike;
    longer?: Longer | undefined;
  }

  async function execute(
    ctx: CallContext,
    prompt: string,
    m: () => ModelLike,
    firstLonger?: Longer,
    alternates: Alternate[] = [],
  ): Promise<RunResult> {
    let longer = firstLonger;
    const remaining = [...alternates];
    if (canReachCloud(ctx.mode) && !config.cloudEnabled())
      refuse(ctx, new CloudDisabledError(ctx.step));
    if (!ctx.allowRaw && ctx.entityMap) {
      const leaks = findLeaks(prompt, ctx.entityMap);
      if (leaks.length > 0) refuse(ctx, new LeakError(leaks.map((e) => e.placeholder)));
    }
    if (canRunOnDevice(ctx.mode)) {
      const estimate = estimateTokens(prompt);
      const budget = config.ondeviceMaxInputTokens();
      if (estimate > budget) refuse(ctx, new BudgetError(estimate, budget));
    }

    let instance = m();
    let base = ctx.base;
    let raised = false;
    let attempt = 0;
    // One same-model retry after HTTP 500 or 503, per model.
    let retriedSame = false;
    for (let schemaTry = 0; ; schemaTry++) {
      // One logical call, retried on transient failures.
      let answer: {
        text: string;
        route: Route | null;
        ms: number;
        meta: ReturnType<typeof responseMeta>;
      };
      for (let transient = 0; ; transient++) {
        // The kill switch is read again before every attempt, retries and model switches included.
        if (attempt > 0 && canReachCloud(ctx.mode) && !config.cloudEnabled())
          refuse({ ...ctx, base }, new CloudDisabledError(ctx.step));
        attempt++;
        const t0 = now();
        const controller = ctx.timeoutMs ? new AbortController() : null;
        let timedOut = false;
        const timer =
          controller && ctx.timeoutMs
            ? setTimeout(() => {
                timedOut = true;
                controller.abort();
              }, ctx.timeoutMs)
            : null;
        try {
          const result = await instance.generateContent(
            prompt,
            controller ? { signal: controller.signal } : undefined,
          );
          if (timer) clearTimeout(timer);
          answer = {
            text: result.response.text(),
            route: toRoute(result.response.inferenceSource),
            ms: Math.round(now() - t0),
            meta: responseMeta(result.response),
          };
          break;
        } catch (error) {
          if (timer) clearTimeout(timer);
          const limited = rateLimitInfo(error);
          const slow = timedOut && ctx.timeoutMs !== undefined;
          ledger.append({
            ...base,
            kind: 'call',
            routeUsed: null,
            charsIn: prompt.length,
            charsOut: 0,
            payload: prompt,
            ms: Math.round(now() - t0),
            attempt,
            ok: false,
            error: slow
              ? `TimeoutError: no answer from ${base.settings.cloudModel ?? 'the model'} within ${Math.round((ctx.timeoutMs ?? 0) / 1000)} s; abandoned.`
              : describe(error),
            ...(limited ? { rateLimit: { ...limited, model: base.settings.cloudModel } } : {}),
            ...(slow
              ? { timeout: { afterMs: ctx.timeoutMs ?? 0, model: base.settings.cloudModel } }
              : {}),
          });
          // Deep steps on 429, a timeout or a 5xx: never wait and retry the same model; try the
          // other deep model once, then stop with a clear message (5xx: let the caller fall back).
          if (ctx.busyStops && (limited || slow || isServerError(error))) {
            const failedModel = base.settings.cloudModel;
            // HTTP 500 or 503 is often momentary: retry the same model once after about 2 s
            // before moving on. Never on 429 (the skip list handles quotas) or other 4xx.
            if (!limited && !slow && !retriedSame && retriesSameModel(error)) {
              retriedSame = true;
              const wait = serverRetryWait();
              base = {
                ...base,
                note: `HTTP ${serverStatus(error)} from ${failedModel ?? 'the deep model'}; retried the same model once after ${wait} ms.`,
              };
              await sleep(wait);
              continue;
            }
            // A per-day quota will not come back today: do not call this model again until reset.
            if (limited && isPerDay(limited) && failedModel)
              skips.skip(failedModel, dailyResetAt(limited, clock()));
            const next = remaining.shift();
            if (next) {
              const reason = limited
                ? isPerDay(limited)
                  ? 'per-day 429'
                  : '429'
                : slow
                  ? 'timeout'
                  : 'server error';
              instance = next.model();
              longer = next.longer;
              retriedSame = false;
              base = {
                ...base,
                settings: {
                  ...base.settings,
                  cloudModel: next.cloudModel,
                  thinkingLevel: next.thinkingLevel,
                },
                note: `${reason} from ${failedModel ?? 'the deep model'}; tried the next deep model, ${next.cloudModel}.`,
              };
              continue;
            }
            if (usableDeep().length === 0) throw new DailyLimitError(ctx.step, nextReset());
            if (limited) throw new CloudBusyError(ctx.step, limited);
            if (slow) throw new CloudSlowError(ctx.timeoutMs ?? 0);
            throw error;
          }
          const delay = BACKOFF_MS[transient];
          if (delay !== undefined && isTransient(error)) {
            await sleep(delay);
            continue;
          }
          throw error;
        }
      }

      const record = (ok: boolean, charsOut: number, error?: string) =>
        ledger.append({
          ...base,
          kind: 'call',
          routeUsed: answer.route,
          charsIn: prompt.length,
          charsOut,
          payload: prompt,
          ms: answer.ms,
          attempt,
          ok,
          ...(error !== undefined ? { error } : {}),
          ...answer.meta,
        });

      if (ctx.raw && answer.route !== 'ON_DEVICE') {
        const error = new RawRouteError(ctx.step, answer.route);
        record(false, 0, describe(error));
        throw error;
      }
      // A cut-off response is never retried with the same settings: once with a higher limit, then fail.
      if (answer.meta.finishReason === FinishReason.MAX_TOKENS) {
        const limit = base.settings.maxOutputTokens;
        if (!raised && longer && answer.route === 'IN_CLOUD') {
          record(
            false,
            answer.text.length,
            `MAX_TOKENS: stopped at ${limit} output tokens; retrying once with ${longer.maxOutputTokens}.`,
          );
          raised = true;
          instance = longer.model();
          base = {
            ...base,
            settings: { ...base.settings, maxOutputTokens: longer.maxOutputTokens },
            note: `Retry with a higher output limit after MAX_TOKENS at ${limit}.`,
          };
          schemaTry--;
          continue;
        }
        const error = new ResponseTooLongError(ctx.step, limit);
        record(false, answer.text.length, describe(error));
        throw error;
      }
      if (!ctx.schema) {
        record(true, answer.text.length);
        return answer;
      }
      const parsed = parseJson(answer.text);
      const checked = parsed.ok ? validate(ctx.schema.def, parsed.value) : parsed;
      let error: GatewayError;
      if (checked.ok) {
        const rule = ctx.guard?.(checked.value, answer.text) ?? null;
        if (rule === null) {
          record(true, answer.text.length);
          return { ...answer, json: checked.value };
        }
        error = new OutputGuardError(ctx.step, rule);
      } else {
        error = new SchemaError(ctx.step, checked.reason);
      }
      record(false, answer.text.length, describe(error));
      if (schemaTry >= 1) throw error;
    }
  }

  function settings(
    cloudModel: string | null,
    maxOutputTokens: number | null,
    schema: NamedSchema | undefined,
    thinkingLevel: string | null = null,
  ): ModelSettings {
    return { cloudModel, maxOutputTokens, schema: schema?.name ?? null, thinkingLevel };
  }

  return {
    async runModel(req) {
      const spec = STEP_SPECS[req.step];
      const schema = req.schema ?? schemas[req.step];
      let mode = effectiveMode(spec.mode, config.cloudEnabled());
      let note = mode !== spec.mode ? DOWNGRADE_NOTE : undefined;
      if (req.onDeviceOnly && mode === InferenceMode.PREFER_ON_DEVICE) {
        mode = InferenceMode.ONLY_ON_DEVICE;
        note = 'Ran early, before the masking was confirmed: on-device only, no cloud fallback.';
      }
      // A prompt too large for the on-device model cannot fall back to it, so ask for the cloud only.
      if (
        mode === InferenceMode.PREFER_IN_CLOUD &&
        estimateTokens(req.prompt) > config.ondeviceMaxInputTokens()
      ) {
        mode = InferenceMode.ONLY_IN_CLOUD;
        note = `Estimated ${estimateTokens(req.prompt)} tokens exceeds the on-device budget: PREFER_IN_CLOUD ran as ONLY_IN_CLOUD.`;
      }
      const cloudModel = canReachCloud(mode) ? cloudModelFor(spec.cloudModel) : null;
      const maxOutputTokens = canReachCloud(mode) ? spec.maxOutputTokens : null;
      const thinkingLevel = canReachCloud(mode)
        ? thinkingFor(spec, cloudModel, config.deepThinking?.())
        : null;
      const ctx: CallContext = {
        base: {
          docId: req.docId,
          step: req.step,
          modeRequested: modeName(mode),
          promptVersion: req.promptVersion,
          settings: settings(cloudModel, maxOutputTokens, schema, thinkingLevel),
          ...(note !== undefined ? { note } : {}),
        },
        mode,
        entityMap: req.entityMap,
        allowRaw: req.allowRaw === true,
        raw: spec.raw,
        schema,
        step: req.step,
        guard: req.guard,
        busyStops: spec.cloudModel === 'deep',
        ...(req.step === 'deepReview'
          ? { timeoutMs: config.deepTimeoutMs?.() ?? DEFAULT_DEEP_TIMEOUT_MS }
          : {}),
      };
      if (req.allowRaw && !spec.raw) {
        refuse(
          ctx,
          new GatewayMisuseError(
            `allowRaw is only permitted for mask and transcribe, not "${req.step}".`,
          ),
        );
      }
      if (req.onDeviceOnly && canReachCloud(mode)) {
        refuse(ctx, new GatewayMisuseError(`Step "${req.step}" cannot run on-device only.`));
      }
      if (spec.needsSchema && !schema) {
        refuse(ctx, new GatewayMisuseError(`No schema is registered for step "${req.step}" yet.`));
      }
      // Without the on-device API the SDK ignores ONLY_ON_DEVICE and calls the cloud: never let
      // raw text (or text the person has not confirmed) leave this way (AGENTS.md R4d).
      if (mode === InferenceMode.ONLY_ON_DEVICE && !deviceApi()) {
        refuse(ctx, new DeviceUnavailableError(req.step));
      }
      const instanceFor = (limit: number | null, name: string | null) => () =>
        model(`${req.step}|${mode}|${name ?? ''}|${schema?.name ?? ''}|${limit ?? ''}`, () =>
          hybridParams(
            mode,
            name,
            limit,
            schema,
            spec.inputs,
            undefined,
            canReachCloud(mode) ? thinkingFor(spec, name, config.deepThinking?.()) : null,
          ),
        );
      const retryLimit = canReachCloud(mode) ? spec.retryMaxOutputTokens : null;
      const longerFor = (name: string | null): Longer | undefined =>
        retryLimit !== null
          ? { maxOutputTokens: retryLimit, model: instanceFor(retryLimit, name) }
          : undefined;
      // Deep steps: the remaining usable deep models, in order, each tried at most once.
      const alternates: Alternate[] =
        spec.cloudModel === 'deep' && canReachCloud(mode)
          ? usableDeep()
              .filter((name) => name !== cloudModel)
              .map((name) => ({
                cloudModel: name,
                thinkingLevel: thinkingFor(spec, name, config.deepThinking?.()),
                model: instanceFor(maxOutputTokens, name),
                longer: longerFor(name),
              }))
          : [];
      if (
        spec.cloudModel === 'deep' &&
        canReachCloud(mode) &&
        usableDeep().length === 0 &&
        config.cloudEnabled()
      ) {
        refuse(ctx, new DailyLimitError(req.step, nextReset()));
      }
      return execute(
        ctx,
        req.prompt,
        instanceFor(maxOutputTokens, cloudModel),
        longerFor(cloudModel),
        alternates,
      );
    },

    async runDiagnostic(req) {
      const mode = effectiveMode(req.mode, config.cloudEnabled());
      const cloudModel = canReachCloud(mode) ? config.cloudModelFast() : null;
      const maxOutputTokens = canReachCloud(mode) ? DIAGNOSTIC_MAX_OUTPUT_TOKENS : null;
      const ctx: CallContext = {
        base: {
          docId: 'lab',
          step: 'diagnostic',
          modeRequested: modeName(mode),
          promptVersion: 'lab',
          settings: settings(cloudModel, maxOutputTokens, req.schema),
          ...(mode !== req.mode ? { note: DOWNGRADE_NOTE } : {}),
        },
        mode,
        entityMap: null,
        allowRaw: false,
        raw: false,
        schema: undefined, // The lab validates diagnostic output itself.
        step: 'diagnostic',
      };
      if (mode === InferenceMode.ONLY_ON_DEVICE && !deviceApi()) {
        refuse(ctx, new DeviceUnavailableError('diagnostic'));
      }
      return execute(ctx, req.prompt, () =>
        model(`diagnostic|${mode}|${cloudModel ?? ''}|${req.schema?.name ?? ''}`, () =>
          hybridParams(mode, cloudModel, maxOutputTokens, req.schema, EN_TEXT),
        ),
      );
    },

    recordEvent({ docId, step, promptVersion, note, unmaskedByChoice }) {
      const spec = step === 'diagnostic' ? null : STEP_SPECS[step];
      ledger.append({
        docId,
        kind: 'event',
        step,
        modeRequested: modeName(spec?.mode ?? InferenceMode.PREFER_ON_DEVICE),
        routeUsed: null,
        charsIn: 0,
        charsOut: 0,
        payload: '',
        ms: 0,
        promptVersion,
        settings: settings(spec ? cloudModelFor(spec.cloudModel) : null, null, schemas[step]),
        attempt: 0,
        ok: true,
        note,
        ...(unmaskedByChoice !== undefined ? { unmaskedByChoice } : {}),
      });
    },

    prepareDeviceModel(onProgress) {
      const spec = STEP_SPECS.mask;
      // Same cache key as runModel uses for the mask step, so the prepared instance is reused.
      const instance = model(`mask|${spec.mode}||${schemas.mask?.name ?? ''}|`, () =>
        hybridParams(spec.mode, null, null, schemas.mask, spec.inputs),
      );
      return instance.initializeDeviceModel(onProgress);
    },

    deviceModelStatus() {
      return (deps.readStatus ?? readDeviceStatus)();
    },

    ondeviceBudget() {
      return config.ondeviceMaxInputTokens();
    },

    startChat(req) {
      const spec = STEP_SPECS.chat;
      const mode = spec.mode;
      /**
       * The models chat tries, in order: cloud_model_fast first (quick to answer), then every
       * deep model, without repeats and without models skipped for today.
       */
      const chain = () =>
        [
          ...new Set([config.cloudModelFast(), ...deepChain()].filter((m) => m.trim() !== '')),
        ].filter((m) => skips.skippedUntil(m, clock()) === null);
      const timeoutMs = () => config.deepTimeoutMs?.() ?? DEFAULT_DEEP_TIMEOUT_MS;
      const first = chain()[0] ?? config.cloudModelFast();
      const ctx: CallContext = {
        base: {
          docId: req.docId,
          step: 'chat',
          modeRequested: modeName(mode),
          promptVersion: req.promptVersion,
          settings: settings(
            first,
            spec.maxOutputTokens,
            undefined,
            thinkingFor(spec, first, config.deepThinking?.()),
          ),
        },
        mode,
        entityMap: req.entityMap,
        allowRaw: false,
        raw: false,
        schema: undefined,
        step: 'chat',
      };
      // Our own copy of what has been sent, for the leak check and the exact ledger payload. Each
      // attempt starts a fresh SDK session from it, so a failed or cut-off turn never enters it.
      const history: Content[] = [
        { role: 'user', parts: [{ type: 'text', text: req.context }] },
        { role: 'model', parts: [{ type: 'text', text: req.contextReply }] },
      ];
      const newSession = (cloudModel: string, lim: number | null): ChatLike => {
        const m = model(`chat|${mode}|${cloudModel}|${req.promptVersion}|${lim ?? ''}`, () =>
          hybridParams(
            mode,
            cloudModel,
            lim,
            undefined,
            spec.inputs,
            req.systemInstruction,
            thinkingFor(spec, cloudModel, config.deepThinking?.()),
          ),
        );
        if (!m.startChat) throw new GatewayMisuseError('The model instance does not support chat.');
        return m.startChat({ history: structuredClone(history) });
      };
      const textOf = (c: Content) => c.parts.map((p) => ('text' in p ? p.text : '')).join('');

      /**
       * One streamed attempt on one model. The deadline covers the wait for the first text and
       * every gap between pieces: when it passes, the controller aborts the HTTP request and the
       * stream stops being read, so a reply can never stay pending.
       */
      const attemptOn = async (
        cloudModel: string,
        limit: number,
        prompt: string,
        onDelta: ((soFar: string) => void) | undefined,
      ) => {
        const controller = new AbortController();
        const ms = timeoutMs();
        let timedOut = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let stop: (e: unknown) => void = () => undefined;
        const stopped = new Promise<never>((_, reject) => {
          stop = reject;
        });
        stopped.catch(() => undefined);
        const arm = () => {
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
            stop(new CloudSlowError(ms));
          }, ms);
        };
        const race = <T>(p: Promise<T>) => Promise.race([p, stopped]);
        let iterator: AsyncIterator<{ text(): string }> | null = null;
        let streamed = false;
        arm();
        try {
          const result = await race(
            newSession(cloudModel, limit).sendMessageStream(prompt, { signal: controller.signal }),
          );
          result.response.catch(() => undefined);
          iterator = result.stream[Symbol.asyncIterator]();
          let soFar = '';
          for (;;) {
            const next = await race(iterator.next());
            if (next.done) break;
            arm();
            streamed = true;
            soFar += next.value.text();
            onDelta?.(soFar);
          }
          const response = await race(result.response);
          return { response, streamed };
        } catch (error) {
          if (timedOut) void Promise.resolve(iterator?.return?.()).catch(() => undefined);
          throw Object.assign(
            timedOut
              ? new CloudSlowError(ms)
              : error instanceof Error
                ? error
                : new Error(String(error)),
            {
              chatStreamed: streamed,
              ...(timedOut ? {} : { chatCause: error }),
            },
          );
        } finally {
          if (timer) clearTimeout(timer);
        }
      };

      return {
        async send(prompt, onDelta) {
          if (!config.cloudEnabled()) refuse(ctx, new CloudDisabledError('chat'));
          const models = chain();
          if (models.length === 0) refuse(ctx, new DailyLimitError('chat', nextReset()));
          // Everything the cloud receives on this turn: system instruction, history and the new message.
          const payload = [
            `[system]\n${req.systemInstruction}`,
            ...history.map((t) => `[${t.role}]\n${textOf(t)}`),
            `[user]\n${prompt}`,
          ].join('\n\n');
          const leaks = findLeaks(payload, req.entityMap);
          if (leaks.length > 0) refuse(ctx, new LeakError(leaks.map((e) => e.placeholder)));

          let attempt = 0;
          let note: string | undefined;
          let lastError: unknown = null;
          for (const [i, cloudModel] of models.entries()) {
            const base = {
              ...ctx.base,
              settings: {
                ...ctx.base.settings,
                cloudModel,
                thinkingLevel: thinkingFor(spec, cloudModel, config.deepThinking?.()),
              },
            };
            let limit = spec.maxOutputTokens ?? 8192;
            let raised = false;
            let retriedSame = false;
            for (;;) {
              // The kill switch is read again before every attempt.
              if (!config.cloudEnabled()) refuse({ ...ctx, base }, new CloudDisabledError('chat'));
              attempt++;
              const t0 = now();
              const row = {
                ...base,
                settings: { ...base.settings, maxOutputTokens: limit },
                ...(note !== undefined ? { note } : {}),
                kind: 'call' as const,
                charsIn: payload.length,
                payload,
                attempt,
              };
              try {
                const { response } = await attemptOn(cloudModel, limit, prompt, onDelta);
                const text = response.text();
                const meta = responseMeta(response);
                const done = {
                  ...row,
                  routeUsed: toRoute(response.inferenceSource),
                  charsOut: text.length,
                  ms: Math.round(now() - t0),
                  ...meta,
                };
                if (meta.finishReason === FinishReason.MAX_TOKENS) {
                  const higher = spec.retryMaxOutputTokens;
                  if (!raised && higher !== null) {
                    ledger.append({
                      ...done,
                      ok: false,
                      error: `MAX_TOKENS: stopped at ${limit} output tokens; retrying once with ${higher}.`,
                    });
                    raised = true;
                    limit = higher;
                    note = `Retry on ${cloudModel} with a higher output limit after MAX_TOKENS.`;
                    onDelta?.('');
                    continue;
                  }
                  const error = new ResponseTooLongError('chat', limit);
                  ledger.append({ ...done, ok: false, error: describe(error) });
                  throw error;
                }
                ledger.append({ ...done, ok: true });
                history.push(
                  { role: 'user', parts: [{ type: 'text', text: prompt }] },
                  { role: 'model', parts: [{ type: 'text', text }] },
                );
                return { text, route: done.routeUsed, ms: done.ms };
              } catch (thrown) {
                if (thrown instanceof ResponseTooLongError) throw thrown;
                const error = (thrown as { chatCause?: unknown }).chatCause ?? thrown;
                const streamed = (thrown as { chatStreamed?: boolean }).chatStreamed === true;
                const slow = error instanceof CloudSlowError;
                const limited = rateLimitInfo(error);
                ledger.append({
                  ...row,
                  routeUsed: null,
                  charsOut: 0,
                  ms: Math.round(now() - t0),
                  ok: false,
                  error: slow
                    ? `TimeoutError: no answer from ${cloudModel} within ${Math.round(timeoutMs() / 1000)} s; abandoned.`
                    : describe(error),
                  ...(limited ? { rateLimit: { ...limited, model: cloudModel } } : {}),
                  ...(slow ? { timeout: { afterMs: timeoutMs(), model: cloudModel } } : {}),
                });
                lastError = error;
                // Anything shown so far is withdrawn before another try, so a reply never restarts mid-way.
                if (streamed) onDelta?.('');
                // A per-day quota will not come back today: do not call this model again until reset.
                if (limited && isPerDay(limited))
                  skips.skip(cloudModel, dailyResetAt(limited, clock()));
                // HTTP 500 or 503: retry the same model once after about 2 s.
                if (!limited && !slow && !retriedSame && retriesSameModel(error)) {
                  retriedSame = true;
                  const wait = serverRetryWait();
                  note = `HTTP ${serverStatus(error)} from ${cloudModel}; retried the same model once after ${wait} ms.`;
                  await sleep(wait);
                  continue;
                }
                const reason = limited
                  ? isPerDay(limited)
                    ? 'per-day 429'
                    : '429'
                  : slow
                    ? 'timeout'
                    : isServerError(error)
                      ? 'server error'
                      : 'error';
                const next = models[i + 1];
                note = next
                  ? `${reason} from ${cloudModel}; tried the next chat model, ${next}.`
                  : undefined;
                break;
              }
            }
          }
          // Every model failed: say why, from the last failure.
          if (chain().length === 0) throw new DailyLimitError('chat', nextReset());
          const limited = rateLimitInfo(lastError);
          if (limited) throw new CloudBusyError('chat', limited);
          if (lastError instanceof CloudSlowError) throw lastError;
          if (isServerError(lastError))
            throw new CloudBusyError('chat', { status: serverStatus(lastError) });
          throw lastError;
        },
      };
    },
  };
}
