// Airlock's one motion vocabulary. Every animated component takes its timing from here.
import type { Transition, Variants } from 'motion/react';

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
const EASE_IN: [number, number, number, number] = [0.4, 0, 1, 1];

/** Springs: "snappy" for controls (no visible overshoot), "gentle" for surfaces and layout. */
export const spring = {
  snappy: { type: 'spring', stiffness: 520, damping: 40, mass: 0.7 },
  gentle: { type: 'spring', stiffness: 190, damping: 28, mass: 1 },
} as const satisfies Record<string, Transition>;

/** Fades: entrances ease out over 220 ms; exits are quicker (140 ms) and ease in. */
export const fade = {
  in: { duration: 0.22, ease: EASE_OUT },
  out: { duration: 0.14, ease: EASE_IN },
  /** Every state change under prefers-reduced-motion. */
  reduced: { duration: 0.12, ease: 'linear' },
} as const satisfies Record<string, Transition>;

/** Seconds between list items: 45 ms by default, inside the 30–60 ms band. */
export const STAGGER = 0.045;

/** Entrance for small elements: opacity, a 10 px rise and a 6 px blur that clears. */
export const enter: Variants = {
  hidden: { opacity: 0, y: 10, filter: 'blur(6px)' },
  shown: { opacity: 1, y: 0, filter: 'blur(0px)', transition: { ...fade.in, duration: 0.24 } },
  gone: { opacity: 0, y: -4, filter: 'blur(4px)', transition: fade.out },
};

/** Entrance for large surfaces: no blur, because animated filters on big areas cost frames. */
export const enterSurface: Variants = {
  hidden: { opacity: 0, y: 12 },
  shown: { opacity: 1, y: 0, transition: spring.gentle },
  gone: { opacity: 0, y: -6, transition: fade.out },
};

/** Reduced-motion replacement for both entrances: a 120 ms opacity fade, nothing moves. */
export const enterReduced: Variants = {
  hidden: { opacity: 0 },
  shown: { opacity: 1, transition: fade.reduced },
  gone: { opacity: 0, transition: fade.reduced },
};

/** A parent that staggers its children's entrance. */
export function staggered(gap: number = STAGGER, delay = 0): Variants {
  return {
    hidden: {},
    shown: { transition: { staggerChildren: gap, delayChildren: delay } },
    gone: { transition: { staggerChildren: gap / 2, staggerDirection: -1 } },
  };
}

/** Route cross-fade; the document sheet carries continuity through its layoutId. */
export const routeFade: Variants = {
  hidden: { opacity: 0 },
  shown: { opacity: 1, transition: { ...fade.in, duration: 0.24 } },
  gone: { opacity: 0, transition: fade.out },
};

/** The layoutId of the one persistent document sheet (Home → Shield → Results). */
export const DOCUMENT_SHEET_ID = 'document-sheet';

/** Most a card may tilt toward the cursor, in degrees. Never applied to the document. */
export const MAX_TILT_DEG = 4;
