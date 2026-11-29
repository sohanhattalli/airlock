// A small, always-moving preview of the 3D airlock scene for /lab/design, where the inference
// busy pause is checked by hand with a real Gemini Nano call. Its progress changes on a timer (not
// on animation frames), so the scene keeps asking to draw; while the busy signal is up the frame
// counter must still stand still.
import { lazy, Suspense, useEffect, useState } from 'react';
import { useInferenceBusy, usePageVisible } from '../../motion/hooks';
import { useTheme } from '../../shell/theme';
import type { Progress } from './scrollProgress';

const AirlockScene = lazy(() => import('./Scene'));

/** A progress value that sweeps through the crossing and back on a 50 ms timer. */
function sweepingProgress(): Progress & { start(): () => void } {
  let value = 0.5;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    on: (_e, l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    start() {
      const t0 = performance.now();
      const id = window.setInterval(() => {
        value = 0.5 + 0.25 * (0.5 - 0.5 * Math.cos((performance.now() - t0) / 2500));
        for (const l of listeners) l();
      }, 50);
      return () => window.clearInterval(id);
    },
  };
}

/** The 3D scene, paused exactly as on the landing page: hidden tab or inference busy. */
export function ScenePreview() {
  const theme = useTheme();
  const busy = useInferenceBusy();
  const visible = usePageVisible();
  const [progress] = useState(sweepingProgress);
  useEffect(() => progress.start(), [progress]);
  return (
    <Suspense fallback={null}>
      <AirlockScene progress={progress} theme={theme} paused={busy || !visible} />
    </Suspense>
  );
}
