import { describe, expect, it } from 'vitest';
import {
  dailyResetAt,
  isPerDay,
  memorySkips,
  nextPacificMidnight,
  storageSkips,
} from './modelSkips';

describe('model skips', () => {
  it('skips until the reset time, then allows the model again', () => {
    const s = memorySkips();
    s.skip('gemini-3.8-flash', 1000);
    expect(s.skippedUntil('gemini-3.8-flash', 999)).toBe(1000);
    expect(s.skippedUntil('gemini-3.8-flash', 1000)).toBeNull();
    expect(s.skippedUntil('gemini-4-hydrogen', 0)).toBeNull();
  });

  it('persists in storage across instances and survives broken storage', () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
    storageSkips(storage).skip('gemini-3.8-flash', 5000);
    expect(storageSkips(storage).skippedUntil('gemini-3.8-flash', 10)).toBe(5000);
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    const s = storageSkips(broken);
    expect(() => s.skip('m', 99)).not.toThrow();
    expect(s.skippedUntil('m', 1)).toBe(99);
  });

  it('recognises per-day quotas and computes the reset', () => {
    expect(
      isPerDay({ status: 429, quota: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }),
    ).toBe(true);
    expect(
      isPerDay({ status: 429, quota: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier' }),
    ).toBe(false);
    expect(isPerDay({ status: 429 })).toBe(false);
    // 01:00 Pacific: a 19-hour retryDelay still ends before the next Pacific midnight.
    const early = Date.UTC(2026, 10, 27, 9);
    expect(dailyResetAt({ status: 429, retryAfter: '68400s' }, early)).toBe(early + 68_400_000);
    // 2026-11-26 15:00 UTC is 07:00 Pacific (PST, UTC-8): next midnight Pacific is 2026-11-27 08:00 UTC.
    expect(new Date(nextPacificMidnight(Date.UTC(2026, 10, 26, 15))).toISOString()).toBe(
      '2026-11-27T08:00:00.000Z',
    );
    expect(dailyResetAt({ status: 429 }, Date.UTC(2026, 10, 26, 15))).toBe(
      Date.UTC(2026, 10, 27, 8),
    );
  });
});

describe('per-day skips never outlive the real reset', () => {
  const now = Date.UTC(2026, 10, 27, 20, 0, 0); // 12:00 Pacific
  it('caps a long retryDelay at the next Pacific midnight', () => {
    const midnight = nextPacificMidnight(now);
    expect(dailyResetAt({ status: 429, retryAfter: '86400s' }, now)).toBe(midnight);
    expect(dailyResetAt({ status: 429, retryAfter: '60s' }, now)).toBe(now + 60_000);
    expect(dailyResetAt({ status: 429 }, now)).toBe(midnight);
  });

  it('ignores and prunes a stored skip once its reset time has passed', () => {
    const data = new Map<string, string>([
      [
        'airlock.deepModelSkips',
        JSON.stringify({ 'gemini-3.8-flash': now - 1, other: now + 5000 }),
      ],
    ]);
    const storage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
    const skips = storageSkips(storage);
    expect(skips.skippedUntil('gemini-3.8-flash', now)).toBeNull();
    expect(JSON.parse(data.get('airlock.deepModelSkips')!)).toEqual({ other: now + 5000 });
    expect(skips.skippedUntil('other', now)).toBe(now + 5000);
  });
});
