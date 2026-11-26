import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import { useCalm, useInferenceBusy } from '../motion/hooks';
import { useTheme } from '../shell/theme';
import { countFrame } from './frameProbe';

// The one WebGL effect in Airlock. Landing page only, loaded after the page is idle.
const LightRays = lazy(() => import('../vendor/reactbits/LightRays'));

/**
 * Low-intensity light from above, like a desk lamp, behind the hero. Lazy, capped at 1.5×
 * device pixels, and paused while the tab is hidden, while it is off screen (inside LightRays)
 * and whenever on-device inference runs. Reduced motion and the light theme get the static lamp.
 */
export function AmbientRays() {
  const calm = useCalm();
  const busy = useInferenceBusy();
  const theme = useTheme();
  const [idle, setIdle] = useState(false);

  // Start after the page has loaded and gone idle, so the effect never competes with first paint.
  useEffect(() => {
    let id = 0;
    const ric = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1200));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const go = () => (id = ric(() => setIdle(true), { timeout: 4000 }));
    if (document.readyState === 'complete') go();
    else window.addEventListener('load', go, { once: true });
    return () => {
      window.removeEventListener('load', go);
      cancel(id);
    };
  }, []);

  // Desktop widths only: on a phone the effect costs battery for a background few people notice.
  const wide = useWide();
  const webgl = idle && wide && !calm && theme === 'dark';
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_70%_60%_at_50%_-10%,var(--lamp),transparent_70%)]" />
      {webgl && (
        <Suspense fallback={null}>
          <div className="absolute inset-0 animate-[fade-in_1.6s_ease-out] [mask-image:linear-gradient(to_bottom,black_40%,transparent)]">
            <LightRays
              raysOrigin="top-center"
              raysColor="#F6F3EC"
              raysSpeed={0.35}
              lightSpread={0.55}
              rayLength={1.6}
              intensity={0.55}
              opacity={0.55}
              glow={0.3}
              haze={0.35}
              noiseAmount={0}
              followMouse={false}
              cursorShadow={false}
              clickPulse={false}
              intro={false}
              maxDevicePixelRatio={1.5}
              paused={busy}
              onFrame={countFrame}
            />
          </div>
        </Suspense>
      )}
    </div>
  );
}

const WIDE = '(min-width: 1024px)';

/** True on viewports at least 1024 px wide. */
function useWide(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(WIDE);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
}
