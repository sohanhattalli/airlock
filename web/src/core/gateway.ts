// The model gateway: the only module that creates models or calls them (AGENTS.md R4b).
// Every call is checked (kill switch, leak, budget, route) and written to the ledger.
import {
  getGenerativeModel,
  InferenceMode,
  Schema,
  type AI,
  type Content,
  type HybridParams,
  type LanguageModelExpected,
} from 'firebase/ai';
import { validate, type NamedSchema, type SchemaDef } from '@shared/schemas/def';
import { maskSchema } from '@shared/schemas/mask';
import { readDeviceStatus, type DeviceStatus } from './deviceStatus';
import type { Ledger, NewLedgerEntry } from './ledger';
import { findLeaks } from './mask';
import { toRoute } from './route';
import type { EntityMap, ModeRequested, ModelSettings, Route, Step } from './types';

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
  needsSchema: boolean;
  inputs: LanguageModelExpected[];
}

const EN_TEXT: LanguageModelExpected[] = [{ type: 'text', languages: ['en'] }];
const IMAGE_AND_TEXT: LanguageModelExpected[] = [
  { type: 'image' },
  { type: 'text', languages: ['en'] },
];

const STEP_SPECS: Record<Exclude<Step, 'diagnostic'>, StepSpec> = {
  transcribe: {
    mode: InferenceMode.ONLY_ON_DEVICE,
    raw: true,
    cloudModel: null,
    maxOutputTokens: null,
    needsSchema: false,
    inputs: IMAGE_AND_TEXT,
  },
  mask: {
    mode: InferenceMode.ONLY_ON_DEVICE,
    raw: true,
    cloudModel: null,
    maxOutputTokens: null,
    needsSchema: true,
    inputs: EN_TEXT,
  },
  quickRead: {
    mode: InferenceMode.PREFER_ON_DEVICE,
    raw: false,
    cloudModel: 'fast',
    maxOutputTokens: 1024,
    needsSchema: true,
    inputs: EN_TEXT,
  },
  deepReview: {
    mode: InferenceMode.PREFER_IN_CLOUD,
    raw: false,
    cloudModel: 'deep',
    maxOutputTokens: 4096,
    needsSchema: true,
    inputs: EN_TEXT,
  },
  liteReview: {
    mode: InferenceMode.ONLY_ON_DEVICE,
    raw: false,
    cloudModel: null,
    maxOutputTokens: null,
    needsSchema: true,
    inputs: EN_TEXT,
  },
  chat: {
    mode: InferenceMode.ONLY_IN_CLOUD,
    raw: false,
    cloudModel: 'deep',
    maxOutputTokens: 1024,
    needsSchema: false,
    inputs: EN_TEXT,
  },
};

const DIAGNOSTIC_MAX_OUTPUT_TOKENS = 512;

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
): HybridParams {
  const fb = schema ? toFirebaseSchema(schema.def) : undefined;
  const params: HybridParams = { mode };
  if (canReachCloud(mode) && cloudModel !== null) {
    params.inCloudParams = {
      model: cloudModel,
      ...(systemInstruction !== undefined ? { systemInstruction } : {}),
      generationConfig: {
        ...(maxOutputTokens !== null ? { maxOutputTokens } : {}),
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
export interface ModelLike {
  generateContent(
    prompt: string,
  ): Promise<{ response: { text(): string; inferenceSource?: string } }>;
  initializeDeviceModel(onDownloadProgress?: (progressValue: number) => void): Promise<void>;
  startChat?(params: { history: Content[] }): ChatLike;
}

/** The parts of the SDK's ChatSession the gateway uses. */
export interface ChatLike {
  sendMessageStream(message: string): Promise<{
    stream: AsyncIterable<{ text(): string }>;
    response: Promise<{ text(): string; inferenceSource?: string }>;
  }>;
}

export interface GatewayConfig {
  cloudEnabled(): boolean;
  cloudModelFast(): string;
  cloudModelDeep(): string;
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
  readStatus?: () => Promise<DeviceStatus>;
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
  recordEvent(event: { docId: string; step: Step; promptVersion: string; note: string }): void;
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
  const schemas: Partial<Record<Step, NamedSchema>> = { mask: maskSchema, ...deps.schemas };
  const factory =
    deps.createModel ??
    ((params: HybridParams): ModelLike => {
      if (!deps.ai) throw new GatewayMisuseError('createGateway needs an AI instance.');
      return getGenerativeModel(deps.ai, params);
    });
  const cache = new Map<string, ModelLike>();

  const cloudModelFor = (key: CloudModelKey | null) =>
    key === 'fast' ? config.cloudModelFast() : key === 'deep' ? config.cloudModelDeep() : null;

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

  async function execute(ctx: CallContext, prompt: string, m: () => ModelLike): Promise<RunResult> {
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

    const instance = m();
    let attempt = 0;
    for (let schemaTry = 0; ; schemaTry++) {
      // One logical call, retried on transient failures.
      let answer: { text: string; route: Route | null; ms: number };
      for (let transient = 0; ; transient++) {
        attempt++;
        const t0 = now();
        try {
          const result = await instance.generateContent(prompt);
          answer = {
            text: result.response.text(),
            route: toRoute(result.response.inferenceSource),
            ms: Math.round(now() - t0),
          };
          break;
        } catch (error) {
          ledger.append({
            ...ctx.base,
            kind: 'call',
            routeUsed: null,
            charsIn: prompt.length,
            charsOut: 0,
            payload: prompt,
            ms: Math.round(now() - t0),
            attempt,
            ok: false,
            error: describe(error),
          });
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
          ...ctx.base,
          kind: 'call',
          routeUsed: answer.route,
          charsIn: prompt.length,
          charsOut,
          payload: prompt,
          ms: answer.ms,
          attempt,
          ok,
          ...(error !== undefined ? { error } : {}),
        });

      if (ctx.raw && answer.route !== 'ON_DEVICE') {
        const error = new RawRouteError(ctx.step, answer.route);
        record(false, 0, describe(error));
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
  ): ModelSettings {
    return { cloudModel, maxOutputTokens, schema: schema?.name ?? null };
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
      const ctx: CallContext = {
        base: {
          docId: req.docId,
          step: req.step,
          modeRequested: modeName(mode),
          promptVersion: req.promptVersion,
          settings: settings(cloudModel, maxOutputTokens, schema),
          ...(note !== undefined ? { note } : {}),
        },
        mode,
        entityMap: req.entityMap,
        allowRaw: req.allowRaw === true,
        raw: spec.raw,
        schema,
        step: req.step,
        guard: req.guard,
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
      return execute(ctx, req.prompt, () =>
        model(`${req.step}|${mode}|${cloudModel ?? ''}|${schema?.name ?? ''}`, () =>
          hybridParams(mode, cloudModel, maxOutputTokens, schema, spec.inputs),
        ),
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
      return execute(ctx, req.prompt, () =>
        model(`diagnostic|${mode}|${cloudModel ?? ''}|${req.schema?.name ?? ''}`, () =>
          hybridParams(mode, cloudModel, maxOutputTokens, req.schema, EN_TEXT),
        ),
      );
    },

    recordEvent({ docId, step, promptVersion, note }) {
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
      });
    },

    prepareDeviceModel(onProgress) {
      const spec = STEP_SPECS.mask;
      // Same cache key as runModel uses for the mask step, so the prepared instance is reused.
      const instance = model(`mask|${spec.mode}||${schemas.mask?.name ?? ''}`, () =>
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
      const cloudModel = config.cloudModelDeep();
      const maxOutputTokens = spec.maxOutputTokens;
      const ctx: CallContext = {
        base: {
          docId: req.docId,
          step: 'chat',
          modeRequested: modeName(mode),
          promptVersion: req.promptVersion,
          settings: settings(cloudModel, maxOutputTokens, undefined),
        },
        mode,
        entityMap: req.entityMap,
        allowRaw: false,
        raw: false,
        schema: undefined,
        step: 'chat',
      };
      // Our own copy of what has been sent, for the leak check and the exact ledger payload.
      const history: Content[] = [
        { role: 'user', parts: [{ type: 'text', text: req.context }] },
        { role: 'model', parts: [{ type: 'text', text: req.contextReply }] },
      ];
      let session: ChatLike | null = null;
      const getSession = (): ChatLike => {
        if (session) return session;
        const m = model(`chat|${mode}|${cloudModel}|${req.promptVersion}`, () =>
          hybridParams(
            mode,
            cloudModel,
            maxOutputTokens,
            undefined,
            spec.inputs,
            req.systemInstruction,
          ),
        );
        if (!m.startChat) throw new GatewayMisuseError('The model instance does not support chat.');
        session = m.startChat({ history: structuredClone(history) });
        return session;
      };
      const textOf = (c: Content) => c.parts.map((p) => ('text' in p ? p.text : '')).join('');

      return {
        async send(prompt, onDelta) {
          if (!config.cloudEnabled()) refuse(ctx, new CloudDisabledError('chat'));
          // Everything the cloud receives on this turn: system instruction, history and the new message.
          const payload = [
            `[system]\n${req.systemInstruction}`,
            ...history.map((t) => `[${t.role}]\n${textOf(t)}`),
            `[user]\n${prompt}`,
          ].join('\n\n');
          const leaks = findLeaks(payload, req.entityMap);
          if (leaks.length > 0) refuse(ctx, new LeakError(leaks.map((e) => e.placeholder)));

          const chat = getSession();
          let attempt = 0;
          for (let transient = 0; ; transient++) {
            attempt++;
            const t0 = now();
            let streamed = false;
            try {
              const result = await chat.sendMessageStream(prompt);
              let soFar = '';
              for await (const piece of result.stream) {
                streamed = true;
                soFar += piece.text();
                onDelta?.(soFar);
              }
              const response = await result.response;
              const text = response.text();
              const route = toRoute(response.inferenceSource);
              const ms = Math.round(now() - t0);
              ledger.append({
                ...ctx.base,
                kind: 'call',
                routeUsed: route,
                charsIn: payload.length,
                charsOut: text.length,
                payload,
                ms,
                attempt,
                ok: true,
              });
              history.push(
                { role: 'user', parts: [{ type: 'text', text: prompt }] },
                { role: 'model', parts: [{ type: 'text', text }] },
              );
              return { text, route, ms };
            } catch (error) {
              ledger.append({
                ...ctx.base,
                kind: 'call',
                routeUsed: null,
                charsIn: payload.length,
                charsOut: 0,
                payload,
                ms: Math.round(now() - t0),
                attempt,
                ok: false,
                error: describe(error),
              });
              const delay = BACKOFF_MS[transient];
              // Retry only if nothing has streamed yet, so the user never sees a reply restart.
              if (!streamed && delay !== undefined && isTransient(error)) {
                await sleep(delay);
                continue;
              }
              throw error;
            }
          }
        },
      };
    },
  };
}
