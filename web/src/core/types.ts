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

/** A pipeline step that calls a model. */
export type Step = 'transcribe' | 'mask' | 'quickRead' | 'deepReview' | 'liteReview' | 'chat';

/** The route a model call actually took. */
export type Route = 'ON_DEVICE' | 'IN_CLOUD';

/** The inference mode a step asked for. */
export type ModeRequested =
  'PREFER_ON_DEVICE' | 'ONLY_ON_DEVICE' | 'PREFER_IN_CLOUD' | 'ONLY_IN_CLOUD';

/** One record in the outbound ledger: written for every model call. */
export interface LedgerEntry {
  id: string;
  docId: string;
  step: Step;
  modeRequested: ModeRequested;
  /** Null when the call failed before a route was chosen. */
  routeUsed: Route | null;
  charsIn: number;
  charsOut: number;
  /** The exact prompt payload sent. */
  payload: string;
  ms: number;
  /** ISO 8601 timestamp. */
  at: string;
  promptVersion: string;
  ok: boolean;
  error?: string;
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
}

/** Result of the deep review (or the lite offline review when lite is true). */
export interface DeepReview {
  summary: string;
  flags: Flag[];
  missingClauses: string[];
  negotiationPoints: string[];
  lite: boolean;
  route: Route;
}

/** What the user is shown about what left the device. */
export interface Receipt {
  shieldLevel: ShieldLevel;
  withheldByType: Partial<Record<EntityType, number>>;
  charsDocument: number;
  charsSentToCloud: number;
  routes: { step: Step; route: Route; count: number }[];
  entries: LedgerEntry[];
}
