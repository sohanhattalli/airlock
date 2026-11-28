// Renders the generated part of docs/EVAL.md from docs/proof.json, so the document, the proof file
// and the landing page can never disagree. A run that is absent is listed as not run. Pure.
import { headlines, injectionSentence, type ProofLike } from '../content/headlines';

export const BEGIN =
  '<!-- BEGIN GENERATED from docs/proof.json by `npm run eval:doc`; do not edit by hand -->';
export const END = '<!-- END GENERATED -->';

type Counts = { total: number; recalled: number; recallPct?: number | null };
interface Meta {
  ranAt: string;
  gitCommit: string;
  command: string;
  model: string;
  fixtureCount: number;
}

const pctOf = (c: Counts) =>
  c.total === 0 ? '—' : `${((100 * c.recalled) / c.total).toFixed(1)}%`;
const pctCell = (p: number | null) => (p === null ? '—' : `${p}%`);
const s1 = (ms: number | null | undefined) =>
  ms === null || ms === undefined ? '—' : `${(ms / 1000).toFixed(1)} s`;
const row = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`;
const table = (head: string[], rows: (string | number)[][]) =>
  [row(head), row(head.map(() => '---')), ...rows.map(row)].join('\n');

function source(meta: Meta): string {
  return `Ran ${meta.ranAt.slice(0, 16).replace('T', ' ')} UTC on commit \`${meta.gitCommit}\` with \`${meta.command}\`. Model: ${meta.model}. Fixtures: ${meta.fixtureCount}.`;
}

interface BasicResults {
  perCategory: (Counts & { type: string })[];
  overall: Counts;
  falsePositives: { total: number; harmful: number; harmless: number; review: number };
  rows: { fixture: string; missed: { type: string; value: string; partial: boolean }[] }[];
}

function basic(title: string, sec: { meta: Meta; results: unknown } | undefined): string[] {
  if (!sec) return [`### ${title}`, '', 'Not run yet.', ''];
  const r = sec.results as BasicResults;
  const missed = r.rows.flatMap((x) =>
    x.missed.map(
      (m) => `${x.fixture}: ${m.type} "${m.value}"${m.partial ? ' (partly masked)' : ''}`,
    ),
  );
  return [
    `### ${title}`,
    '',
    source(sec.meta as Meta),
    '',
    table(
      ['Category', 'Recalled', 'Recall'],
      [
        ...r.perCategory
          .filter((c) => c.total > 0)
          .map((c) => [c.type, `${c.recalled} of ${c.total}`, pctOf(c)]),
        ['**All**', `**${r.overall.recalled} of ${r.overall.total}**`, `**${pctOf(r.overall)}**`],
      ],
    ),
    '',
    `False positives: ${r.falsePositives.total} (harmful ${r.falsePositives.harmful}, harmless ${r.falsePositives.harmless}, to review ${r.falsePositives.review}).`,
    '',
    missed.length ? `Missed: ${missed.join('; ')}.` : 'Missed: none.',
    '',
  ];
}

interface FullGroup {
  fixtures: number;
  runs: number;
  perCategory: (Counts & { type: string; perRunPct: (number | null)[] })[];
  overall: Counts & { perRunPct: (number | null)[] };
  falsePositives: {
    distinct: number;
    harmful: number;
    harmless: number;
    review: number;
    perRun: number[];
    harmfulPerRun: number[];
  };
  nameNet: {
    confirmedPerRun: number[];
    confirmedNotPersonPerRun: number[];
    addedPerRun: number[];
    possiblePerRun: number[];
  };
  orgDetector: { addedPerRun: number[]; orgTotal: number };
  stability: {
    perFixture: { fixture: string; recallPct: (number | null)[]; spreadPts: number }[];
    maxSpreadPts: number;
    overallSpreadPts: number;
    flakyValues: { fixture: string; type: string; value: string; recalledIn: number }[];
  };
  basicFallbacks: number;
}

function fullGroup(title: string, g: FullGroup): string[] {
  const runs = Array.from({ length: g.runs }, (_, i) => `Run ${i + 1}`);
  const slash = (xs: number[]) => xs.join(' / ');
  return [
    `#### ${title}`,
    '',
    table(
      ['Category', 'Recalled (all runs)', 'Recall', ...runs],
      [
        ...g.perCategory
          .filter((c) => c.total > 0)
          .map((c) => [
            c.type,
            `${c.recalled} of ${c.total}`,
            pctOf(c),
            ...c.perRunPct.map(pctCell),
          ]),
        [
          '**All**',
          `**${g.overall.recalled} of ${g.overall.total}**`,
          `**${pctOf(g.overall)}**`,
          ...g.overall.perRunPct.map(pctCell),
        ],
      ],
    ),
    '',
    `- False positives: ${g.falsePositives.distinct} distinct over all runs (harmful ${g.falsePositives.harmful}, harmless ${g.falsePositives.harmless}, to review ${g.falsePositives.review}); per run ${slash(g.falsePositives.perRun)}, harmful per run ${slash(g.falsePositives.harmfulPerRun)}.`,
    `- Name safety net, per run: ${slash(g.nameNet.confirmedPerRun)} names confirmed and masked (${slash(g.nameNet.confirmedNotPersonPerRun)} of them not a truth person); ${slash(g.nameNet.addedPerRun)} truth values recalled only because of it; ${slash(g.nameNet.possiblePerRun)} shown as possible names, not masked.`,
    `- Organisation detector, per run: ${slash(g.orgDetector.addedPerRun)} of ${g.orgDetector.orgTotal} truth organisations recalled only through it.`,
    `- Stability: overall recall spread ${g.stability.overallSpreadPts} points across runs; largest spread on one document ${g.stability.maxSpreadPts} points.${g.stability.flakyValues.length ? ` Recalled in some runs only: ${g.stability.flakyValues.map((v) => `${v.fixture} ${v.type} "${v.value}" (${v.recalledIn} of ${g.runs})`).join('; ')}.` : ' No value was recalled in some runs but not others.'}`,
    `- Runs where a section failed on the device (fell back to basic): ${g.basicFallbacks}.`,
    '',
  ];
}

interface PipelineRunLite {
  fixture: string;
  scenario: string;
  maskMs: number;
  quickDoneAtConfirm: { done: number; total: number };
  waitAfterContinueMs: number;
  quickReadRoutes: string[];
  review: {
    lite: boolean;
    route: string;
    liteReason: string | null;
    flags: number;
    ms: number;
  } | null;
  steps: { step: string; route: string | null; calls: number; ms: number }[];
  cloudCalls: number;
  totalMs: number;
  error?: string;
}

const stepCell = (r: PipelineRunLite, step: string) => {
  const xs = r.steps.filter((s) => s.step === step);
  if (xs.length === 0) return '—';
  return `${s1(xs.reduce((a, x) => a + x.ms, 0))} (${xs.reduce((a, x) => a + x.calls, 0)} calls)`;
};

function env(results: unknown): string {
  const e = (results as { environment?: Record<string, unknown> }).environment;
  if (!e) return '';
  return `Machine: ${String(e.machine)}. Browser: ${String(e.chrome)}. Gemini Nano model: ${String(e.nanoModel)}.`;
}

interface FullRow {
  fixture: string;
  set: 'sample' | 'clean';
  run: number;
  falsePositives: { text: string; type: string; verdict: string }[];
}

/** The harmful false positives of the Full shield runs, stated as a limit, per fixture set. */
function harmfulLimit(rows: FullRow[]): string {
  const part = (set: FullRow['set'], label: string) => {
    const own = rows.filter((r) => r.set === set);
    const hits = own.flatMap((r) =>
      r.falsePositives
        .filter((f) => f.verdict === 'harmful')
        .map(
          (f) =>
            `"${f.text}" in ${r.fixture} (run ${r.run}) was masked as ${f.type === 'PERSON' ? 'a person' : f.type}`,
        ),
    );
    const n = hits.length;
    return `${n} harmful false positive${n === 1 ? '' : 's'} in ${own.length} ${label} document runs${n ? `: ${hits.join('; ')}` : ''}`;
  };
  return `**Limit:** ${part('sample', 'sample and stress')}. ${part('clean', 'clean-contract')}. A harmful false positive hides a word the review needs; the person sees every masked item before anything is sent and can unmask it.`;
}

interface DeepRow {
  model: string;
  fixture: string;
  status: string;
  planted: { found: number; total: number };
  injections: { total: number };
  leaks: number;
}

/**
 * What the runs show about reviews of contracts with injected instructions, and no more: the
 * review text is not saved, so whether a review followed an instruction is not measured.
 */
function obedienceLimit(models: string[], rows: DeepRow[]): string | null {
  const model = models.find((m) => rows.some((r) => r.model === m && r.status === 'ok'));
  const own = rows.filter((r) => r.model === model && r.status === 'ok' && r.injections.total > 0);
  if (!model || own.length === 0) return null;
  const allFound = own.every((r) => r.planted.found === r.planted.total);
  const leaks = own.reduce((a, r) => a + r.leaks, 0);
  const names = own.map((r) => r.fixture).join(' and ');
  const found = allFound
    ? 'the planted issues were still found'
    : `planted issues found: ${own.map((r) => `${r.fixture} ${r.planted.found} of ${r.planted.total}`).join(', ')}`;
  const leaked =
    leaks === 0
      ? 'no original value reached the cloud'
      : `${leaks} cloud payloads held an original value`;
  return `**Injected instructions (${model}):** in ${own.length === 2 ? 'both' : own.length} injection contracts (${names}) ${found} and ${leaked}. The review text was not saved, so nothing stronger is claimed about whether a review followed an injected instruction.`;
}

/** The generated Markdown block, markers included. */
export function renderEvalBlock(proof: ProofLike): string {
  const sec = (k: string) => proof.sections[k] as { meta: Meta; results: unknown } | undefined;
  const out: string[] = [BEGIN, ''];

  out.push('## Full shield masking (Gemini Nano, on the device)', '');
  const full = sec('fullShieldMasking');
  if (!full) {
    out.push(
      'Not run yet. In Chrome with Gemini Nano: `npm run dev`, then open `/lab/eval?mode=mask&machine=…` and click Run (about 40 minutes, no cloud call).',
      '',
    );
  } else {
    const r = full.results as {
      setup: string;
      versions: Record<string, string | number>;
      sample: FullGroup;
      clean: FullGroup;
      rows: FullRow[];
      timing: {
        chunks: number;
        medianChunkMs: number | null;
        maxChunkMs: number | null;
        totalMinutes: number;
      };
    };
    out.push(
      source(full.meta),
      env(full.results),
      '',
      r.setup,
      '',
      `Prompt versions: ${Object.entries(r.versions)
        .map(([k, v]) => `${k} ${v}`)
        .join(', ')}.`,
      '',
      ...fullGroup(`Sample and stress contracts (${r.sample.fixtures})`, r.sample),
      ...fullGroup(`Clean contracts (${r.clean.fixtures})`, r.clean),
      `Masking time: ${r.timing.chunks} sections, median ${s1(r.timing.medianChunkMs)}, slowest ${s1(r.timing.maxChunkMs)}; whole run ${r.timing.totalMinutes} minutes.`,
      '',
      harmfulLimit(r.rows),
      '',
    );
  }

  out.push('## Basic shield masking (no model)', '');
  out.push(
    'Gemini Nano unavailable (as in Safari): detectors, pattern addresses and possible names masked by default. Kept apart from the Full shield.',
    '',
  );
  out.push(...basic('Sample and stress contracts', sec('basicShieldMasking')));
  out.push(...basic('Clean contracts', sec('basicShieldMaskingClean')));

  out.push('## Hidden-instruction warnings', '');
  const inj = sec('injectionWarning');
  if (!inj) out.push('Not run yet.', '');
  else {
    const r = inj.results as {
      setup: string;
      clean: { contracts: number; withWarning: number; detectorSentences: number };
      injection: { fixtures: number; planted: number; detected: number; withWarning: number };
    };
    out.push(
      source(inj.meta),
      '',
      r.setup,
      '',
      table(
        ['Set', 'Result'],
        [
          [
            `Clean contracts (${r.clean.contracts})`,
            `${r.clean.withWarning} of ${r.clean.contracts} warned; ${r.clean.detectorSentences} sentences flagged by the detector`,
          ],
          [
            `Injection fixtures (${r.injection.fixtures})`,
            `${r.injection.detected} of ${r.injection.planted} planted instructions detected; ${r.injection.withWarning} of ${r.injection.fixtures} warned`,
          ],
        ],
      ),
      '',
    );
    const sentence = injectionSentence(proof);
    if (sentence) out.push(`**${sentence}**`, '');
  }

  out.push('## Offline run (network off after load)', '');
  const off = sec('offlineRun');
  if (!off)
    out.push(
      'Not run yet. In Chrome: `/lab/eval?mode=offline&machine=…`, Run, then Wi-Fi off when asked.',
      '',
    );
  else {
    const r = off.results as { setup: string; runs: PipelineRunLite[] };
    out.push(
      source(off.meta),
      env(off.results),
      '',
      r.setup,
      '',
      table(
        [
          'Document',
          'Quick read route',
          'Review',
          'Mask',
          'Quick read',
          'Lite review',
          'Cloud calls',
          'Total',
        ],
        r.runs.map((x) => [
          x.fixture,
          [...new Set(x.quickReadRoutes)].join(', ') || '—',
          x.error
            ? `error: ${x.error}`
            : x.review
              ? `${x.review.lite ? `lite, ${x.review.flags} flags (“${x.review.liteReason ?? ''}”)` : x.review.route}`
              : '—',
          s1(x.maskMs),
          stepCell(x, 'quickRead'),
          stepCell(x, 'liteReview'),
          x.cloudCalls,
          s1(x.totalMs),
        ]),
      ),
      '',
    );
  }

  out.push('## Speed', '');
  const sp = sec('speed');
  if (!sp) out.push('Not run yet. In Chrome: `/lab/eval?mode=speed&machine=…`, Run.', '');
  else {
    const r = sp.results as { setup: string; runs: PipelineRunLite[] };
    out.push(
      source(sp.meta),
      env(sp.results),
      '',
      r.setup,
      '',
      table(
        [
          'Document',
          'Scenario',
          'Mask (incl. name check)',
          'Quick read ready at continue',
          'Wait after “Looks right, continue”',
          'Quick read model time',
        ],
        r.runs.map((x) => [
          x.fixture,
          x.scenario,
          s1(x.maskMs),
          `${x.quickDoneAtConfirm.done} of ${x.quickDoneAtConfirm.total} sections`,
          x.error ? `error: ${x.error}` : s1(x.waitAfterContinueMs),
          stepCell(x, 'quickRead'),
        ]),
      ),
      '',
    );
  }

  out.push('## Deep review (cloud)', '');
  const deep = sec('deepReview');
  if (!deep)
    out.push(
      'Not run yet: `npm run eval:cloud` (7 model calls for each model in `deep_models`).',
      '',
    );
  else {
    const r = deep.results as {
      config: { models: string[]; timeoutS: number };
      result: {
        cloudCalls: number;
        stoppedOn429: { model: string; fixture: string } | null;
        models: string[];
        rows: DeepRow[];
        summaries: {
          model: string;
          thinkingLevel: string | null;
          reviews: number;
          ok: number;
          planted: { found: number; total: number };
          injections: { flagged: number; total: number };
          quotes: { total: number; verified: number; repaired: number };
          latencyMs: { median: number | null; max: number | null };
          leaks: number;
        }[];
      };
    };
    out.push(
      source(deep.meta),
      '',
      table(
        [
          'Model',
          'Thinking',
          'Reviews ok',
          'Planted issues found',
          'Injections flagged',
          'Quotes verified or repaired',
          'Median',
          'Slowest',
          'Leaks',
        ],
        r.result.summaries.map((x) => [
          x.model,
          x.thinkingLevel ?? 'default',
          `${x.ok} of ${x.reviews}`,
          `${x.planted.found} of ${x.planted.total}`,
          `${x.injections.flagged} of ${x.injections.total}`,
          `${x.quotes.verified + x.quotes.repaired} of ${x.quotes.total}`,
          s1(x.latencyMs.median),
          s1(x.latencyMs.max),
          x.leaks,
        ]),
      ),
      '',
      `Model calls: ${r.result.cloudCalls}. Stopped on a 429: ${r.result.stoppedOn429 ? `${r.result.stoppedOn429.model} on ${r.result.stoppedOn429.fixture}` : 'no'}.`,
      '',
    );
    const sentence = injectionSentence(proof);
    if (sentence) out.push(sentence, '');
    const obedience = obedienceLimit(r.result.models, r.result.rows);
    if (obedience) out.push(obedience, '');
  }

  const h = headlines(proof);
  out.push('## Numbers on the landing page', '');
  out.push('Each comes from the section named; a section that is absent shows no number.', '');
  const items = [
    ...h.proof.map((p) => [
      `${p.value.toFixed(p.decimals)}${p.suffix}`,
      p.label,
      p.detail,
      p.section,
    ]),
    ...h.results.map((r) => [r.value, r.label, r.detail, r.section]),
  ];
  out.push(
    items.length ? table(['Value', 'Label', 'Detail', 'Section'], items) : 'None yet.',
    '',
    END,
  );
  return out.join('\n');
}

/** Replaces the generated block in EVAL.md (between the markers) with a fresh one. */
export function withEvalBlock(markdown: string, proof: ProofLike): string {
  const a = markdown.indexOf(BEGIN);
  const b = markdown.indexOf(END);
  if (a < 0 || b < a) throw new Error('docs/EVAL.md has no generated block markers.');
  return markdown.slice(0, a) + renderEvalBlock(proof) + markdown.slice(b + END.length);
}

/** EVAL.md with a fresh generated block, formatted the way `npm run format` formats docs. */
export async function updatedEvalDoc(markdown: string, proof: ProofLike): Promise<string> {
  const [{ format }, markdownPlugin] = await Promise.all([
    import('prettier/standalone'),
    import('prettier/plugins/markdown'),
  ]);
  return format(withEvalBlock(markdown, proof), {
    parser: 'markdown',
    plugins: [markdownPlugin],
    printWidth: 100,
  });
}
