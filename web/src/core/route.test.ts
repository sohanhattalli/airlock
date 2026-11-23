import { describe, expect, it } from 'vitest';
import { InferenceSource } from 'firebase/ai';
import { toRoute } from './route';
import { chromeMajor } from '../lab/chrome';

describe('toRoute', () => {
  it('maps the SDK constants', () => {
    expect(toRoute(InferenceSource.ON_DEVICE)).toBe('ON_DEVICE');
    expect(toRoute(InferenceSource.IN_CLOUD)).toBe('IN_CLOUD');
    expect(toRoute(undefined)).toBeNull();
    expect(toRoute('ON_DEVICE')).toBeNull();
  });
});

describe('chromeMajor', () => {
  it('reads the Chrome major version', () => {
    expect(
      chromeMajor('Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/149.0.0.0 Safari/537.36'),
    ).toBe(149);
    expect(chromeMajor('Mozilla/5.0 Firefox/140.0')).toBeNull();
  });
});
