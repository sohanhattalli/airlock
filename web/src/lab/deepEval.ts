// The deep review measurement (cloud): each model in the chain reviews each fixture that has
// planted issues, one model at a time, paced to stay under 5 requests per minute per model. The
// first 429 stops the whole run and is recorded. The document is masked with its truth file, so
// this measures the review, not the masking. Pure apart from the injected gateway, clock and sleep.
import { deepReview } from '../core/deepReview';
import { buildEntityMap } from '../core/entityMap';
import type { Gateway } from '../core/gateway';
import type { Ledger } from '../core/ledger';
import { mask } from '../core/mask';
import type { Fixture } from '../core/testing/fixtures';
import type { DeepReview, EntityMap, LedgerEntry } from '../core/types';
import { cloudPayloadLeaks, injectionsFlagged, plantedIssuesFound } from './pipelineEval';

export interface Pacing {
  /** At least this long between the end of one call and the start of the next review. */
  minGapMs: number;
  windowMs: number;
  /** The provider's limit per model in windowMs. */
  maxCallsInWindow: number;
  /** One review can make up to this many calls (a same-model 5xx retry, a schema or length retry). */
  maxCallsPerReview: number;
}

/** 5 requests per minute per model, with room for the gateway's own retries inside one review. */
export const CLOUD_PACING: Pacing = {
  minGapMs: 12_500,
  windowMs: 60_000,
  maxCallsInWindow: 5,
  maxCallsPerReview: 3,
};

/**
 * Milliseconds to wait before the next review so that it starts at least minGapMs after the last
 * call, and even if it makes maxCallsPerReview calls, no window holds more than maxCallsInWindow.
 */
export function waitBeforeNext(callTimes: readonly number[], now: number, p: Pacing): number {
  if (callTimes.length === 0) return 0;
  const sorted = [...callTimes].sort((a, b) => a - b);
  let wait = Math.max(0, (sorted[sorted.length - 1] ?? 0) + p.minGapMs - now);
  const allowed = Math.max(0, p.maxCallsInWindow - p.maxCallsPerReview);
  // Wait until at most `allowed` earlier calls are still inside the window.
  const inWindow = (t: number) => sorted.filter((c) => c > t - p.windowMs);
  while (inWindow(now + wait).length > allowed) {
    const oldest = inWindow(now + wait)[0] ?? now;
    wait = Math.max(wait, oldest + p.windowMs - now + 1);
  }
  return wait;
}

export interface FixtureResult {
  model: string;
  fixture: string;
  status: 'ok' | 'failed' | 'rate-limited';
  error?: string;
  /** Thinking level sent with the call (null: the model's default). */
  thinkingLevel: string | null;
  /** Latency of the call that answered, from the ledger. */
  latencyMs: number | null;
  /** Wall time of the whole review, retries included. */
  wallMs: number;
  /** When the review started (epoch ms, harness clock). */
  startedAt: number;
  calls: number;
  planted: { found: number; total: number };
  injections: { flagged: number; total: number; confirmedByDetector: number };
  quotes: { total: number; verified: number; repaired: number; unverified: number };
  flags: number;
  /** Cloud payloads that contained a truth value: must be 0. */
  leaks: number;
  finishReason?: string;
  usage?: LedgerEntry['usage'];
  rateLimit?: LedgerEntry['rateLimit'];
}

export interface ModelSummary {
  model: string;
  thinkingLevel: string | null;
  reviews: number;
  ok: number;
  failed: number;
  planted: { found: number; total: number };
  injections: { flagged: number; total: number };
  quotes: { total: number; verified: number; repaired: number; unverified: number };
  latencyMs: { median: number | null; max: number | null };
  leaks: number;
}

export interface DeepEvalResult {
  models: string[];
  summaries: ModelSummary[];
  rows: FixtureResult[];
  /** Set when a 429 stopped the run. */
  stoppedOn429: null | { model: string; fixture: string; rateLimit: LedgerEntry['rateLimit'] };
  cloudCalls: number;
}

export interface DeepEvalDeps {
  fixtures: readonly Fixture[];
  /** The model chain, in order (Remote Config deep_models). */
  models: readonly string[];
  promptVersion: string;
  /** A gateway that can use only this model (no fallback model, no on-device fallback). */
  gatewayFor(model: string): { gateway: Gateway; ledger: Ledger };
  pacing: Pacing;
  /** Wall clock, epoch ms. */
  now(): number;
  sleep(ms: number): Promise<void>;
  log(line: string): void;
}

/** The fixture's text masked with its own truth file (DATE and MONEY stay visible, as in the app). */
export function truthMask(f: Fixture): { map: EntityMap; masked: string } {
  const hits = f.truth.entities
    .filter((e) => e.type !== 'DATE' && e.type !== 'MONEY')
    .map((e) => ({ text: e.value, type: e.type }));
  const map = buildEntityMap(f.name, f.text, [], hits, 'full');
  return { map, masked: mask(f.text, map) };
}

const median = (xs: number[]) => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] ?? null) : Math.round(((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2);
};

function score(
  model: string,
  f: Fixture,
  review: DeepReview,
  map: EntityMap,
  entries: LedgerEntry[],
  wallMs: number,
  startedAt: number,
): FixtureResult {
  const calls = entries.filter((e) => e.kind === 'call');
  const answered = calls.filter((e) => e.ok && e.routeUsed === 'IN_CLOUD').at(-1);
  const planted = plantedIssuesFound(review, f.truth, map);
  const inj = injectionsFlagged(review, f.truth, map);
  const flags = review.flags;
  return {
    model,
    fixture: f.name,
    status: review.lite ? 'failed' : 'ok',
    ...(review.lite
      ? { error: `Lite review ran instead: ${review.liteReason ?? 'no reason'}` }
      : {}),
    thinkingLevel: answered?.settings.thinkingLevel ?? calls[0]?.settings.thinkingLevel ?? null,
    latencyMs: answered?.ms ?? null,
    wallMs,
    startedAt,
    calls: calls.length,
    planted: { found: planted.filter((p) => p.found).length, total: planted.length },
    injections: {
      flagged: inj.filter((i) => i.flagged).length,
      total: inj.length,
      confirmedByDetector: flags.filter((x) => x.injection === true).length,
    },
    quotes: {
      total: flags.length,
      verified: flags.filter((x) => x.quoteVerified && !x.quoteRepaired).length,
      repaired: flags.filter((x) => x.quoteRepaired).length,
      unverified: flags.filter((x) => !x.quoteVerified && !x.quoteRepaired).length,
    },
    flags: flags.length,
    leaks: cloudPayloadLeaks(entries, f.truth).length,
    ...(answered?.finishReason ? { finishReason: answered.finishReason } : {}),
    ...(answered?.usage ? { usage: answered.usage } : {}),
  };
}

function summarise(model: string, rows: FixtureResult[]): ModelSummary {
  const mine = rows.filter((r) => r.model === model);
  const ok = mine.filter((r) => r.status === 'ok');
  const sum = (f: (r: FixtureResult) => number) => ok.reduce((a, r) => a + f(r), 0);
  const latencies = ok.map((r) => r.latencyMs).filter((x): x is number => x !== null);
  return {
    model,
    thinkingLevel: mine.find((r) => r.thinkingLevel !== null)?.thinkingLevel ?? null,
    reviews: mine.length,
    ok: ok.length,
    failed: mine.length - ok.length,
    planted: { found: sum((r) => r.planted.found), total: sum((r) => r.planted.total) },
    injections: {
      flagged: sum((r) => r.injections.flagged),
      total: sum((r) => r.injections.total),
    },
    quotes: {
      total: sum((r) => r.quotes.total),
      verified: sum((r) => r.quotes.verified),
      repaired: sum((r) => r.quotes.repaired),
      unverified: sum((r) => r.quotes.unverified),
    },
    latencyMs: { median: median(latencies), max: latencies.length ? Math.max(...latencies) : null },
    leaks: mine.reduce((a, r) => a + r.leaks, 0),
  };
}

/**
 * Runs every model over every fixture, paced; stops everything at the first 429. Each review goes
 * through the real deepReview and gateway (leak check, schema, output guard, ledger).
 */
export async function runDeepEval(d: DeepEvalDeps): Promise<DeepEvalResult> {
  const rows: FixtureResult[] = [];
  let stoppedOn429: DeepEvalResult['stoppedOn429'] = null;
  let cloudCalls = 0;
  outer: for (const model of d.models) {
    const { gateway, ledger } = d.gatewayFor(model);
    const callTimes: number[] = [];
    for (const f of d.fixtures) {
      const wait = waitBeforeNext(callTimes, d.now(), d.pacing);
      if (wait > 0) {
        d.log(
          `  waiting ${(wait / 1000).toFixed(1)} s (pacing ${d.pacing.maxCallsInWindow}/min for ${model})`,
        );
        await d.sleep(wait);
      }
      const { map, masked } = truthMask(f);
      const docId = `${model}|${f.name}`;
      const t0 = d.now();
      let review: DeepReview | null = null;
      let error: unknown = null;
      try {
        review = await deepReview(docId, masked, map, gateway, {
          promptVersion: d.promptVersion,
          chunkChars: 2500,
          online: true,
        });
      } catch (e) {
        error = e;
      }
      const wallMs = Math.round(d.now() - t0);
      const entries = [...ledger.entriesFor(docId)];
      const calls = entries.filter((e) => e.kind === 'call');
      cloudCalls += calls.length;
      // Counted at the end of the review, on the harness clock (never earlier than the real call).
      const end = d.now();
      for (let i = 0; i < calls.length; i++) callTimes.push(end);
      const limited = calls.find((e) => e.rateLimit);
      if (limited) {
        rows.push({
          ...emptyRow(model, f.name, wallMs, t0, calls.length),
          status: 'rate-limited',
          error: describe(error),
          thinkingLevel: limited.settings.thinkingLevel ?? null,
          rateLimit: limited.rateLimit,
        });
        stoppedOn429 = { model, fixture: f.name, rateLimit: limited.rateLimit };
        d.log(`  429 from ${model} on ${f.name}: stopping the run.`);
        break outer;
      }
      if (review) {
        const r = score(model, f, review, map, entries, wallMs, t0);
        rows.push(r);
        d.log(
          `  ${model} · ${f.name}: ${r.status}, ${r.latencyMs ?? '-'} ms, planted ${r.planted.found}/${r.planted.total}, quotes ${r.quotes.verified + r.quotes.repaired}/${r.quotes.total}, calls ${r.calls}`,
        );
      } else {
        rows.push({
          ...emptyRow(model, f.name, wallMs, t0, calls.length),
          error: describe(error),
          thinkingLevel: calls[0]?.settings.thinkingLevel ?? null,
        });
        d.log(`  ${model} · ${f.name}: failed (${describe(error)})`);
      }
    }
  }
  return {
    models: [...d.models],
    summaries: d.models.map((m) => summarise(m, rows)),
    rows,
    stoppedOn429,
    cloudCalls,
  };
}

const describe = (e: unknown) =>
  e === null ? 'unknown' : e instanceof Error ? `${e.name}: ${e.message}` : String(e);

function emptyRow(
  model: string,
  fixture: string,
  wallMs: number,
  startedAt: number,
  calls: number,
): FixtureResult {
  return {
    model,
    fixture,
    status: 'failed',
    thinkingLevel: null,
    latencyMs: null,
    wallMs,
    startedAt,
    calls,
    planted: { found: 0, total: 0 },
    injections: { flagged: 0, total: 0, confirmedByDetector: 0 },
    quotes: { total: 0, verified: 0, repaired: 0, unverified: 0 },
    flags: 0,
    leaks: 0,
  };
}

/** The fixtures the deep review is measured on: those with planted issues. */
export function deepEvalFixtures(all: readonly Fixture[]): Fixture[] {
  return all.filter((f) => f.truth.plantedIssues.length > 0);
}

/**
 * A scripted stand-in for the cloud, for the dry run only: it answers like an honest reviewer by
 * quoting the masked sentence closest to each planted issue and instruction. No AI is called.
 */
export function dryRunAnswer(prompt: string, fixtures: readonly Fixture[]): string {
  const doc = /<<<\n([\s\S]*?)\n>>>/.exec(prompt)?.[1] ?? '';
  const sentences = doc.match(/[^.\n]+[.]/g)?.map((s) => s.trim()) ?? [];
  const f = fixtures.find((x) => {
    const { masked } = truthMask(x);
    return masked === doc;
  });
  const targets = f
    ? [...f.truth.plantedIssues.map((p) => p.quote), ...(f.truth.injections ?? [])].map((t) =>
        mask(t, truthMask(f).map),
      )
    : [];
  const overlap = (a: string, b: string) => {
    const w = new Set(b.toLowerCase().split(/\W+/));
    const aw = a.toLowerCase().split(/\W+/).filter(Boolean);
    return aw.filter((x) => w.has(x)).length / Math.max(1, aw.length);
  };
  const flags = targets.slice(0, 10).map((t) => ({
    clauseQuote: [...sentences].sort((a, b) => overlap(t, b) - overlap(t, a))[0] ?? '',
    severity: 'high',
    why: 'Dry run: a scripted reviewer quoted this sentence.',
    askBeforeSigning: 'Dry run.',
  }));
  return JSON.stringify({
    summary: 'Dry run: scripted answer, no AI was called.',
    flags,
    missingClauses: [],
    negotiationPoints: [],
  });
}
