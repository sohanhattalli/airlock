import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCRAMBLE_MAX_MS } from '../motion/scramble';
import { ScrambleText } from './ScrambleText';

describe('ScrambleText', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('rests on the readable label within the cap, even if animation frames never run', () => {
    // jsdom with fake timers: requestAnimationFrame callbacks do not fire unless advanced.
    const { container } = render(<ScrambleText text="PERSON_1" />);
    act(() => vi.advanceTimersByTime(SCRAMBLE_MAX_MS));
    expect(container.textContent).toBe('PERSON_1');
    expect(container.querySelector('[aria-hidden]')).toBeNull();
  });

  it('always gives screen readers the real text', () => {
    const { getByText } = render(<ScrambleText text="PERSON_1" />);
    expect(getByText('PERSON_1')).toBeInTheDocument();
  });
});
