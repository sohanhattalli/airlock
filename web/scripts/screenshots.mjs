// Takes the design review screenshots: landing and /lab/design at 390, 1024 and 1440 px, in both
// themes, with and without reduced motion. Uses the installed Google Chrome (no download).
// Usage: start the app (npm run dev or npm run preview), then
//   node scripts/screenshots.mjs [baseUrl] [outDir]
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://localhost:5173';
const out = process.argv[3] ?? '../docs/screenshots';
mkdirSync(out, { recursive: true });

const pages = [
  { name: 'landing', path: '/' },
  { name: 'design-lab', path: '/lab/design' },
];
const widths = [390, 1024, 1440];
const themes = ['dark', 'light'];
const motions = ['motion', 'reduced'];

const browser = await chromium.launch({ channel: 'chrome' });
for (const theme of themes) {
  for (const motion of motions) {
    const context = await browser.newContext({
      reducedMotion: motion === 'reduced' ? 'reduce' : 'no-preference',
      deviceScaleFactor: 1,
    });
    await context.addInitScript((t) => localStorage.setItem('airlock-theme', t), theme);
    for (const p of pages) {
      for (const width of widths) {
        const page = await context.newPage();
        await page.setViewportSize({ width, height: 900 });
        // Not 'networkidle': App Check retries against reCAPTCHA keep the network busy in automation.
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            await page.goto(base + p.path, { waitUntil: 'load', timeout: 45_000 });
            break;
          } catch (e) {
            if (attempt === 1) throw e;
          }
        }
        await page.evaluate(() => document.fonts.ready);
        // Let entrances settle and the hero demo reach its masked state with the ticket showing.
        await page.waitForTimeout(motion === 'reduced' ? 800 : 5200);
        // Scroll through once so whileInView entrances and count-ups run, then return to the top.
        await page.evaluate(async () => {
          for (let y = 0; y < document.body.scrollHeight; y += 600) {
            window.scrollTo(0, y);
            await new Promise((r) => setTimeout(r, 120));
          }
          window.scrollTo(0, 0);
        });
        await page.waitForTimeout(1600);
        const file = `${out}/${p.name}-${width}-${theme}-${motion}.jpg`;
        await page.screenshot({ path: file, fullPage: true, type: 'jpeg', quality: 82 });
        if (p.name === 'landing') {
          await page.screenshot({
            path: `${out}/${p.name}-${width}-${theme}-${motion}-fold.jpg`,
            type: 'jpeg',
            quality: 82,
          });
        }
        console.log(file);
        await page.close();
      }
    }
    await context.close();
  }
}
await browser.close();
