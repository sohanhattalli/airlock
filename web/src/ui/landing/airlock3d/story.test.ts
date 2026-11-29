import fixture from '@shared/fixtures/tenancy-dubai.txt?raw';
import { describe, expect, it } from 'vitest';
import { SHEET_ENTITIES } from './paper';
import { bandOpacityCss } from './scrollProgress';
import {
  BEATS,
  CAPTION_FADE,
  CAMERA_PATH,
  CHIP_COUNT,
  SHOTS,
  backT,
  beatIndex,
  cameraAt,
  captionOpacity,
  cardT,
  copyT,
  doorsT,
  flyT,
  liftT,
  stepSpring,
  type SpringState,
} from './story';

describe('airlock story timeline', () => {
  it('has the four captions in order, covering the whole scroll with no gap', () => {
    expect(BEATS.map((b) => b.caption)).toEqual([
      'Your contract.',
      'Your identity stays on this device.',
      'Only placeholders cross the line.',
      'The answer comes home.',
    ]);
    expect(BEATS[0]!.from).toBe(0);
    expect(BEATS.at(-1)!.to).toBe(1);
    for (let i = 1; i < BEATS.length; i++) expect(BEATS[i]!.from).toBe(BEATS[i - 1]!.to);
  });

  it('never shows two captions at once, and shows each fully for most of its beat', () => {
    for (let p = 0; p <= 1; p += 0.001) {
      const o = BEATS.map((_, i) => captionOpacity(i, p));
      expect(o.filter((v) => v > 0).length).toBeLessThanOrEqual(1);
    }
    BEATS.forEach((b, i) => {
      let full = 0;
      for (let p = b.from; p < b.to; p += 0.001) if (captionOpacity(i, p) === 1) full += 0.001;
      expect(full / (b.to - b.from)).toBeGreaterThan(0.75);
    });
  });

  it('fades captions in CSS exactly as the timeline says', () => {
    // Evaluate the CSS expression the captions use, with --story-p set to p.
    const evaluate = (css: string, p: number) =>
      new Function(
        'clamp',
        'min',
        `return ${css.replaceAll('var(--story-p, 0)', String(p)).replaceAll('calc(', '(')};`,
      )(
        (lo: number, v: number, hi: number) => Math.min(hi, Math.max(lo, v)),
        Math.min,
      ) as number;
    BEATS.forEach((b, i) => {
      const css = bandOpacityCss(b.from, b.to, CAPTION_FADE, i === 0, i === BEATS.length - 1);
      for (let p = 0; p <= 1; p += 0.0025)
        expect(evaluate(css, p)).toBeCloseTo(captionOpacity(i, p), 6);
    });
  });

  it('tells the story in order', () => {
    const first = (f: (p: number) => number, v = 0.999) => {
      for (let p = 0; p <= 1; p += 0.001) if (f(p) >= v) return p;
      return 2;
    };
    for (let i = 0; i < CHIP_COUNT; i++) {
      // Every chip lifts, then flies, and is in the vault before the beat ends.
      expect(first((p) => liftT(p, i))).toBeLessThanOrEqual(first((p) => flyT(p, i), 0.001));
      expect(first((p) => flyT(p, i))).toBeLessThan(BEATS[1]!.to);
    }
    // The doors are open before the copy reaches them, and shut only after the card is home.
    const doorsOpen = first(doorsT);
    expect(doorsOpen).toBeLessThan(first(copyT, 0.3));
    expect(first(cardT)).toBeLessThan(first((p) => (p > 0.6 ? 1 - doorsT(p) : 0)));
    // The chips go home only once the doors have shut: nothing original crosses.
    const doorsShut = first((p) => (p > 0.6 ? 1 - doorsT(p) : 0));
    for (let i = 0; i < CHIP_COUNT; i++)
      expect(first((p) => backT(p, i), 0.001)).toBeGreaterThanOrEqual(doorsShut);
  });

  it('moves the camera without jumps', () => {
    let prev = cameraAt(0);
    for (let p = 0.001; p <= 1; p += 0.001) {
      const c = cameraAt(p);
      const d = Math.hypot(...c.pos.map((v, k) => v - prev.pos[k]!));
      expect(d).toBeLessThan(0.08);
      prev = c;
    }
    expect(cameraAt(1).pos).toEqual([...CAMERA_PATH.at(-1)!.pos]);
  });

  it('places every still inside the timeline', () => {
    for (const s of Object.values(SHOTS)) {
      expect(s.p).toBeGreaterThanOrEqual(0);
      expect(s.p).toBeLessThanOrEqual(1);
    }
    expect(beatIndex(SHOTS['beat-1'].p)).toBe(0);
    expect(beatIndex(SHOTS['beat-2'].p)).toBe(1);
    expect(beatIndex(SHOTS['beat-3'].p)).toBe(2);
    expect(beatIndex(SHOTS['beat-4'].p)).toBe(3);
  });

  it('settles a spring at any frame rate, with a little overshoot for chips', () => {
    for (const dt of [1 / 30, 1 / 60, 1 / 120]) {
      const s: SpringState = { x: 0, v: 0 };
      let max = 0;
      let t = 0;
      while (stepSpring(s, 1, { stiffness: 170, damping: 21, mass: 1 }, dt) && t < 10) {
        max = Math.max(max, s.x);
        t += dt;
      }
      expect(s.x).toBe(1);
      expect(t).toBeLessThan(3);
      expect(max).toBeGreaterThan(1);
      expect(max).toBeLessThan(1.1);
    }
  });
});

describe('airlock story sheet', () => {
  it('uses only details from the fictional tenancy fixture', () => {
    expect(fixture).toMatch(/^FICTIONAL SAMPLE CONTRACT/);
    for (const e of SHEET_ENTITIES) expect(fixture).toContain(e.value);
    expect(SHEET_ENTITIES).toHaveLength(CHIP_COUNT);
  });
});
