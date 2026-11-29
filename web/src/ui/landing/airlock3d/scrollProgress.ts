// Scroll progress through the pinned story, 0 to 1, without a scroll library: one passive scroll
// listener writes --story-p on the section (captions and stills fade with CSS maths, so scrolling
// never re-renders React) and notifies the 3D scene. No React, no three.js.

/** A changing number the scene can read and subscribe to (the shape of motion's MotionValue). */
export interface Progress {
  get(): number;
  on(event: 'change', listener: () => void): () => void;
}

/** A progress value that can be attached to a section element. */
export interface ScrollProgress extends Progress {
  /** Starts tracking el; returns a function that stops. */
  attach(el: HTMLElement): () => void;
}

/** Creates a progress value; it reads 0 until attached. */
export function createScrollProgress(): ScrollProgress {
  let value = 0;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    on: (_event, listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    attach(el) {
      let frame = 0;
      const read = () => {
        frame = 0;
        const r = el.getBoundingClientRect();
        const span = r.height - window.innerHeight;
        const next = span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 0;
        if (next === value) return;
        value = next;
        el.style.setProperty('--story-p', next.toFixed(4));
        for (const l of listeners) l();
      };
      const schedule = () => {
        if (!frame) frame = requestAnimationFrame(read);
      };
      // The first read waits for a frame, so attaching never forces a layout during page load.
      el.style.setProperty('--story-p', value.toFixed(4));
      schedule();
      window.addEventListener('scroll', schedule, { passive: true });
      window.addEventListener('resize', schedule, { passive: true });
      return () => {
        cancelAnimationFrame(frame);
        window.removeEventListener('scroll', schedule);
        window.removeEventListener('resize', schedule);
      };
    },
  };
}

/** A progress value fixed at p (the development stills). */
export function fixedProgress(p: number): Progress {
  return { get: () => p, on: () => () => undefined };
}

/**
 * CSS for an opacity that is 0 before `from`, rises to 1 over `fade`, holds, and falls back to 0
 * over `fade` before `to`, driven by --story-p. first/last skip the fade in or out.
 */
export function bandOpacityCss(
  from: number,
  to: number,
  fade: number,
  first = false,
  last = false,
): string {
  const p = 'var(--story-p, 0)';
  const rise = first ? '1' : `calc((${p} - ${from}) / ${fade})`;
  const fall = last ? '1' : `calc((${to} - ${p}) / ${fade})`;
  return `clamp(0, min(${rise}, ${fall}), 1)`;
}
