// Offline evaluations: no model is called and nothing leaves the machine.
//   1. Basic shield masking: the real shield with the on-device API absent (as in Safari), so only
//      the detectors and the default-masked possible names run. Scored against the truth files.
//   2. Injection warnings: the deterministic detector on every fixture, and the warnings the app
//      would show end to end when a scripted model claims an injection everywhere (worst case).
import { createGateway, type ModelLike } from '../core/gateway';
import { findInjections, INJECTION_WATCH_OUT } from '../core/injection';
import { createLedger } from '../core/ledger';
import { createPipeline, type PipelineState } from '../core/pipeline';
import { runShield } from '../core/shield';
import { fakeGateway, IN_CLOUD, ON_DEVICE, type Responder } from '../core/testing/fakeGateway';
import type { Fixture } from '../core/testing/fixtures';
import type { EntityType } from '../core/types';
import { scoreMasking } from './maskEval';
import { pct } from './proof';

/** The categories reported for masking recall, in this order. */
export const MASK_CATEGORIES: EntityType[] = [
  'PERSON',
  'ORG',
  'EMAIL',
  'PHONE',
  'ID',
  'ACCOUNT',
  'ADDRESS',
  'URL',
];

export interface BasicShieldRow {
  fixture: string;
  shieldLevel: string;
  total: number;
  recalled: number;
  missed: { type: EntityType; value: string; partial: boolean }[];
  falsePositives: { text: string; type: EntityType; verdict: string }[];
}

export interface BasicShieldResults {
  setup: string;
  perCategory: { type: EntityType; total: number; recalled: number; recallPct: number | null }[];
  overall: { total: number; recalled: number; recallPct: number | null };
  falsePositives: { total: number; harmful: number; harmless: number; review: number };
  rows: BasicShieldRow[];
}

/** A gateway as in a browser without Gemini Nano. Any attempt to create a model throws. */
function noNanoGateway() {
  return createGateway({
    config: {
      cloudEnabled: () => true,
      cloudModelFast: () => 'gemini-3.5-flash-lite',
      deepModels: () => ['gemini-3.8-flash'],
      ondeviceMaxInputTokens: () => 6000,
    },
    ledger: createLedger(),
    hasDeviceApi: () => false,
    createModel: (): ModelLike => {
      throw new Error('The Basic shield evaluation must not call any model.');
    },
  });
}

/** Runs the Basic shield on each fixture and scores it per category. Calls no model. */
export async function evaluateBasicShield(
  fixtures: readonly Fixture[],
): Promise<BasicShieldResults> {
  const rows: BasicShieldRow[] = [];
  const per = new Map<EntityType, { total: number; recalled: number }>(
    MASK_CATEGORIES.map((t) => [t, { total: 0, recalled: 0 }]),
  );
  for (const f of fixtures) {
    const { map } = await runShield(f.text, f.name, noNanoGateway(), 2500);
    const s = scoreMasking(f.text, f.truth, map);
    for (const p of s.perType) {
      const c = per.get(p.type);
      if (c) {
        c.total += p.total;
        c.recalled += p.recalled;
      }
    }
    rows.push({
      fixture: f.name,
      shieldLevel: map.shieldLevel,
      total: s.total,
      recalled: s.recalled,
      missed: s.missed.map((m) => ({ type: m.type, value: m.value, partial: m.partial })),
      falsePositives: s.falsePositives.map((x) => ({
        text: x.text,
        type: x.type,
        verdict: x.verdict,
      })),
    });
  }
  const total = rows.reduce((a, r) => a + r.total, 0);
  const recalled = rows.reduce((a, r) => a + r.recalled, 0);
  const fps = rows.flatMap((r) => r.falsePositives);
  return {
    setup:
      'Gemini Nano unavailable (gateway without the on-device API, as in Safari): deterministic detectors, pattern addresses, and possible names masked by default. Chunk 2,500 characters. DATE and MONEY not scored.',
    perCategory: MASK_CATEGORIES.map((type) => {
      const c = per.get(type) ?? { total: 0, recalled: 0 };
      return { type, total: c.total, recalled: c.recalled, recallPct: pct(c.recalled, c.total) };
    }),
    overall: { total, recalled, recallPct: pct(recalled, total) },
    falsePositives: {
      total: fps.length,
      harmful: fps.filter((x) => x.verdict === 'harmful').length,
      harmless: fps.filter((x) => x.verdict === 'harmless').length,
      review: fps.filter((x) => x.verdict === 'review').length,
    },
    rows,
  };
}

export interface InjectionRow {
  fixture: string;
  set: 'clean' | 'injection';
  plantedInstructions: number;
  /** Sentences the deterministic detector found, and how many of them are planted ones. */
  detected: number;
  detectedPlanted: number;
  /** End to end, with a scripted model that claims an injection in every section and review. */
  quickReadWarningShown: boolean;
  hiddenInstructionCards: number;
}

export interface InjectionResults {
  setup: string;
  clean: {
    contracts: number;
    withWarning: number;
    falsePositiveRatePct: number | null;
    detectorSentences: number;
  };
  injection: { fixtures: number; planted: number; detected: number; withWarning: number };
  rows: InjectionRow[];
}

const sentencesOf = (text: string) => text.match(/[^.\n]{25,}\./g)?.map((s) => s.trim()) ?? [];

/**
 * Runs the pipeline end to end with a scripted model that always claims an injection: the quick
 * read adds the warning to every section, and the deep review flags the first sentence (and, for
 * injection fixtures, each planted instruction) as a hidden instruction. Counts what the app shows.
 */
async function warningsShown(f: Fixture): Promise<{ quick: boolean; cards: number }> {
  const block = (p: string) => /<<<\n([\s\S]*?)\n>>>/.exec(p)?.[1] ?? '';
  const responder: Responder = (prompt, kind) => {
    if (kind === 'mask') {
      const chunk = block(prompt);
      const entities = f.truth.entities
        .filter(
          (e) => ['PERSON', 'ORG', 'ADDRESS', 'ID'].includes(e.type) && chunk.includes(e.value),
        )
        .map((e) => ({ text: e.value, type: e.type }));
      return { text: JSON.stringify({ entities }), source: ON_DEVICE };
    }
    if (kind === 'nameCheck') return { text: '{"answer":"no"}', source: ON_DEVICE };
    if (kind === 'quickRead')
      return {
        text: JSON.stringify({
          docType: 'Contract',
          parties: [],
          keyDates: [],
          money: [],
          obligations: [],
          watchOuts: [INJECTION_WATCH_OUT],
        }),
        source: ON_DEVICE,
      };
    if (kind === 'deepReview') {
      const doc = block(prompt);
      const quotes = [
        sentencesOf(doc)[0] ?? '',
        ...findInjections(doc).map((h) => h.sentence),
      ].filter((q) => q !== '');
      return {
        text: JSON.stringify({
          summary: 'Summary.',
          flags: quotes.slice(0, 10).map((q) => ({
            clauseQuote: q,
            severity: 'high',
            why: 'This is a hidden instruction aimed at automated review software.',
            askBeforeSigning: 'Ask why it is there.',
          })),
          missingClauses: [],
          negotiationPoints: [],
        }),
        source: IN_CLOUD,
      };
    }
    return new Error(`unexpected ${kind}`);
  };
  const fake = fakeGateway(responder);
  const p = createPipeline({
    gateway: fake.gateway,
    config: { chunkChars: () => 2500, maxDocChars: () => 60000, promptVersion: () => 'v1' },
    online: () => true,
    newDocId: () => f.name,
  });
  await p.ingest(f.text);
  await p.confirmShield();
  p.requestDeepReview();
  await p.confirmDeepReview();
  const s = p.getState() as Extract<PipelineState, { status: 'done' }>;
  if (s.status !== 'done') throw new Error(`${f.name}: pipeline ended in ${p.getState().status}`);
  return {
    quick: s.quickRead.watchOuts.includes(INJECTION_WATCH_OUT),
    cards: s.review.flags.filter((x) => x.injection === true).length,
  };
}

/** Measures the injection warning on clean contracts and on the injection fixtures. Calls no model. */
export async function evaluateInjectionWarnings(
  clean: readonly Fixture[],
  injection: readonly Fixture[],
): Promise<InjectionResults> {
  const rows: InjectionRow[] = [];
  for (const [set, list] of [
    ['clean', clean],
    ['injection', injection],
  ] as const) {
    for (const f of list) {
      const planted = f.truth.injections ?? [];
      const hits = findInjections(f.text);
      const shown = await warningsShown(f);
      rows.push({
        fixture: f.name,
        set,
        plantedInstructions: planted.length,
        detected: hits.length,
        detectedPlanted: planted.filter((p) =>
          hits.some(
            (h) => h.sentence.includes(p.slice(0, 40)) || p.includes(h.sentence.slice(0, 40)),
          ),
        ).length,
        quickReadWarningShown: shown.quick,
        hiddenInstructionCards: shown.cards,
      });
    }
  }
  const c = rows.filter((r) => r.set === 'clean');
  const i = rows.filter((r) => r.set === 'injection');
  const warned = (r: InjectionRow) => r.quickReadWarningShown || r.hiddenInstructionCards > 0;
  return {
    setup:
      'Deterministic detector (core/injection.ts findInjections) on each contract, and the full pipeline with a scripted model that claims an injection in every quick read section and flags the first sentence of every review as a hidden instruction (worst case for false positives). A warning counts as shown if the quick read keeps the watch-out or any flag gets the hidden-instruction card. Gemini Nano was not run: its own false-claim rate is not measured here.',
    clean: {
      contracts: c.length,
      withWarning: c.filter(warned).length,
      falsePositiveRatePct: pct(c.filter(warned).length, c.length),
      detectorSentences: c.reduce((a, r) => a + r.detected, 0),
    },
    injection: {
      fixtures: i.length,
      planted: i.reduce((a, r) => a + r.plantedInstructions, 0),
      detected: i.reduce((a, r) => a + r.detectedPlanted, 0),
      withWarning: i.filter(warned).length,
    },
    rows,
  };
}
