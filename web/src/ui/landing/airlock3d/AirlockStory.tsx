// The pinned, scroll-driven airlock story under the hero. This file is in the landing bundle and
// never imports three.js: the 3D scene is a lazy chunk requested only once the visitor starts
// scrolling, and only on wide screens with a capable GPU and motion allowed. Everyone else gets
// pre-rendered stills of the same scene with the same captions.
import { Check } from 'lucide-react';
import {
  lazy,
  startTransition,
  Suspense,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react';
import { cn } from '../../lib/cn';
import { useCalm, useInferenceBusy, usePageVisible } from '../../motion/hooks';
import { useTheme } from '../../shell/theme';
import { bandOpacityCss, createScrollProgress, fixedProgress } from './scrollProgress';
import { BEATS, CAPTION_FADE, SCAN, SHOTS, STORY_VH, nth, type ShotName } from './story';
import { Still } from './Still';

const AirlockScene = lazy(() => import('./Scene'));

const BEAT_STILLS: readonly ShotName[] = ['beat-1', 'beat-2', 'beat-3', 'beat-4'];
const PHONE = '(max-width: 767px)';

/** True when the browser reports a software or blocklisted WebGL renderer, or a weak device. */
function weakDevice(): boolean {
  try {
    const nav = navigator as Navigator & {
      deviceMemory?: number;
      connection?: { saveData?: boolean };
    };
    if (nav.connection?.saveData) return true;
    if ((nav.hardwareConcurrency ?? 8) < 4 || (nav.deviceMemory ?? 8) < 4) return true;
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: true });
    if (!gl) return true;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = `${String(gl.getParameter(gl.RENDERER))} ${info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : ''}`;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic/i.test(renderer);
  } catch {
    return true;
  }
}

/** True on phone widths (under 768 px). */
function usePhone(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(PHONE);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => window.matchMedia(PHONE).matches,
    () => false,
  );
}

/**
 * Whether this device should get the 3D scene, decided only once the visitor starts scrolling (or
 * the page opens already scrolled), then in an idle callback: false on a software or weak GPU.
 * null until then, and always null when not enabled. Nothing 3D runs during the page load: no
 * WebGL probe, no chunk, no shader compile.
 */
function useCapableOnScroll(enabled: boolean): boolean | null {
  const [capable, setCapable] = useState<boolean | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let id = 0;
    const ric = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 50));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const go = () => {
      stop();
      id = ric(() => startTransition(() => setCapable(!weakDevice())), { timeout: 500 });
    };
    const events = ['scroll', 'wheel', 'touchmove', 'keydown'] as const;
    const stop = () => events.forEach((e) => window.removeEventListener(e, go));
    if (window.scrollY > 0) go();
    else events.forEach((e) => window.addEventListener(e, go, { passive: true }));
    return () => {
      stop();
      cancel(id);
    };
  }, [enabled]);
  return enabled ? capable : null;
}

/** Tracks whether el is within margin of the viewport. */
function useNear(el: React.RefObject<HTMLElement | null>, margin: string): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const io = new IntersectionObserver(([e]) => setNear(Boolean(e?.isIntersecting)), {
      rootMargin: margin,
    });
    io.observe(node);
    return () => io.disconnect();
  }, [el, margin]);
  return near;
}

/** The development-only still renderer: ?airlock-shot=<name> draws one shot full screen. */
function devShot(): ShotName | null {
  if (!import.meta.env.DEV) return null;
  const name = new URLSearchParams(window.location.search).get('airlock-shot');
  return name && name in SHOT_NAMES ? (name as ShotName) : null;
}
const SHOT_NAMES = {
  'beat-1': 1,
  'beat-2': 1,
  'beat-3': 1,
  'beat-4': 1,
  'card-vault': 1,
  'card-doors': 1,
  'card-tunnel': 1,
  'card-return': 1,
} satisfies Record<ShotName, 1>;

/** The airlock story: four beats, one scroll timeline, real HTML captions. */
export function AirlockStory() {
  const theme = useTheme();
  const calm = useCalm();
  const phone = usePhone();
  const visible = usePageVisible();
  const busy = useInferenceBusy();
  const track = useRef<HTMLElement>(null);
  const near = useNear(track, '100% 0px 100% 0px');
  const inView = useNear(track, '0px');
  const [ready, setReady] = useState(false);
  const [progress] = useState(createScrollProgress);
  useEffect(() => (track.current ? progress.attach(track.current) : undefined), [progress]);

  // Probe the GPU only on wide screens with motion allowed, after the page has gone idle.
  const scene = useCapableOnScroll(!phone && !calm) === true;
  // Stills load only when the section is close; the browser's own lazy loading starts far earlier.
  const nearStills = useNear(track, '50% 0px 50% 0px');
  const paused = !inView || !visible || busy;

  // Development stills only; import.meta.env.DEV is false in production, so this branch and its
  // query parameter are removed from the build (scripts/check-build.mjs checks).
  const shot = import.meta.env.DEV ? devShot() : null;
  if (import.meta.env.DEV && shot)
    return (
      <div data-airlock-shot={shot} className="fixed inset-0 z-[100] bg-base">
        <Suspense fallback={null}>
          <AirlockScene
            progress={fixedProgress(SHOTS[shot].p)}
            theme={theme}
            paused={false}
            shot={shot}
            onReady={() => {
              (window as unknown as { __airlockShotReady?: boolean }).__airlockShotReady = true;
            }}
          />
        </Suspense>
      </div>
    );

  return (
    <>
      <section
        ref={track}
        aria-labelledby="story-title"
        className="relative border-t border-line"
        style={{ height: `${phone ? 300 : STORY_VH}vh` }}
        data-story-mode={scene ? 'scene' : 'stills'}
      >
        <h2 id="story-title" className="sr-only">
          What happens to your contract, in four steps
        </h2>
        <div className="sticky top-16 h-[calc(100svh-4rem)] overflow-hidden">
          {/* Stills: the whole story for phones and reduced motion, the poster for the 3D. */}
          <div
            aria-hidden="true"
            className={cn(
              'absolute inset-0 transition-opacity duration-700',
              ready && 'opacity-0',
              // Phones: a 4:3 crop of the still, centred, with the caption right under it.
              phone && 'top-[8%] bottom-auto aspect-[4/3]',
            )}
          >
            {nearStills &&
              BEAT_STILLS.map((name, i) => (
                <StillLayer key={name} index={i}>
                  <Still
                    name={name}
                    theme={theme}
                    sizes="100vw"
                    className="size-full object-cover"
                  />
                </StillLayer>
              ))}
          </div>

          {scene && near && (
            <div
              aria-hidden="true"
              className={cn(
                'absolute inset-0 opacity-0 transition-opacity duration-700 [mask-image:linear-gradient(to_bottom,transparent,black_6%,black_94%,transparent)]',
                ready && 'opacity-100',
              )}
            >
              <Suspense fallback={null}>
                <AirlockScene
                  progress={progress}
                  theme={theme}
                  paused={paused}
                  onReady={() => setReady(true)}
                />
              </Suspense>
            </div>
          )}

          {/* A soft scrim under the captions, in the page's own background colour. */}
          <div
            aria-hidden="true"
            className={cn(
              'pointer-events-none absolute inset-x-0 bottom-0 h-[38%] bg-gradient-to-t from-base/85 via-base/40 to-transparent',
              phone && 'hidden',
            )}
          />
          <a
            href="#after-story"
            className="absolute top-4 right-4 z-10 rounded-control border border-line bg-raised/80 px-3 py-1.5 text-caption font-medium text-fg-2 transition-colors hover:text-fg sm:top-6 sm:right-6"
          >
            Skip the animation
          </a>

          <ol
            className={cn(
              'pointer-events-none absolute inset-x-0 bottom-0 z-10 mx-auto grid max-w-[1200px] px-4 pb-10 sm:px-6 lg:pb-14',
              phone && 'top-[calc(8%+75vw)] bottom-auto items-start pt-8 pb-0',
            )}
          >
            {BEATS.map((beat, i) => (
              <Caption key={beat.id} index={i} text={beat.caption} />
            ))}
          </ol>
        </div>
      </section>
      <div id="after-story" tabIndex={-1} className="scroll-mt-16 outline-none" />
    </>
  );
}

/** Opacity of beat i's band on the scroll timeline, as CSS driven by --story-p. */
function beatOpacity(i: number): string {
  const b = nth(BEATS, i);
  return bandOpacityCss(b.from, b.to, CAPTION_FADE, i === 0, i === BEATS.length - 1);
}

function StillLayer({ index, children }: { index: number; children: React.ReactNode }) {
  // The first still never fades out underneath the others, so there is never a blank frame.
  const style = { opacity: index === 0 ? 1 : beatOpacity(index) } as CSSProperties;
  return (
    <div className="absolute inset-0" style={style}>
      {children}
    </div>
  );
}

function Caption({ index, text }: { index: number; text: string }) {
  const style = {
    '--o': beatOpacity(index),
    opacity: 'var(--o)',
    transform: 'translateY(calc((1 - var(--o)) * 12px))',
  } as CSSProperties;
  const scan = {
    opacity: bandOpacityCss(SCAN.resultFrom, SCAN.resultTo, 0.015),
  } as CSSProperties;
  return (
    <li
      className={cn(
        'max-w-[34rem] self-end [grid-area:1/1] max-md:self-start',
        // The crossing fills the left of the frame while the camera turns; its caption sits right.
        nth(BEATS, index).id === 'cross' && 'md:justify-self-end md:text-right',
      )}
      style={style}
    >
      <p className="font-mono text-caption tracking-[0.08em] text-fg-3 uppercase">
        {index + 1} of {BEATS.length}
      </p>
      <p className="mt-2 text-heading font-semibold text-fg">{text}</p>
      {nth(BEATS, index).id === 'cross' && (
        <p
          style={scan}
          className="mt-3 inline-flex items-center gap-2 font-mono text-caption text-accent-ink"
        >
          <Check className="size-4" aria-hidden="true" />0 original values found
        </p>
      )}
    </li>
  );
}
