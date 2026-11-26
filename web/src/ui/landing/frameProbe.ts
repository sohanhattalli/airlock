// Counts frames drawn by the landing WebGL effect, so /lab/design and the Playwright checks can
// prove it stops while the inference busy signal is up. A counter only: no timing, no data.

import { setSimulatedInference } from '../motion/inferenceBusy';

let frames = 0;

/** Adds one drawn frame. */
export function countFrame(): void {
  frames += 1;
}

/** Frames drawn since the page loaded. */
export function framesDrawn(): number {
  return frames;
}

declare global {
  interface Window {
    __airlockFx?: { framesDrawn: () => number; simulateBusy?: (on: boolean) => void };
  }
}

if (typeof window !== 'undefined') {
  // simulateBusy exists in development builds only, for the Playwright pause check.
  window.__airlockFx = import.meta.env.DEV
    ? { framesDrawn, simulateBusy: setSimulatedInference }
    : { framesDrawn };
}
