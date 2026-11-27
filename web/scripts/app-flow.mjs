// End-to-end run of the product screens on a sample contract, with the scripted model and replay
// (development server only), at 390 and 1440 px in both themes. Saves screenshots to
// docs/screenshots/app/ and fails on any console error or failed step.
// Usage: start `npm run dev`, then
//   node scripts/app-flow.mjs [baseUrl] [outDir] [--offline]
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const offlineOnly = process.argv.includes('--offline');
const base = args[0] ?? 'http://localhost:5173';
const out = args[1] ?? '../docs/screenshots/app';
mkdirSync(out, { recursive: true });

const runs = offlineOnly
  ? [{ width: 1440, theme: 'dark', offline: true }]
  : [
      { width: 1440, theme: 'dark' },
      { width: 1440, theme: 'light' },
      { width: 390, theme: 'dark' },
      { width: 390, theme: 'light' },
      { width: 1440, theme: 'dark', offline: true },
    ];

const browser = await chromium.launch({ channel: 'chrome' });
let failed = false;

for (const run of runs) {
  const tag = `${run.width}-${run.theme}${run.offline ? '-offline' : ''}`;
  const context = await browser.newContext({ deviceScaleFactor: 1 });
  await context.addInitScript((theme) => {
    localStorage.setItem('airlock-theme', theme);
    localStorage.setItem('airlock-e2e', '1');
    localStorage.setItem('airlock-model-intro', '1');
  }, run.theme);
  const page = await context.newPage();
  await page.setViewportSize({ width: run.width, height: run.width < 600 ? 844 : 900 });
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  // Offline, Chrome still asks for the favicon on its own; any other failed request is a problem.
  const failedRequests = [];
  page.on('requestfailed', (r) => failedRequests.push(r.url()));
  const shot = async (name) => {
    await page.screenshot({ path: `${out}/${name}-${tag}.jpg`, type: 'jpeg', quality: 80 });
  };
  const narrow = run.width < 1024;

  try {
    await page.goto(`${base}/start?samples=open`, { waitUntil: 'load' });
    await page.getByRole('button', { name: /Dubai tenancy agreement/ }).waitFor();
    await shot('1-start-samples');
    await page.getByRole('button', { name: /Dubai tenancy agreement/ }).click();

    await page.waitForURL(/\/shield\//);
    await page.getByText(/Section 2 of \d, on this device/).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(700);
    await shot('2-shield-masking');
    await page.getByRole('button', { name: 'Looks right, continue' }).waitFor({ timeout: 60_000 });
    await page.waitForFunction(() => !document.querySelector('[aria-label="Masking progress"]'));
    await page.waitForTimeout(600);
    await shot('3-shield-review');

    // Select a word and use "Mask this", then undo it from the chip, to exercise the editing flow.
    if (run.width === 1440 && run.theme === 'dark' && !run.offline) {
      await page
        .getByRole('button', { name: /hidden as PERSON_1\. Options/ })
        .first()
        .hover();
      await page.waitForTimeout(500);
      await shot('3b-shield-tooltip');
    }

    if (run.offline) await context.setOffline(true);
    await page.getByRole('button', { name: 'Looks right, continue' }).click();
    await page.waitForURL(/\/review\//);
    await page.getByRole('heading', { name: 'Quick read' }).waitFor();
    await page.getByText('Every section read.').waitFor({ timeout: 60_000 });
    await shot('4-results-quickread');

    await page.getByRole('button', { name: 'Run deep review' }).click();
    await page.getByRole('heading', { name: /Send the masked text/ }).waitFor();
    await page.waitForTimeout(400);
    await shot('5-airlock-confirm');
    await page.getByRole('button', { name: 'Send masked text' }).click();
    if (!run.offline) {
      await page.waitForTimeout(2200);
      await shot('6-airlock-crossing');
      await page.getByText('Restored on this device.').waitFor({ timeout: 60_000 });
      await shot('7-airlock-restored');
    }
    await page.getByRole('heading', { name: /^(Deep|Lite) review$/ }).waitFor();
    await page
      .getByText(run.offline ? /It checks one section at a time/ : 'Copy all questions')
      .first()
      .waitFor({ timeout: 90_000 });
    await page.waitForTimeout(800);
    await shot('8-results-review');
    if (!run.offline) {
      await page.getByRole('heading', { name: 'Ask about this contract' }).scrollIntoViewIfNeeded();
      await shot('9-results-chat');
    }

    if (narrow) {
      await page
        .getByRole('button', { name: /Show in document/ })
        .first()
        .click();
      await page.waitForTimeout(900);
      await shot('10-results-document-tab');
    }

    await page.getByRole('button', { name: 'Privacy receipt' }).click();
    await page.getByRole('heading', { name: 'Privacy receipt' }).waitFor();
    await page.waitForTimeout(1200);
    await shot('11-receipt');
    await page.keyboard.press('Escape');

    if (run.offline) await context.setOffline(false);
    await page.goto(`${base}/history`, { waitUntil: 'load' });
    await page.getByRole('heading', { name: 'History', level: 1 }).waitFor();
    await page.waitForTimeout(700);
    await shot('12-history');
  } catch (e) {
    failed = true;
    console.error(`[${tag}] step failed: ${e instanceof Error ? e.message.split('\n')[0] : e}`);
    await shot('error').catch(() => undefined);
  }
  // App Check and reCAPTCHA are not loaded with the scripted model; any console error is real.
  const onlyFavicon =
    failedRequests.length > 0 && failedRequests.every((u) => u.endsWith('/favicon.svg'));
  if (run.offline && onlyFavicon) {
    const i = errors.findIndex((e) => e.includes('ERR_INTERNET_DISCONNECTED'));
    if (i >= 0) errors.splice(i, 1);
  }
  if (errors.length > 0) {
    failed = true;
    console.error(`[${tag}] console errors:\n  ${errors.join('\n  ')}`);
  }
  console.log(`[${tag}] ${failed ? 'done with problems' : 'ok'}`);
  await context.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
