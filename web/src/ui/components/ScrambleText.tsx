import { useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../lib/cn';
import { useCalm } from '../motion/hooks';
import { LABEL_GLYPHS, SCRAMBLE_MAX_MS, scrambleFrame } from '../motion/scramble';

const isSpace = (c: string) => /\s/.test(c);

/**
 * Text that scrambles once on mount and locks in left to right, then rests on `text`.
 * Guarantees: the scramble ends within SCRAMBLE_MAX_MS even when animation frames stall (a timer
 * forces the final frame); the resting and reduced-motion state is the plain text; a hidden tab
 * skips the scramble; each scrambled glyph sits over an invisible copy of the real one, so the
 * width never changes. Screen readers get the real text only.
 */
export function ScrambleText({
  text,
  duration = SCRAMBLE_MAX_MS,
  glyphs = LABEL_GLYPHS,
  className,
  announce = true,
}: {
  text: string;
  duration?: number;
  glyphs?: string;
  className?: string;
  /**
   * Default true: a visually hidden copy of the final text for screen readers. False when the
   * parent already names it (a chip's aria-label), so the text is not in the DOM twice.
   */
  announce?: boolean;
}) {
  const calm = useCalm();
  const [shown, setShown] = useState<string[] | null>(null);
  const raf = useRef(0);

  useLayoutEffect(() => {
    if (calm || (typeof document !== 'undefined' && document.hidden)) return;
    const start = performance.now();
    const step = () => {
      const elapsed = performance.now() - start;
      const frame = scrambleFrame(text, elapsed, duration, glyphs);
      if (elapsed >= Math.min(duration, SCRAMBLE_MAX_MS)) return setShown(null);
      setShown(frame);
      raf.current = requestAnimationFrame(step);
    };
    step();
    const stop = window.setTimeout(
      () => {
        cancelAnimationFrame(raf.current);
        setShown(null);
      },
      Math.min(duration, SCRAMBLE_MAX_MS),
    );
    return () => {
      cancelAnimationFrame(raf.current);
      window.clearTimeout(stop);
      setShown(null);
    };
  }, [text, duration, glyphs, calm]);

  if (!shown) return <span className={className}>{text}</span>;
  const chars = Array.from(text);
  return (
    <span className={cn('inline-block whitespace-pre', className)}>
      {announce && <span className="sr-only">{text}</span>}
      <span aria-hidden="true">
        {chars.map((c, i) =>
          isSpace(c) || shown[i] === c ? (
            <span key={i}>{c}</span>
          ) : (
            <span key={i} className="relative inline-block">
              <span className="invisible">{c}</span>
              <span className="absolute inset-0 text-center">{shown[i]}</span>
            </span>
          ),
        )}
      </span>
    </span>
  );
}
