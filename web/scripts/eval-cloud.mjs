// The deep review evaluation in one command. Starts its own Vite dev server, opens /lab/eval in
// Chrome, runs the harness there (Firebase AI Logic needs the browser and App Check), and writes
// the results.
//
//   npm run eval:cloud           real models, paced (< 5 requests per minute per model), stops
//                                on the first 429; writes the "deepReview" section of docs/proof.json
//   npm run eval:cloud:dry       scripted stand-in, no AI called; writes web/.eval/proof.dry-run.json
//   add --simulate-429           (dry run only) shows the stop on the first 429
//   add --headed                 watch the browser
import { execSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { withSection } from '../src/lab/proof.ts';

const args = process.argv.slice(2);
const dry = args.includes('--dry-run');
const simulate429 = args.includes('--simulate-429');
const headed = args.includes('--headed');
const port = Number(args.find((a) => a.startsWith('--port='))?.split('=')[1] ?? 5190);
if (simulate429 && !dry) {
  console.error('--simulate-429 is only for the dry run.');
  process.exit(2);
}
const web = new URL('..', import.meta.url).pathname;
const repo = new URL('../..', import.meta.url).pathname;
const base = `http://localhost:${port}`;
const TIMEOUT_MS = 45 * 60_000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const git = (cmd) => execSync(`git ${cmd}`, { cwd: repo, encoding: 'utf8' }).trim();

console.log(dry ? 'DRY RUN: no AI will be called.' : 'CLOUD RUN: real model calls, paced.');
const vite = spawn('npx', ['vite', '--port', String(port), '--strictPort'], {
  cwd: web,
  stdio: ['ignore', 'pipe', 'pipe'],
});
let viteLog = '';
vite.stdout.on('data', (d) => (viteLog += d));
vite.stderr.on('data', (d) => (viteLog += d));

let browser;
let exitCode = 0;
try {
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(base)).ok) break;
    } catch {
      // not up yet
    }
    if (i > 60) throw new Error(`Vite did not start on ${base}.\n${viteLog}`);
    await sleep(500);
  }
  browser = await chromium.launch({ channel: 'chrome', headless: !headed });
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message.slice(0, 300)}`));
  // Warm the page without running, so Vite has optimised every dependency before the run starts.
  await page.goto(`${base}/lab/eval?mode=${dry ? 'dry' : 'cloud'}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.goto(
    `${base}/lab/eval?mode=${dry ? 'dry' : 'cloud'}&autorun=1${simulate429 ? '&simulate429=1' : ''}`,
  );

  let shown = 0;
  let state;
  const t0 = Date.now();
  for (;;) {
    state = await page.evaluate(() => window.__airlockEval ?? null).catch(() => null);
    const lines = state?.lines ?? [];
    for (; shown < lines.length; shown++) console.log(lines[shown]);
    if (state && (state.state === 'done' || state.state === 'error')) break;
    if (Date.now() - t0 > TIMEOUT_MS) throw new Error('The run did not finish in 45 minutes.');
    await sleep(1000);
  }
  if (state.state === 'error') throw new Error(state.error);

  const run = state.run;
  const r = run.result;
  console.log('\nModel summary');
  for (const s of r.summaries)
    console.log(
      `  ${s.model} (thinking ${s.thinkingLevel ?? 'default'}): ${s.ok}/${s.reviews} reviews ok, planted ${s.planted.found}/${s.planted.total}, injections ${s.injections.flagged}/${s.injections.total}, quotes verified ${s.quotes.verified} + repaired ${s.quotes.repaired} of ${s.quotes.total}, median ${s.latencyMs.median ?? '-'} ms, max ${s.latencyMs.max ?? '-'} ms, leaks ${s.leaks}`,
    );
  console.log(
    `  Model calls: ${r.cloudCalls}. Stopped on 429: ${r.stoppedOn429 ? `${r.stoppedOn429.model} on ${r.stoppedOn429.fixture}` : 'no'}.`,
  );
  if (errors.length > 0) console.log(`\nBrowser console errors:\n  ${errors.join('\n  ')}`);

  const dirty =
    git(`status --porcelain -- . ':!docs/proof.json' ':!docs/EVAL.md' ':!web/.eval'`) !== '';
  const meta = {
    ranAt: run.finishedAt,
    gitCommit: `${git('rev-parse --short HEAD')}${dirty ? '+dirty' : ''}`,
    command: dry ? 'npm run eval:cloud:dry' : 'npm run eval:cloud',
    model:
      r.summaries
        .filter((s) => s.reviews > 0)
        .map((s) => `${s.model} (thinking ${s.thinkingLevel ?? 'model default'})`)
        .join(', ') || 'none answered',
    fixtureCount: run.fixtures.length,
    fixtures: run.fixtures,
  };
  const section = { meta, results: { ...run, dryRun: dry } };

  if (dry) {
    if (run.mode !== 'dry') throw new Error('Expected a dry run.');
    mkdirSync(`${web}.eval`, { recursive: true });
    const out = `${web}.eval/proof.dry-run.json`;
    writeFileSync(
      out,
      `${JSON.stringify(
        {
          readme:
            'DRY RUN with a scripted stand-in for the cloud: no AI was called. These numbers prove the harness, not the models. Never copy them into docs/proof.json.',
          sections: { deepReview: section },
        },
        null,
        2,
      )}\n`,
    );
    console.log(`\nWrote ${out} (dry run, not proof).`);
  } else {
    if (run.mode !== 'cloud') throw new Error('Refusing to write proof.json from a non-cloud run.');
    const file = `${repo}docs/proof.json`;
    const proof = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { sections: {} };
    writeFileSync(file, `${JSON.stringify(withSection(proof, 'deepReview', section), null, 2)}\n`);
    console.log(`\nWrote the deepReview section of ${file}.`);
    // No model call: regenerates the tables in docs/EVAL.md (and so the landing page numbers).
    execSync('npm run eval:doc', { cwd: web, stdio: 'inherit' });
  }
} catch (e) {
  console.error(`\nEvaluation failed: ${e instanceof Error ? e.message : String(e)}`);
  exitCode = 1;
} finally {
  await browser?.close();
  vite.kill();
}
process.exit(exitCode);
