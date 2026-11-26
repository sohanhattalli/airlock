// Frame-rate and pause check for the landing page's effects. Needs the dev server (the busy
// simulation hook exists in development builds only).
// Usage: npm run dev, then  node scripts/fx-check.mjs [baseUrl]
// Reports: frame rate and long frames while the hero demo loops, and whether the WebGL effect
// stops drawing while the inference busy signal is up and resumes after.
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://localhost:5173';
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(base + '/', { waitUntil: 'load' });

// Wait for the lazy WebGL effect to start drawing.
await page.waitForFunction(() => (window.__airlockFx?.framesDrawn() ?? 0) > 10, null, {
  timeout: 20_000,
});

// 1. Frame rate over 5 s while the hero demo loops and the rays draw.
const fps = await page.evaluate(
  () =>
    new Promise((resolve) => {
      const times = [];
      const start = performance.now();
      const tick = (t) => {
        times.push(t);
        if (t - start < 5000) requestAnimationFrame(tick);
        else {
          const gaps = times.slice(1).map((x, i) => x - times[i]);
          gaps.sort((a, b) => a - b);
          resolve({
            fps: Math.round((times.length - 1) / ((times.at(-1) - times[0]) / 1000)),
            p95ms: Math.round(gaps[Math.floor(gaps.length * 0.95)] * 10) / 10,
            longFrames: gaps.filter((g) => g > 25).length,
            frames: gaps.length,
          });
        }
      };
      requestAnimationFrame(tick);
    }),
);

// 2. Layout shift while the demo loops (should stay 0).
const cls = await page.evaluate(
  () =>
    new Promise((resolve) => {
      let total = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) if (!e.hadRecentInput) total += e.value;
      }).observe({ type: 'layout-shift', buffered: false });
      setTimeout(() => resolve(total), 9500);
    }),
);

// 3. The pause: frames drawn must not change while busy, and must grow after.
const drawn = () => page.evaluate(() => window.__airlockFx.framesDrawn());
await page.evaluate(() => window.__airlockFx.simulateBusy(true));
await page.waitForTimeout(300);
const busyStart = await drawn();
await page.waitForTimeout(2000);
const busyEnd = await drawn();
await page.evaluate(() => window.__airlockFx.simulateBusy(false));
await page.waitForTimeout(1500);
const resumed = await drawn();

// 4. Hidden tab: same rule.
await page.evaluate(() => {
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
});
await page.waitForTimeout(300);
const hiddenStart = await drawn();
await page.waitForTimeout(1500);
const hiddenEnd = await drawn();

const report = {
  ...fps,
  layoutShiftDuringLoop: cls,
  pausedWhileBusy: busyEnd === busyStart,
  framesWhileBusy: busyEnd - busyStart,
  resumedAfter: resumed > busyEnd,
  pausedWhileHidden: hiddenEnd === hiddenStart,
};
console.log(JSON.stringify(report, null, 2));
await browser.close();
process.exit(report.pausedWhileBusy && report.resumedAfter && report.pausedWhileHidden ? 0 : 1);
