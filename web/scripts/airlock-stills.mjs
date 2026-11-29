// Renders the stills of the 3D airlock story from the real scene: the four beats (phones, reduced
// motion, low-power GPUs, and the poster while the scene loads) and the four "How it works"
// artworks, in both themes, as AVIF and WebP at full and half width.
// Usage: npm run dev, then  node scripts/airlock-stills.mjs [baseUrl]
// Needs headed Chrome with a GPU: headless Chrome draws WebGL in software.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import sharp from 'sharp';

const base = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'http://localhost:5173';
const out = new URL('../src/ui/landing/airlock3d/stills/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });

// Must match SHOTS in src/ui/landing/airlock3d/story.ts (sizes in CSS pixels).
const SHOTS = {
  'beat-1': [1600, 1000],
  'beat-2': [1600, 1000],
  'beat-3': [1600, 1000],
  'beat-4': [1600, 1000],
  'card-vault': [1600, 400],
  'card-doors': [1000, 500],
  'card-tunnel': [1000, 500],
  'card-return': [1600, 400],
};

// --headless renders without a window; on this Mac headless Chrome still uses the GPU.
const browser = await chromium.launch({
  channel: 'chrome',
  headless: process.argv.includes('--headless'),
});
let total = 0;
for (const theme of ['dark', 'light']) {
  for (const [name, [w, h]] of Object.entries(SHOTS)) {
    // Rendered at twice the size (the scene uses a device pixel ratio of 2 for shots), then
    // downscaled: supersampled edges and text.
    const context = await browser.newContext({
      viewport: { width: w / 2, height: h / 2 },
      deviceScaleFactor: 2,
    });
    await context.addInitScript((t) => localStorage.setItem('airlock-theme', t), theme);
    const page = await context.newPage();
    await page.goto(`${base}/?airlock-shot=${name}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__airlockShotReady === true, null, { timeout: 60_000 });
    await page.waitForTimeout(1500);
    const png = await page.screenshot({ type: 'png' });
    await context.close();
    for (const width of [w, w / 2]) {
      const img = sharp(png).resize(width, Math.round((h * width) / w), { kernel: 'lanczos3' });
      const avif = await img
        .clone()
        .avif({ quality: 58, effort: 7, chromaSubsampling: '4:4:4' })
        .toBuffer();
      const webp = await img.clone().webp({ quality: 80, effort: 6 }).toBuffer();
      writeFileSync(`${out}${name}-${theme}-${width}.avif`, avif);
      writeFileSync(`${out}${name}-${theme}-${width}.webp`, webp);
      total += avif.length + webp.length;
      console.log(
        `${name}-${theme}-${width}: avif ${(avif.length / 1024).toFixed(0)} kB, webp ${(webp.length / 1024).toFixed(0)} kB`,
      );
    }
  }
}
await browser.close();
console.log(`Total ${(total / 1024).toFixed(0)} kB in ${out}`);
