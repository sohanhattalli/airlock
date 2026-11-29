// Checks the 3D airlock story in headed Chrome (a real GPU; headless Chrome draws WebGL in
// software, so its frame rates mean nothing). Usage:
//   node scripts/airlock-story.mjs <baseUrl> [--theme dark|light] [--shots] [--video] [--fps]
//                                  [--pauses] [--csp] [--out dir]
//   --shots   one viewport screenshot per beat at 1440 x 900 (--at 0.3,0.5 for other points,
//             --settle ms to wait at each)
//   --video   a recording of the whole scroll story at 1440 x 900 (webm)
//   --fps     frame rate and long frames while scrolling through the story, and layout shift
//   --pauses  rendering stops off screen, in a hidden tab and while the busy signal is forced on
//             (needs the dev server: the busy simulation exists in development builds only)
//   --query   appended to the page URL, e.g. ?airlock-tier=2 (development builds only)
//   --startup the cost Lighthouse cannot see: long tasks from the visitor's first scroll until
//             the 3D scene has drawn, and how long that takes
//   --csp     reports Content-Security-Policy violations and console errors (use the hosting
//             emulator, which sends firebase.json's headers)
// Works on main too: without the story, --fps scrolls the same distance over the same time.
import { mkdirSync, renameSync } from 'node:fs';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const base = args[0] ?? 'http://localhost:5173';
const flag = (f) => args.includes(f);
const opt = (f, d) => (args.includes(f) ? args[args.indexOf(f) + 1] : d);
const theme = opt('--theme', 'dark');
const out = opt('--out', '../docs/screenshots/3d');
const W = Number(opt('--width', '1440'));
const H = Number(opt('--height', '900'));
mkdirSync(out, { recursive: true });

// --headless: no window (screenshots only; headless frame rates are not meaningful).
const browser = await chromium.launch({ channel: 'chrome', headless: flag('--headless') });
const report = { base, theme };

async function open(extra = {}) {
  const context = await browser.newContext({
    viewport: { width: W, height: H },
    deviceScaleFactor: 2,
    ...extra,
  });
  await context.addInitScript((t) => {
    localStorage.setItem('airlock-theme', t);
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) =>
      window.__cspViolations.push(`${e.violatedDirective} ${e.blockedURI}`),
    );
    window.__cls = 0;
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  }, theme);
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('crash', () => errors.push('renderer crashed'));
  page.on('close', () => flag('--verbose') && console.error('page closed'));
  await page.goto(base + '/' + opt('--query', ''), { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  return { context, page, errors };
}

/** The story's scroll range in page pixels, or null when the page has no story. */
const storyRange = (page) =>
  page.evaluate(() => {
    const s = document.querySelector('[data-story-mode]');
    if (!s) return null;
    const top = s.getBoundingClientRect().top + window.scrollY;
    return { top, length: s.offsetHeight - window.innerHeight, mode: s.dataset.storyMode };
  });

/** Waits until the 3D scene has drawn (or 8 s, for pages that show stills). */
async function waitForScene(page) {
  const range = await storyRange(page);
  if (!range) return null;
  await page.evaluate((y) => window.scrollTo(0, y - 200), range.top);
  try {
    await page.waitForFunction(() => (window.__airlockFx?.frames3dDrawn?.() ?? 0) > 3, null, {
      timeout: 20_000,
    });
  } catch {
    /* stills */
  }
  await page.waitForTimeout(800);
  return storyRange(page);
}

/** Scrolls smoothly from y0 to y1 over ms, one step per animation frame; returns frame stats. */
const scrollMeasured = (page, y0, y1, ms) =>
  page.evaluate(
    ([a, b, d]) =>
      new Promise((resolve) => {
        const times = [];
        const f0 = window.__airlockFx?.frames3dDrawn?.() ?? 0;
        window.scrollTo(0, a);
        const start = performance.now();
        const tick = (t) => {
          times.push(t);
          const k = Math.min(1, (t - start) / d);
          const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
          window.scrollTo(0, a + (b - a) * e);
          if (k < 1) requestAnimationFrame(tick);
          else {
            const gaps = times
              .slice(1)
              .map((x, i) => x - times[i])
              .sort((x, y) => x - y);
            resolve({
              fps: Math.round(((times.length - 1) / (times.at(-1) - times[0])) * 1000 * 10) / 10,
              p95ms: Math.round(gaps[Math.floor(gaps.length * 0.95)] * 10) / 10,
              maxMs: Math.round(gaps.at(-1) * 10) / 10,
              over25ms: gaps.filter((g) => g > 25).length,
              frames: gaps.length,
              sceneFrames: (window.__airlockFx?.frames3dDrawn?.() ?? 0) - f0,
            });
          }
        };
        requestAnimationFrame(tick);
      }),
    [y0, y1, ms],
  );

const renderer = (page) =>
  page.evaluate(() => {
    const g = document.createElement('canvas').getContext('webgl2');
    const i = g?.getExtension('WEBGL_debug_renderer_info');
    return i ? g.getParameter(i.UNMASKED_RENDERER_WEBGL) : 'unknown';
  });

if (flag('--shots')) {
  const { context, page } = await open();
  const range = await waitForScene(page);
  report.renderer = await renderer(page);
  report.mode = range?.mode;
  const at = opt('--at', '');
  const beats = at ? at.split(',').map(Number) : [0.1, 0.44, 0.665, 0.97];
  for (const [i, p] of beats.entries()) {
    await page.evaluate((y) => window.scrollTo(0, y), range.top + p * range.length);
    await page.waitForTimeout(Number(opt('--settle', '2200')));
    const file = at ? `${out}/at-${p}-${theme}.jpg` : `${out}/beat-${i + 1}-${W}-${theme}.jpg`;
    await page.screenshot({ path: file, type: 'jpeg', quality: 86 });
    console.log(file);
  }
  await context.close();
}

if (flag('--video')) {
  const dir = `${out}/.video`;
  const { context, page } = await open({
    recordVideo: { dir, size: { width: W, height: H } },
    deviceScaleFactor: 1,
  });
  const range = await waitForScene(page);
  await page.evaluate((y) => window.scrollTo(0, y), range.top - 300);
  await page.waitForTimeout(1200);
  await scrollMeasured(page, range.top - 300, range.top + range.length + 200, 16_000);
  await page.waitForTimeout(1200);
  const video = page.video();
  await context.close();
  const file = `${out}/story-${W}-${theme}.webm`;
  renameSync(await video.path(), file);
  console.log(file);
}

if (flag('--fps')) {
  const { context, page, errors } = await open({ deviceScaleFactor: 2 });
  const range = (await waitForScene(page)) ?? { top: 700, length: 3240 - 900 };
  report.renderer = await renderer(page);
  report.mode = range.mode ?? 'none (main)';
  const runs = [];
  for (let i = 0; i < Number(opt('--runs', '3')); i++) {
    runs.push(await scrollMeasured(page, range.top - 200, range.top + range.length + 100, 8000));
    runs.push(await scrollMeasured(page, range.top + range.length + 100, range.top - 200, 8000));
  }
  report.scroll = runs;
  report.cls = await page.evaluate(() => window.__cls);
  report.qualityTierAfter = await page.evaluate(
    () => document.querySelector('[data-quality]')?.getAttribute('data-quality') ?? null,
  );
  report.consoleErrors = errors;
  await context.close();
}

if (flag('--pauses')) {
  const { context, page } = await open();
  await waitForScene(page);
  const drawn = () => page.evaluate(() => window.__airlockFx.frames3dDrawn());
  const range = await storyRange(page);
  const inStory = range.top + range.length * 0.3;
  const wiggle = async () => {
    // Keep the scene awake: move the mouse and nudge the scroll for 2 s.
    for (let i = 0; i < 20; i++) {
      await page.mouse.move(600 + (i % 2) * 200, 400);
      await page.evaluate((y) => window.scrollTo(0, y), inStory + (i % 2) * 4);
      await page.waitForTimeout(100);
    }
  };
  await page.evaluate((y) => window.scrollTo(0, y), inStory);
  await page.waitForTimeout(800);
  let a = await drawn();
  await wiggle();
  report.framesAwake2s = (await drawn()) - a;

  await page.evaluate(() => window.__airlockFx.simulateBusy(true));
  await page.waitForTimeout(300);
  a = await drawn();
  await wiggle();
  report.framesWhileBusy = (await drawn()) - a;
  await page.evaluate(() => window.__airlockFx.simulateBusy(false));
  await page.waitForTimeout(300);
  a = await drawn();
  await wiggle();
  report.framesAfterBusy = (await drawn()) - a;

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(600);
  a = await drawn();
  for (let i = 0; i < 20; i++) {
    await page.mouse.move(600 + (i % 2) * 200, 400);
    await page.waitForTimeout(100);
  }
  report.framesOffScreen = (await drawn()) - a;

  await page.evaluate((y) => window.scrollTo(0, y), inStory);
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(300);
  a = await drawn();
  await wiggle();
  report.framesWhileHidden = (await drawn()) - a;

  // Idle: with nothing moving, the on-demand loop stops on its own.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(8000);
  a = await drawn();
  await page.waitForTimeout(2000);
  report.framesWhenIdle2s = (await drawn()) - a;
  await context.close();
}

if (flag('--startup')) {
  const { context, page } = await open();
  await page.evaluate(() => {
    window.__long = [];
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) window.__long.push({ start: e.startTime, ms: e.duration });
    }).observe({ type: 'longtask', buffered: true });
  });
  await page.waitForTimeout(4000);
  const t0 = await page.evaluate(() => performance.now());
  // Scroll like a person reading: about 900 px per second toward the story.
  const range = await storyRange(page);
  await page.evaluate(
    (top) =>
      new Promise((resolve) => {
        const start = performance.now();
        const tick = (t) => {
          const y = Math.min(top, ((t - start) / 1000) * 900);
          window.scrollTo(0, y);
          if (y < top) requestAnimationFrame(tick);
          else resolve();
        };
        requestAnimationFrame(tick);
      }),
    range.top,
  );
  await page.waitForFunction(() => (window.__airlockFx?.frames3dDrawn?.() ?? 0) > 0, null, {
    timeout: 20_000,
  });
  const t1 = await page.evaluate(() => performance.now());
  const tasks = await page.evaluate((from) => window.__long.filter((e) => e.start >= from), t0);
  report.startup = {
    msFromFirstScrollToFirstFrame: Math.round(t1 - t0),
    longTasks: tasks.map((e) => Math.round(e.ms)),
    blockingMs: Math.round(tasks.reduce((a, e) => a + Math.max(0, e.ms - 50), 0)),
  };
  await context.close();
}

if (flag('--csp')) {
  const { context, page, errors } = await open();
  const range = await waitForScene(page);
  if (range) await scrollMeasured(page, range.top - 200, range.top + range.length, 4000);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(2500);
  report.mode = range?.mode;
  report.cspViolations = await page.evaluate(() => window.__cspViolations);
  report.consoleErrors = errors;
  report.csp = (await page.evaluate(async () =>
    (await fetch('/')).headers.get('content-security-policy'),
  ))
    ? 'sent'
    : 'missing';
  await context.close();
}

await browser.close();
console.log(JSON.stringify(report, null, 2));
