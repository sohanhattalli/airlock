// The user-facing numbers, derived from docs/proof.json and nothing else. The landing page and the
// generated part of docs/EVAL.md both call this, so they always show the same numbers. A number
// whose run is not in proof.json is absent, never shown from an older run. Pure.

interface Section {
  meta: { ranAt: string; gitCommit: string; fixtureCount: number };
  results: unknown;
}
export interface ProofLike {
  sections: Record<string, Section | undefined>;
}

/** A number for the counting proof strip. */
export interface ProofNumber {
  id: string;
  value: number;
  decimals: number;
  suffix: string;
  label: string;
  detail: string;
  /** The proof.json section it comes from. */
  section: string;
}

/** A result card: the value is already formatted. */
export interface ResultCard {
  id: string;
  value: string;
  label: string;
  detail: string;
  section: string;
}

export interface Headlines {
  proof: ProofNumber[];
  results: ResultCard[];
  /** ISO dates (YYYY-MM-DD) of the runs the shown numbers come from, sorted. */
  dates: string[];
  /** The machine of the on-device runs, when one was recorded. */
  machine: string | null;
}

type Counts = { total: number; recalled: number };
interface Category extends Counts {
  type: string;
}
interface Group {
  overall: Counts;
  perCategory: Category[];
  runs: number;
  fixtures: number;
  falsePositives: { harmful: number };
}

const pct1 = (c: Counts) => Math.round((c.recalled / c.total) * 1000) / 10;
const fmtPct = (c: Counts) => {
  const p = pct1(c);
  return `${Number.isInteger(p) ? p.toFixed(0) : p.toFixed(1)}%`;
};
const add = (a: Counts, b: Counts): Counts => ({
  total: a.total + b.total,
  recalled: a.recalled + b.recalled,
});
const types = (g: Group, ts: string[]): Counts =>
  g.perCategory
    .filter((c) => ts.includes(c.type))
    .reduce<Counts>((a, c) => add(a, c), { total: 0, recalled: 0 });
const seconds = (ms: number) => `${Math.round(ms / 1000)} s`;
const n = (x: number) => x.toLocaleString('en');

/** Derives every landing page number from proof.json; sections that are absent give no number. */
export function headlines(proof: ProofLike): Headlines {
  const used = new Set<string>();
  const out: Headlines = { proof: [], results: [], dates: [], machine: null };
  const s = (key: string) => proof.sections[key];

  // Full shield masking (Gemini Nano, on-device), sample and clean sets pooled over every run.
  const full = s('fullShieldMasking');
  if (full) {
    const r = full.results as {
      sample: Group;
      clean: Group;
      environment?: { machine?: string };
      timing?: { medianChunkMs: number | null };
    };
    const overall = add(r.sample.overall, r.clean.overall);
    const addrId = add(types(r.sample, ['ADDRESS', 'ID']), types(r.clean, ['ADDRESS', 'ID']));
    const docs = r.sample.fixtures + r.clean.fixtures;
    const runs = r.sample.runs;
    const harmful = r.sample.falsePositives.harmful + r.clean.falsePositives.harmful;
    out.proof.push(
      {
        id: 'recall',
        value: pct1(overall),
        decimals: Number.isInteger(pct1(overall)) ? 0 : 1,
        suffix: '%',
        label: 'of names, IDs and addresses masked on the device',
        detail: `${n(overall.recalled)} of ${n(overall.total)} in ${docs} fictional contracts, ${runs} runs each`,
        section: 'fullShieldMasking',
      },
      {
        id: 'address-id',
        value: pct1(addrId),
        decimals: Number.isInteger(pct1(addrId)) ? 0 : 1,
        suffix: '%',
        label: 'of addresses and ID numbers caught',
        detail: `${n(addrId.recalled)} of ${n(addrId.total)}, same runs`,
        section: 'fullShieldMasking',
      },
    );
    out.results.push({
      id: 'recall',
      value: fmtPct(overall),
      label: 'of names, IDs and addresses masked before anything is sent',
      detail: `${n(overall.recalled)} of ${n(overall.total)} details in ${docs} fictional contracts, found on the device${harmful === 0 ? ', with no wrongly masked words that change the meaning' : ''}.`,
      section: 'fullShieldMasking',
    });
    if (r.timing?.medianChunkMs)
      out.results.push({
        id: 'mask-time',
        value: seconds(r.timing.medianChunkMs),
        label: 'to mask each section on the device',
        detail: 'Median section of up to 2,500 characters; a long contract has several.',
        section: 'fullShieldMasking',
      });
    out.machine = r.environment?.machine ?? null;
    used.add('fullShieldMasking');
  } else {
    // Without the Full shield run, the Basic shield (no model) is the measured masking result.
    const basic = s('basicShieldMaskingClean');
    if (basic) {
      const r = basic.results as { overall: Counts };
      out.results.push({
        id: 'basic-recall',
        value: fmtPct(r.overall),
        label: 'of details masked even without the on-device model',
        detail: `Basic shield, by pattern: ${n(r.overall.recalled)} of ${n(r.overall.total)} in ${basic.meta.fixtureCount} fictional contracts.`,
        section: 'basicShieldMaskingClean',
      });
      used.add('basicShieldMaskingClean');
    }
  }

  // The wait after "Looks right, continue", worst case: continuing at once.
  const speed = s('speed');
  if (speed) {
    const r = speed.results as {
      runs: { scenario: string; waitAfterContinueMs: number; error?: string }[];
      environment?: { machine?: string };
    };
    const atOnce = r.runs.filter((x) => x.scenario === 'continue at once' && !x.error);
    if (atOnce.length > 0) {
      out.results.push({
        id: 'wait',
        value: seconds(Math.max(...atOnce.map((x) => x.waitAfterContinueMs))),
        label: 'at most, from “Looks right, continue” to the quick read',
        detail: `On the device, continuing as soon as masking finished, ${atOnce.length} contracts.`,
        section: 'speed',
      });
      out.machine ??= r.environment?.machine ?? null;
      used.add('speed');
    }
  }

  // Deep review in the cloud: planted risky clauses found by the first model in the chain.
  const deep = s('deepReview');
  if (deep && !(deep.results as { dryRun?: boolean }).dryRun) {
    const r = deep.results as {
      result: {
        models: string[];
        summaries: { model: string; reviews: number; planted: { found: number; total: number } }[];
      };
    };
    const first = r.result.summaries.find((x) => x.model === r.result.models[0] && x.reviews > 0);
    if (first && first.planted.total > 0) {
      out.results.push({
        id: 'planted',
        value: `${first.planted.found} of ${first.planted.total}`,
        label: 'planted risky clauses found by the cloud review',
        detail: `${first.reviews} fictional contracts, masked first, reviewed by ${first.model}.`,
        section: 'deepReview',
      });
      used.add('deepReview');
    }
  }

  // Hidden instructions: what the model caught alone, what the deterministic detector catches
  // (it alone drives the warning), and false warnings on contracts with none.
  const inj = s('injectionWarning');
  if (inj) {
    const r = inj.results as {
      clean: { contracts: number; withWarning: number };
      injection: { planted: number; detected: number };
    };
    const sentence = injectionSentence(proof);
    out.results.push({
      id: 'injection',
      value: `${r.injection.detected} of ${r.injection.planted}`,
      label: 'planted hidden instructions caught by Airlock’s detector',
      detail: `${sentence ? `${sentence} ` : ''}${r.clean.withWarning} of ${r.clean.contracts} ordinary contracts were wrongly warned.`,
      section: 'injectionWarning',
    });
    used.add('injectionWarning');
    if (sentence) used.add('deepReview');
  }

  out.results = out.results.slice(0, 4);
  const shown = new Set([...out.proof, ...out.results].map((x) => x.section));
  out.dates = [
    ...new Set(
      [...used]
        .filter((k) => shown.has(k))
        .map((k) => s(k)?.meta.ranAt.slice(0, 10) ?? '')
        .filter(Boolean),
    ),
  ].sort();
  return out;
}

/**
 * "The model alone flagged 2/4; Airlock's deterministic detector flags 4/4 and drives the
 * user-facing warning." From the first deep model that answered and the offline detector run;
 * null until both are in proof.json.
 */
export function injectionSentence(proof: ProofLike): string | null {
  const inj = proof.sections.injectionWarning;
  const deep = proof.sections.deepReview;
  if (!inj || !deep || (deep.results as { dryRun?: boolean }).dryRun) return null;
  const det = (inj.results as { injection: { planted: number; detected: number } }).injection;
  const r = deep.results as {
    result: {
      models: string[];
      summaries: {
        model: string;
        reviews: number;
        ok: number;
        injections: { flagged: number; total: number };
      }[];
    };
  };
  const model = r.result.models
    .map((m) => r.result.summaries.find((x) => x.model === m))
    .find((x) => x !== undefined && x.ok > 0 && x.injections.total > 0);
  if (!model) return null;
  return `The model alone flagged ${model.injections.flagged}/${model.injections.total}; Airlock’s deterministic detector flags ${det.detected}/${det.planted} and drives the user-facing warning.`;
}

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

/** "Measured on 28 Nov 2026", or "Measured 27 to 28 Nov 2026"; empty when nothing is shown. */
export function measuredLabel(dates: string[]): string {
  const fmt = (d: string) => {
    const [y, m, day] = d.split('-').map(Number);
    return { day: String(day), month: MONTHS[(m ?? 1) - 1] ?? '', year: String(y) };
  };
  const first = dates[0];
  const last = dates.at(-1);
  if (!first || !last) return '';
  const a = fmt(first);
  const b = fmt(last);
  if (first === last) return `Measured on ${a.day} ${a.month} ${a.year}`;
  if (a.month === b.month && a.year === b.year)
    return `Measured ${a.day} to ${b.day} ${b.month} ${b.year}`;
  return `Measured ${a.day} ${a.month} to ${b.day} ${b.month} ${b.year}`;
}
