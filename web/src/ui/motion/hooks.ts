import { useReducedMotion } from 'motion/react';
import { useSyncExternalStore } from 'react';
import { isInferenceBusy, subscribeInferenceBusy } from './inferenceBusy';
import { enter, enterReduced, enterSurface } from './presets';

/** Re-renders when the inference busy signal flips; true while on-device work runs. */
export function useInferenceBusy(): boolean {
  return useSyncExternalStore(subscribeInferenceBusy, isInferenceBusy, () => false);
}

/** True when the person asked the system for reduced motion; false until known. */
export function useCalm(): boolean {
  return useReducedMotion() ?? false;
}

/** Entrance variants that respect reduced motion: small elements, or large surfaces. */
export function useEntrance(kind: 'element' | 'surface' = 'element') {
  const calm = useCalm();
  if (calm) return enterReduced;
  return kind === 'surface' ? enterSurface : enter;
}

/** Tracks document visibility; false while the tab is hidden. */
export function usePageVisible(): boolean {
  return useSyncExternalStore(
    (cb) => {
      document.addEventListener('visibilitychange', cb);
      return () => document.removeEventListener('visibilitychange', cb);
    },
    () => document.visibilityState !== 'hidden',
    () => true,
  );
}
