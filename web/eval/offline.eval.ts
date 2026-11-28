// The offline evaluations, run by `npm run eval:offline`. No model is called and nothing leaves
// the machine. Writes the basicShieldMasking, basicShieldMaskingClean and injectionWarning
// sections of docs/proof.json, each with the date, commit, fixture count and what stood in for
// the model, then regenerates the generated block of docs/EVAL.md.
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { loadCleanFixtures, loadFixtures, type Fixture } from '../src/core/testing/fixtures';
import { evaluateBasicShield, evaluateInjectionWarnings } from '../src/lab/evalOffline';
import { updatedEvalDoc } from '../src/lab/evalDoc';
import { withSection, type Proof, type RunMeta } from '../src/lab/proof';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const file = `${repo}docs/proof.json`;
const git = (cmd: string) => execSync(`git ${cmd}`, { cwd: repo, encoding: 'utf8' }).trim();

function meta(fixtures: readonly Fixture[], model: string): RunMeta {
  const dirty =
    git(`status --porcelain -- . ':!docs/proof.json' ':!docs/EVAL.md' ':!web/.eval'`) !== '';
  return {
    ranAt: new Date().toISOString(),
    gitCommit: `${git('rev-parse --short HEAD')}${dirty ? '+dirty' : ''}`,
    command: 'npm run eval:offline',
    model,
    fixtureCount: fixtures.length,
    fixtures: fixtures.map((f) => f.name),
  };
}

it('runs the offline evaluations and writes docs/proof.json', async () => {
  const fixtures = loadFixtures();
  const clean = loadCleanFixtures();
  const injection = fixtures.filter((f) => (f.truth.injections ?? []).length > 0);
  const NO_MODEL = 'none: Gemini Nano unavailable (Basic shield), deterministic detectors only';

  const basic = await evaluateBasicShield(fixtures);
  const basicClean = await evaluateBasicShield(clean);
  const inj = await evaluateInjectionWarnings(clean, injection);

  let proof: Proof = existsSync(file)
    ? (JSON.parse(readFileSync(file, 'utf8')) as Proof)
    : { sections: {} };
  proof = withSection(proof, 'basicShieldMasking', {
    meta: meta(fixtures, NO_MODEL),
    results: basic,
  });
  proof = withSection(proof, 'basicShieldMaskingClean', {
    meta: meta(clean, NO_MODEL),
    results: basicClean,
  });
  proof = withSection(proof, 'injectionWarning', {
    meta: meta(
      [...clean, ...injection],
      'deterministic detector; end-to-end check with a scripted model that always claims an injection (no AI called)',
    ),
    results: inj,
  });
  writeFileSync(file, `${JSON.stringify(proof, null, 2)}\n`);
  const doc = `${repo}docs/EVAL.md`;
  writeFileSync(doc, await updatedEvalDoc(readFileSync(doc, 'utf8'), proof));

  const line = (label: string, r: typeof basic) => {
    console.log(
      `\n${label}: overall ${r.overall.recalled}/${r.overall.total} (${r.overall.recallPct}%)`,
    );
    for (const c of r.perCategory)
      if (c.total > 0)
        console.log(`  ${c.type.padEnd(8)} ${c.recalled}/${c.total} (${c.recallPct}%)`);
    console.log(
      `  false positives: ${r.falsePositives.total} (harmful ${r.falsePositives.harmful}, harmless ${r.falsePositives.harmless}, review ${r.falsePositives.review})`,
    );
  };
  line(`Basic shield, ${fixtures.length} sample and stress fixtures`, basic);
  line(`Basic shield, ${clean.length} clean contracts`, basicClean);
  console.log(
    `\nInjection warning: clean ${inj.clean.withWarning}/${inj.clean.contracts} contracts warned (${inj.clean.falsePositiveRatePct}%), detector sentences on clean ${inj.clean.detectorSentences}; injection fixtures: planted ${inj.injection.detected}/${inj.injection.planted} detected, ${inj.injection.withWarning}/${inj.injection.fixtures} warned`,
  );
  console.log(`\nWrote ${file}`);
  expect(basic.rows.every((r) => r.shieldLevel === 'basic')).toBe(true);
});
