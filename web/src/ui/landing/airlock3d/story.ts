// The airlock story as data: four beats on one scroll timeline (progress 0 to 1), the captions,
// the camera path, the fixed shots used for stills, and the spring maths the scene uses.
// No React and no three.js imports, so the landing bundle can read it and tests can check it.

/** One beat of the story: its caption and the share of the scroll it owns. */
export interface Beat {
  id: 'contract' | 'identity' | 'cross' | 'home';
  caption: string;
  /** Where the beat starts and ends on the 0..1 scroll timeline. */
  from: number;
  to: number;
}

/** The four beats in order. Together they cover the whole timeline with no gap. */
export const BEATS: readonly Beat[] = [
  { id: 'contract', caption: 'Your contract.', from: 0, to: 0.22 },
  { id: 'identity', caption: 'Your identity stays on this device.', from: 0.22, to: 0.47 },
  { id: 'cross', caption: 'Only placeholders cross the line.', from: 0.47, to: 0.74 },
  { id: 'home', caption: 'The answer comes home.', from: 0.74, to: 1 },
];

/** The scroll length of the pinned section, in viewport heights. */
export const STORY_VH = 360;

/** The item at index i; throws if it is missing (the tables here are fixed, so it never is). */
export function nth<T>(list: readonly T[], i: number): T {
  const v = list[i];
  if (v === undefined) throw new RangeError(`No item ${i}`);
  return v;
}

/** Clamps x into [0, 1]. */
export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/** Linear 0..1 position of p inside [a, b], clamped. */
export function seg(p: number, a: number, b: number): number {
  return clamp01((p - a) / (b - a));
}

/** Smooth ease in and out (zero velocity at both ends). */
export function easeInOut(t: number): number {
  const x = clamp01(t);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

/** Ease out: fast start, gentle landing. */
export function easeOut(t: number): number {
  const x = clamp01(t);
  return 1 - (1 - x) ** 3;
}

/** The index of the beat that owns progress p (always 0 to 3). */
export function beatIndex(p: number): number {
  const i = BEATS.findIndex((b) => p < b.to);
  return i === -1 ? BEATS.length - 1 : i;
}

/** How much of the timeline a caption takes to fade in or out. */
export const CAPTION_FADE = 0.025;

/**
 * Opacity of beat i's caption at progress p: 1 inside its beat, fading over a short band at each
 * edge, so exactly one caption is fully visible at any point and two never overlap at full strength.
 */
export function captionOpacity(i: number, p: number): number {
  const b = BEATS[i];
  if (!b) return 0;
  const first = i === 0;
  const last = i === BEATS.length - 1;
  const fadeIn = first ? 1 : seg(p, b.from, b.from + CAPTION_FADE);
  const fadeOut = last ? 1 : 1 - seg(p, b.to - CAPTION_FADE, b.to);
  return Math.min(fadeIn, fadeOut);
}

/** The window during which the leak check's "0 original values found" line shows. */
export const SCAN = { from: 0.58, to: 0.66, resultFrom: 0.63, resultTo: 0.72 };

// ---------- Story events on the timeline ----------

/** Number of entities on the sheet that become chips. */
export const CHIP_COUNT = 5;

/** Lift off the page: chip i rises from its place on the sheet. */
export const liftT = (p: number, i: number) => seg(p, 0.245 + i * 0.012, 0.285 + i * 0.012);
/** Flight from the sheet to the vault slot. */
// Departures 0.026 apart: each chip is about halfway to its shelf before the next one leaves.
export const flyT = (p: number, i: number) => seg(p, 0.29 + i * 0.026, 0.34 + i * 0.026);
/** Flight back from the vault to the sheet. */
export const backT = (p: number, i: number) => seg(p, 0.865 + i * 0.012, 0.925 + i * 0.012);

/** Chamber doors: 0 shut, 1 open. Open for the crossing, shut once the answer is home. */
export const doorsT = (p: number) =>
  easeInOut(seg(p, 0.475, 0.53)) * (1 - easeInOut(seg(p, 0.822, 0.862)));

/** The masked copy: 0 on the sheet, 1 at the scanner, 2 inside the cloud. */
export const copyT = (p: number) =>
  easeInOut(seg(p, 0.505, 0.585)) + easeInOut(seg(p, 0.655, 0.725));

/** The scan line over the copy, 0 to 1 top to bottom. */
export const scanT = (p: number) => seg(p, SCAN.from, SCAN.to - 0.01);

/** The review card: 0 in the cloud, 1 next to the sheet on the device. */
export const cardT = (p: number) => easeInOut(seg(p, 0.745, 0.845));

/** The "3 high-risk clauses" marks on the restored sheet. */
export const marksT = (p: number) => seg(p, 0.94, 0.975);

// ---------- Camera ----------

/** A camera position and the point it looks at, in world units. */
export interface CameraKey {
  p: number;
  pos: readonly [number, number, number];
  look: readonly [number, number, number];
}

/** The camera path. It drifts and dollies between beats; it never orbits or spins. */
export const CAMERA_PATH: readonly CameraKey[] = [
  { p: 0.0, pos: [0.1, 0.28, 5.6], look: [0.03, -0.25, 0] },
  { p: 0.16, pos: [0.0, 0.32, 6.1], look: [0, -0.25, 0] },
  { p: 0.3, pos: [-1.35, 0.45, 7.2], look: [-1.35, -0.35, 0] },
  { p: 0.44, pos: [-1.2, 0.5, 7.5], look: [-1.2, -0.35, 0] },
  { p: 0.54, pos: [1.8, 0.6, 9.2], look: [2.2, -0.35, -0.3] },
  { p: 0.66, pos: [2.0, 0.6, 9.1], look: [2.4, -0.35, -0.4] },
  { p: 0.73, pos: [3.4, 0.6, 8.0], look: [4.6, -0.3, -1.2] },
  { p: 0.82, pos: [1.2, 0.55, 7.8], look: [1.6, -0.4, -0.4] },
  { p: 0.87, pos: [-0.55, 0.5, 8.6], look: [-0.4, -0.4, 0] },
  { p: 1.0, pos: [-0.45, 0.45, 8.3], look: [-0.3, -0.4, 0] },
];

/** The camera position and target at progress p, eased between keys. */
export function cameraAt(p: number): {
  pos: [number, number, number];
  look: [number, number, number];
} {
  const keys = CAMERA_PATH;
  let i = 0;
  while (i < keys.length - 2 && p > nth(keys, i + 1).p) i += 1;
  const a = nth(keys, i);
  const b = nth(keys, i + 1);
  const t = easeInOut(seg(p, a.p, b.p));
  const mix = (x: readonly number[], y: readonly number[]): [number, number, number] => [
    nth(x, 0) + (nth(y, 0) - nth(x, 0)) * t,
    nth(x, 1) + (nth(y, 1) - nth(x, 1)) * t,
    nth(x, 2) + (nth(y, 2) - nth(x, 2)) * t,
  ];
  return { pos: mix(a.pos, b.pos), look: mix(a.look, b.look) };
}

// ---------- Fixed shots for the stills ----------

/** A named still: a moment on the timeline and, optionally, its own camera. */
export interface Shot {
  p: number;
  camera?: { pos: readonly [number, number, number]; look: readonly [number, number, number] };
  /** Output size in CSS pixels. */
  width: number;
  height: number;
}

/** The beat stills (phones, reduced motion, low-power GPUs) and the four "How it works" artworks. */
export const SHOTS = {
  'beat-1': { p: 0.1, width: 1600, height: 1000 },
  'beat-2': { p: 0.445, width: 1600, height: 1000 },
  'beat-3': { p: 0.625, width: 1600, height: 1000 },
  'beat-4': { p: 0.985, width: 1600, height: 1000 },
  'card-vault': {
    p: 0.45,
    camera: { pos: [-1.4, 0.15, 4.8], look: [-2.1, -0.08, -0.2] },
    width: 1600,
    height: 400,
  },
  'card-doors': {
    p: 0.505,
    camera: { pos: [1.8, 0.2, 4.4], look: [3.4, -0.25, -0.5] },
    width: 1000,
    height: 500,
  },
  'card-tunnel': {
    p: 0.625,
    camera: { pos: [2.5, 0.2, 5.0], look: [2.85, -0.2, 0.05] },
    width: 1000,
    height: 500,
  },
  'card-return': {
    p: 0.83,
    camera: { pos: [1.4, -0.05, 4.8], look: [2.6, -0.35, -0.3] },
    width: 1600,
    height: 400,
  },
} as const satisfies Record<string, Shot>;

/** The name of a still. */
export type ShotName = keyof typeof SHOTS;

// ---------- Springs ----------

/** A spring's settings, in the same units as motion's springs. */
export interface SpringConfig {
  stiffness: number;
  damping: number;
  mass: number;
}

/** Chips: light, a touch of overshoot (damping ratio about 0.8). */
export const CHIP_SPRING: SpringConfig = { stiffness: 170, damping: 21, mass: 1 };
/** Doors: heavy, slow to start and slow to stop (damping ratio about 0.95). */
export const DOOR_SPRING: SpringConfig = { stiffness: 46, damping: 18, mass: 1.6 };
/** The sheet, the copy and the card: like spring.gentle in presets.ts. */
export const BODY_SPRING: SpringConfig = { stiffness: 120, damping: 22, mass: 1 };

/** A spring's moving state. */
export interface SpringState {
  x: number;
  v: number;
}

/**
 * Advances a spring towards target by dt seconds (semi-implicit Euler, sub-stepped so it is stable
 * at any frame rate). Returns true while it is still moving.
 */
export function stepSpring(s: SpringState, target: number, c: SpringConfig, dt: number): boolean {
  const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
  const h = Math.min(dt, 0.1) / steps;
  for (let i = 0; i < steps; i++) {
    const a = (-c.stiffness * (s.x - target) - c.damping * s.v) / c.mass;
    s.v += a * h;
    s.x += s.v * h;
  }
  const moving = Math.abs(s.x - target) > 1e-4 || Math.abs(s.v) > 1e-4;
  if (!moving) {
    s.x = target;
    s.v = 0;
  }
  return moving;
}
