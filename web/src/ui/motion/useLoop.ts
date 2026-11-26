import { useInView } from 'motion/react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useCalm, usePageVisible } from './hooks';

/**
 * Steps through a looping timeline: `marks` are the start times in ms of steps 1..n, `period` is
 * the loop length. Returns the current step (0 = start). It only advances while the element is on
 * screen and the tab is visible; otherwise, and under reduced motion, it holds `calmStep` (the
 * finished frame) and schedules nothing.
 */
export function useLoop<T extends Element>(
  marks: readonly number[],
  period: number,
  calmStep: number = marks.length,
  /** False stops the loop (for example while the person has paused it). */
  enabled = true,
): { ref: RefObject<T | null>; step: number; calm: boolean } {
  const ref = useRef<T | null>(null);
  const inView = useInView(ref, { amount: 0.25 });
  const visible = usePageVisible();
  const calm = useCalm();
  const [step, setStep] = useState(0);
  const running = inView && visible && !calm && enabled;

  useEffect(() => {
    if (!running) return;
    const timers: number[] = [];
    const cycle = () => {
      setStep(0);
      marks.forEach((at, i) => timers.push(window.setTimeout(() => setStep(i + 1), at)));
      timers.push(window.setTimeout(cycle, period));
    };
    cycle();
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [running, marks, period]);

  // At rest (off screen, hidden tab, reduced motion) show the finished frame, never a blank one.
  return { ref, step: running ? step : calmStep, calm };
}
