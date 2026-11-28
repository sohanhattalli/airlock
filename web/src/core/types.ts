// Core data types for the Airlock pipeline (docs/SPEC.md section 4).
// Pure TypeScript: no React, no Firebase.

/** Every kind of entity Airlock can detect. DATE and MONEY are detected but not masked by default. */
export type EntityType =
  'PERSON' | 'ORG' | 'ADDRESS' | 'ID' | 'EMAIL' | 'PHONE' | 'ACCOUNT' | 'URL' | 'DATE' | 'MONEY';

/** Where an entity came from: a deterministic detector, the on-device model, or the user. */
export type EntitySource = 'detector' | 'model' | 'user';

/** One identifying value and its stable placeholder. Never leaves the device. */
export interface Entity {
  id: string;
  type: EntityType;
  /** For example "[PERSON_1]". The same value always maps to the same placeholder. */
  placeholder: string;
  /** The original text as it appears in the document. */
  value: string;
  /** Other spellings of the same value found in the document. */
  variants: string[];
  source: EntitySource;
  /** When false, the value is left visible in the masked text. */
  enabled: boolean;
  /** IBANs only: whether the mod-97 check passed. For the lab report; masking ignores it. */
  checksumValid?: boolean;
  /**
   * A possible name from the missed-name safety net that no model confirmed. Masked by default;
   * the Shield screen lists it so the person can unmask a false positive.
   */
  suspected?: boolean;
}

/** "full" when on-device extraction ran on every chunk; "basic" when only detectors ran. */
export type ShieldLevel = 'full' | 'basic';

/** The per-document entity map. Never leaves the device. */
export interface EntityMap {
  docId: string;
  entities: Entity[];
  shieldLevel: ShieldLevel;
}

/** A contiguous slice of the document; start and end are character offsets, end exclusive. */
export interface Chunk {
  index: number;
  text: string;
  start: number;
  end: number;
}

/** A pipeline step that calls a model. "diagnostic" is used only by the hidden /lab page. */
export type Step =
  'transcribe' | 'mask' | 'quickRead' | 'deepReview' | 'liteReview' | 'chat' | 'diagnostic';

/** The route a model call actually took. */
export type Route = 'ON_DEVICE' | 'IN_CLOUD';

/** The inference mode a step asked for. */
export type ModeRequested =
  'PREFER_ON_DEVICE' | 'ONLY_ON_DEVICE' | 'PREFER_IN_CLOUD' | 'ONLY_IN_CLOUD';

/**
 * "call": a model was called. "blocked": the gateway refused before calling (nothing was sent).
 * "event": a pipeline note with no model call, such as a re-chunk.
 */
export type LedgerKind = 'call' | 'blocked' | 'event';

/** Explicit settings for a model instance (AGENTS.md R11). */
export interface ModelSettings {
  /** Cloud model name; null when the step can only run on-device. */
  cloudModel: string | null;
  /** Cloud-side output limit; null when the step can only run on-device (no on-device option exists). */
  maxOutputTokens: number | null;
  /** Name of the response schema, or null for free text. */
  schema: string | null;
  /** Cloud thinking level, or null for the model's default (and for on-device steps). */
  thinkingLevel?: string | null;
}

/** Token counts the cloud reports for one response. On-device responses report none. */
export interface TokenUsage {
  promptTokens?: number;
  outputTokens?: number;
  /** Thinking tokens, which count against maxOutputTokens. */
  thoughtsTokens?: number;
}

/** One record in the outbound ledger: written for every model call, refusal and pipeline event. */
export interface LedgerEntry {
  id: string;
  docId: string;
  kind: LedgerKind;
  step: Step;
  modeRequested: ModeRequested;
  /** Null when no model answered. */
  routeUsed: Route | null;
  charsIn: number;
  charsOut: number;
  /** The exact prompt sent. Empty for blocked entries and events, because nothing was sent. */
  payload: string;
  ms: number;
  /** ISO 8601 timestamp. */
  at: string;
  promptVersion: string;
  settings: ModelSettings;
  /** 1 for the first try; higher for retries. */
  attempt: number;
  ok: boolean;
  error?: string;
  note?: string;
  /** Why the model stopped, for example "STOP" or "MAX_TOKENS". Cloud responses only. */
  finishReason?: string;
  usage?: TokenUsage;
  /** Set when the cloud answered 429 (rate limit or quota). */
  rateLimit?: { status: number; model: string | null; retryAfter?: string; quota?: string };
  /** Set when the call was abandoned because the model had not answered in time. */
  timeout?: { afterMs: number; model: string | null };
  /**
   * Events only: how many name-like values the person chose to send as written ("Send anyway")
   * that are not already unmasked entities in the map. A count, never the values.
   */
  unmaskedByChoice?: number;
}

/** Result of the quick read step, merged across chunks. */
export interface QuickRead {
  docType: string;
  parties: string[];
  keyDates: { label: string; date: string }[];
  money: { label: string; amount: string }[];
  /** At most 5. */
  obligations: string[];
  /** At most 3. */
  watchOuts: string[];
  /** The route taken by each chunk call. */
  routes: Route[];
}

export type Severity = 'low' | 'medium' | 'high';

/** One clause the deep review points out. */
export interface Flag {
  clauseQuote: string;
  severity: Severity;
  why: string;
  askBeforeSigning: string;
  /** True when clauseQuote was found verbatim in the masked document. */
  quoteVerified: boolean;
  /** True when the model's quote was replaced by the closest real sentence (see quoteCheck.ts). */
  quoteRepaired?: boolean;
  /**
   * True when the flag reports an instruction aimed at AI and the deterministic detector
   * (core/injection.ts findInjections) found that sentence too. Never set from model output alone.
   */
  injection?: boolean;
}

/** Result of the deep review (or the lite offline review when lite is true). */
export interface DeepReview {
  summary: string;
  flags: Flag[];
  missingClauses: string[];
  negotiationPoints: string[];
  lite: boolean;
  route: Route;
  /** Why a lite review ran instead of the cloud review, for the lite review banner. */
  liteReason?: string;
  /** Development only: set when this is a recorded review replayed without any cloud call. */
  replay?: string;
}

/** What the user is shown about what left the device. */
export interface Receipt {
  shieldLevel: ShieldLevel;
  withheldByType: Partial<Record<EntityType, number>>;
  charsDocument: number;
  /** Headline: masked contract text sent to the cloud (counted each time it is sent). */
  contractCharsSent: number;
  /** Airlock's own instructions sent to the cloud (prompt text outside the data blocks). */
  instructionCharsSent: number;
  /** The person's questions and the earlier review, sent to the cloud with chat turns. */
  otherCharsSent: number;
  /** All of the above: every character sent to the cloud. */
  charsSentToCloud: number;
  /**
   * Items sent to the cloud unmasked because the person chose to: values they unmasked that
   * appear in what was sent, plus name-like text they sent with "Send anyway". 0 means everything
   * identifying that Airlock found was masked.
   */
  unmaskedByChoice: number;
  routes: { step: Step; route: Route; count: number }[];
  entries: LedgerEntry[];
}
