// On-device evaluations, run by hand in Chrome with Gemini Nano from /lab/eval (development builds
// only). Automated Chrome has no Gemini Nano, so these cannot run from a script.
//   mask:    Full shield masking on every fixture, three runs each (stability). On-device only.
//   offline: the whole pipeline with the network off: quick read route, lite review, time taken.
//   speed:   time per step, and the wait after "Looks right, continue", with the cloud switched off.
// Pure apart from the injected gateway and clock. Fixtures are fictional, so results may quote them.
import type { Gateway } from '../core/gateway';
import { NAME_CHECK_PROMPT_VERSION } from '../core/nameCheck';
import type { Ledger } from '../core/ledger';
import { createPipeline, type PipelineState } from '../core/pipeline';
import { runShield } from '../core/shield';
import type { Fixture } from '../core/testing/fixtures';
import type { EntityMap, EntityType, LedgerEntry } from '../core/types';
import { MASK_CATEGORIES } from './evalOffline';
import { scoreMasking, type Score } from './maskEval';
import { pct } from './proof';

// ---------- Full shield masking ----------

export interface FullShieldRun {
  fixture: string;
  set: 'sample' | 'clean';
  run: number;
  shieldLevel: string;
  total: number;
  recalled: number;
  perType: { type: EntityType; total: number; recalled: number }[];
  missed: { type: EntityType; value: string; partial: boolean }[];
  falsePositives: { text: string; type: EntityType; source: string; verdict: string }[];
  /** Names the safety net confirmed and masked, and whether each is a truth PERSON. */
  netConfirmed: { text: string; truePerson: boolean }[];
  /** Names the on-device model rejected (shown as possible names, not masked). */
  netPossible: string[];
  /** Truth values recalled only because of the safety net. */
  netAdded: string[];
  /** Truth ORG values recalled only because of the organisation detector. */
  orgDetectorAdded: string[];
  chunkMs: number[];
  chunkErrors: number;
  nameChecks: number;
  totalMs: number;
}

const recalledSet = (truth: Fixture['truth'], s: Score) => {
  const missed = new Set(s.missed.map((m) => `${m.type}\u0000${m.value}`));
  return new Set(
    truth.entities
      .filter((e) => !missed.has(`${e.type}\u0000${e.value}`))
      .map((e) => `${e.type}\u0000${e.value}`),
  );
};

/** Truth values recalled with the full map but not with `without` (what the removed entities added). */
function added(f: Fixture, full: Score, without: EntityMap): string[] {
  const withAll = recalledSet(f.truth, full);
  const less = recalledSet(f.truth, scoreMasking(f.text, f.truth, without));
  return [...withAll].filter((k) => !less.has(k)).map((k) => k.split('\u0000')[1] ?? '');
}

/** Masks one fixture once with the real shield (on-device only) and scores it; never throws. */
export async function fullShieldOnce(
  f: Fixture,
  set: 'sample' | 'clean',
  run: number,
  gateway: Gateway,
  ledger: Ledger,
  chunkChars: number,
  now: () => number,
): Promise<FullShieldRun> {
  const docId = `eval-mask:${f.name}:${run}:${Date.now()}`;
  const t0 = now();
  const { map, extraction, nameNet } = await runShield(f.text, docId, gateway, chunkChars);
  const totalMs = Math.round(now() - t0);
  const score = scoreMasking(f.text, f.truth, map);
  const confirmed = new Set(nameNet.confirmed.map((c) => c.text));
  const persons = new Set(f.truth.entities.filter((e) => e.type === 'PERSON').map((e) => e.value));
  const without = (drop: (e: EntityMap['entities'][number]) => boolean): EntityMap => ({
    ...map,
    entities: map.entities.filter((e) => !drop(e)),
  });
  const entries = ledger.entriesFor(docId);
  return {
    fixture: f.name,
    set,
    run,
    shieldLevel: map.shieldLevel,
    total: score.total,
    recalled: score.recalled,
    perType: score.perType,
    missed: score.missed.map((m) => ({ type: m.type, value: m.value, partial: m.partial })),
    falsePositives: score.falsePositives.map((x) => ({
      text: x.text,
      type: x.type,
      source: x.source,
      verdict: x.verdict,
    })),
    netConfirmed: nameNet.confirmed.map((c) => ({ text: c.text, truePerson: persons.has(c.text) })),
    netPossible: nameNet.possible.map((c) => c.text),
    netAdded: added(
      f,
      score,
      without((e) => confirmed.has(e.value)),
    ),
    orgDetectorAdded: added(
      f,
      score,
      without((e) => e.type === 'ORG' && e.source === 'detector'),
    ),
    chunkMs: extraction.chunks.filter((c) => c.error === undefined).map((c) => c.ms),
    chunkErrors: extraction.chunks.filter((c) => c.error !== undefined).length,
    nameChecks: entries.filter(
      (e) => e.kind === 'call' && e.promptVersion === NAME_CHECK_PROMPT_VERSION,
    ).length,
    totalMs,
  };
}

export interface FullShieldGroup {
  fixtures: number;
  runs: number;
  /** Pooled over every run: recalled and total are summed across runs. */
  perCategory: {
    type: EntityType;
    total: number;
    recalled: number;
    recallPct: number | null;
    perRunPct: (number | null)[];
  }[];
  overall: {
    total: number;
    recalled: number;
    recallPct: number | null;
    perRunPct: (number | null)[];
  };
  /** Distinct (fixture, text) false positives over all runs, and per run. */
  falsePositives: {
    distinct: number;
    harmful: number;
    harmless: number;
    review: number;
    perRun: number[];
    harmfulPerRun: number[];
  };
  nameNet: {
    /** Per run, summed over fixtures. */
    confirmedPerRun: number[];
    confirmedNotPersonPerRun: number[];
    addedPerRun: number[];
    possiblePerRun: number[];
  };
  orgDetector: { addedPerRun: number[]; orgTotal: number };
  stability: {
    /** Per fixture: recall in each run (percent) and the spread (max minus min, points). */
    perFixture: { fixture: string; recallPct: (number | null)[]; spreadPts: number }[];
    maxSpreadPts: number;
    overallSpreadPts: number;
    /** Truth values recalled in some runs but not in all. */
    flakyValues: { fixture: string; type: EntityType; value: string; recalledIn: number }[];
  };
  /** Runs where a section failed on the device, so the shield fell back to basic. */
  basicFallbacks: number;
}

const sum = (xs: number[]) => xs.reduce((a, x) => a + x, 0);
const spread = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? Math.round((Math.max(...v) - Math.min(...v)) * 10) / 10 : 0;
};

/** Aggregates the runs of one fixture set. */
export function summariseFullShield(rows: FullShieldRun[], runs: number): FullShieldGroup {
  const runIds = Array.from({ length: runs }, (_, i) => i + 1);
  const ofRun = (r: number) => rows.filter((x) => x.run === r);
  const fixtures = [...new Set(rows.map((r) => r.fixture))];
  const typeCount = (rs: FullShieldRun[], t: EntityType) => {
    const p = rs.flatMap((r) => r.perType.filter((x) => x.type === t));
    return { total: sum(p.map((x) => x.total)), recalled: sum(p.map((x) => x.recalled)) };
  };
  const fpKey = (r: FullShieldRun, text: string) => `${r.fixture}\u0000${text}`;
  const fps = new Map<string, string>();
  for (const r of rows) for (const f of r.falsePositives) fps.set(fpKey(r, f.text), f.verdict);
  const verdicts = [...fps.values()];

  const flaky: FullShieldGroup['stability']['flakyValues'] = [];
  for (const name of fixtures) {
    const own = rows.filter((r) => r.fixture === name);
    const counts = new Map<string, { type: EntityType; value: string; missedIn: number }>();
    for (const r of own)
      for (const m of r.missed) {
        const k = `${m.type}\u0000${m.value}`;
        const c = counts.get(k) ?? { type: m.type, value: m.value, missedIn: 0 };
        c.missedIn++;
        counts.set(k, c);
      }
    for (const c of counts.values())
      if (c.missedIn < own.length)
        flaky.push({
          fixture: name,
          type: c.type,
          value: c.value,
          recalledIn: own.length - c.missedIn,
        });
  }
  const perFixture = fixtures.map((name) => {
    const recallPct = runIds.map((r) => {
      const x = rows.find((y) => y.fixture === name && y.run === r);
      return x ? pct(x.recalled, x.total) : null;
    });
    return { fixture: name, recallPct, spreadPts: spread(recallPct) };
  });
  const overallPerRun = runIds.map((r) =>
    pct(sum(ofRun(r).map((x) => x.recalled)), sum(ofRun(r).map((x) => x.total))),
  );
  return {
    fixtures: fixtures.length,
    runs,
    perCategory: MASK_CATEGORIES.map((type) => {
      const c = typeCount(rows, type);
      return {
        type,
        ...c,
        recallPct: pct(c.recalled, c.total),
        perRunPct: runIds.map((r) => {
          const x = typeCount(ofRun(r), type);
          return pct(x.recalled, x.total);
        }),
      };
    }),
    overall: {
      total: sum(rows.map((r) => r.total)),
      recalled: sum(rows.map((r) => r.recalled)),
      recallPct: pct(sum(rows.map((r) => r.recalled)), sum(rows.map((r) => r.total))),
      perRunPct: overallPerRun,
    },
    falsePositives: {
      distinct: fps.size,
      harmful: verdicts.filter((v) => v === 'harmful').length,
      harmless: verdicts.filter((v) => v === 'harmless').length,
      review: verdicts.filter((v) => v === 'review').length,
      perRun: runIds.map((r) => sum(ofRun(r).map((x) => x.falsePositives.length))),
      harmfulPerRun: runIds.map((r) =>
        sum(ofRun(r).map((x) => x.falsePositives.filter((f) => f.verdict === 'harmful').length)),
      ),
    },
    nameNet: {
      confirmedPerRun: runIds.map((r) => sum(ofRun(r).map((x) => x.netConfirmed.length))),
      confirmedNotPersonPerRun: runIds.map((r) =>
        sum(ofRun(r).map((x) => x.netConfirmed.filter((c) => !c.truePerson).length)),
      ),
      addedPerRun: runIds.map((r) => sum(ofRun(r).map((x) => x.netAdded.length))),
      possiblePerRun: runIds.map((r) => sum(ofRun(r).map((x) => x.netPossible.length))),
    },
    orgDetector: {
      addedPerRun: runIds.map((r) => sum(ofRun(r).map((x) => x.orgDetectorAdded.length))),
      orgTotal: typeCount(ofRun(1), 'ORG').total,
    },
    stability: {
      perFixture,
      maxSpreadPts: Math.max(0, ...perFixture.map((p) => p.spreadPts)),
      overallSpreadPts: spread(overallPerRun),
      flakyValues: flaky,
    },
    basicFallbacks: rows.filter((r) => r.shieldLevel !== 'full').length,
  };
}

// ---------- Offline and speed: the whole pipeline ----------

export interface StepTime {
  step: string;
  route: string | null;
  calls: number;
  ms: number;
}

export interface PipelineRun {
  fixture: string;
  scenario: string;
  online: boolean;
  shieldLevel: string;
  /** Time to mask, including the name safety net (pipeline timing). */
  maskMs: number;
  /** Quick read sections already done when the masking was confirmed. */
  quickDoneAtConfirm: { done: number; total: number };
  /** From "Looks right, continue" until the complete quick read is on screen. */
  waitAfterContinueMs: number;
  quickReadRoutes: string[];
  /** Deep review: lite or cloud, its reason, and how long it took (null when not run). */
  review: {
    lite: boolean;
    route: string;
    liteReason: string | null;
    flags: number;
    ms: number;
  } | null;
  /** Model time per step, summed from the ledger. */
  steps: StepTime[];
  /** Ledger entries whose route was the cloud (must be 0 offline and in the speed run). */
  cloudCalls: number;
  totalMs: number;
  error?: string;
}

/** Sums model time per step and route from ledger entries. */
export function stepTimes(entries: readonly LedgerEntry[]): StepTime[] {
  const out = new Map<string, StepTime>();
  for (const e of entries) {
    if (e.kind !== 'call') continue;
    const k = `${e.step}\u0000${e.routeUsed ?? ''}`;
    const t = out.get(k) ?? { step: e.step, route: e.routeUsed, calls: 0, ms: 0 };
    t.calls++;
    t.ms += e.ms;
    out.set(k, t);
  }
  return [...out.values()];
}

export interface PipelineRunOptions {
  fixture: Fixture;
  scenario: string;
  gateway: Gateway;
  ledger: Ledger;
  config: { chunkChars(): number; maxDocChars(): number; promptVersion(): string };
  online: () => boolean;
  /** Milliseconds on the Shield screen before "Looks right, continue" (a person checking). */
  reviewDelayMs: number;
  /** Run the deep review step after the quick read (offline this becomes the lite review). */
  review: boolean;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

/** Runs one document through the real pipeline, confirming as a person would; never throws. */
export async function timedPipeline(o: PipelineRunOptions): Promise<PipelineRun> {
  const docId = `eval-pipe:${o.fixture.name}:${o.scenario}:${Date.now()}`;
  const p = createPipeline({
    gateway: o.gateway,
    config: o.config,
    online: o.online,
    newDocId: () => docId,
    now: o.now,
  });
  const t0 = o.now();
  // Read fresh each time: the pipeline moves on while we wait.
  const cur = (): PipelineState => p.getState();
  const base = {
    fixture: o.fixture.name,
    scenario: o.scenario,
    online: o.online(),
  };
  const finish = (partial: Partial<PipelineRun> & { error?: string }): PipelineRun => {
    const entries = o.ledger.entriesFor(docId);
    const now0 = cur();
    const doc = 'doc' in now0 ? now0.doc : null;
    return {
      ...base,
      shieldLevel: doc?.map.shieldLevel ?? 'none',
      maskMs: doc?.timings.mask ?? 0,
      quickDoneAtConfirm: { done: 0, total: 0 },
      waitAfterContinueMs: 0,
      quickReadRoutes: [],
      review: null,
      steps: stepTimes(entries),
      cloudCalls: entries.filter((e) => e.routeUsed === 'IN_CLOUD').length,
      totalMs: Math.round(o.now() - t0),
      ...partial,
    };
  };
  try {
    await p.ingest(o.fixture.text);
    if (cur().status !== 'awaitingShieldReview')
      throw new Error(`masking ended in ${cur().status}`);
    await o.sleep(o.reviewDelayMs);
    const before = cur();
    const atConfirm =
      before.status === 'awaitingShieldReview'
        ? { done: before.quick.done, total: before.quick.total }
        : { done: 0, total: 0 };
    const c0 = o.now();
    await p.confirmShield();
    const waitAfterContinueMs = Math.round(o.now() - c0);
    const after = cur();
    const quick = 'quickRead' in after ? after.quickRead : null;
    if (!quick) throw new Error(`quick read ended in ${cur().status}`);
    let review: PipelineRun['review'] = null;
    if (o.review) {
      const r0 = o.now();
      p.requestDeepReview();
      await p.confirmDeepReview();
      const s = cur();
      if (s.status !== 'done') throw new Error(`review ended in ${s.status}`);
      review = {
        lite: s.review.lite,
        route: s.review.route,
        liteReason: s.review.liteReason ?? null,
        flags: s.review.flags.length,
        ms: Math.round(o.now() - r0),
      };
    }
    return finish({
      quickDoneAtConfirm: atConfirm,
      waitAfterContinueMs,
      quickReadRoutes: quick.routes,
      review,
    });
  } catch (e) {
    return finish({ error: e instanceof Error ? e.message : String(e) });
  }
}
