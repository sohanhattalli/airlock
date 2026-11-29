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
    __airlockFx?: {
      framesDrawn: () => number;
      frames3dDrawn: () => number;
      simulateBusy?: (on: boolean) => void;
    };
  }
}

let frames3d = 0;

/** Adds one frame drawn by the 3D airlock story. */
export function count3dFrame(): void {
  frames3d += 1;
}

/** Frames the 3D airlock story has drawn since the page loaded. */
export function frames3dDrawn(): number {
  return frames3d;
}

if (typeof window !== 'undefined') {
  // simulateBusy exists in development builds only, for the Playwright pause check.
  window.__airlockFx = import.meta.env.DEV
    ? { framesDrawn, frames3dDrawn, simulateBusy: setSimulatedInference }
    : { framesDrawn, frames3dDrawn };
}
