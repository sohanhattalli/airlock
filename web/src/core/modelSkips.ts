// Remembers deep models that hit their per-day quota, so they are not called again until reset.
// Pure apart from the injected storage.
import type { RateLimitInfo } from './gateway';

export interface ModelSkips {
  /** Epoch ms until which the model is skipped, or null if it may be called. */
  skippedUntil(model: string, nowMs: number): number | null;
  skip(model: string, untilMs: number): void;
}

/** In memory only (tests, or when storage is unavailable). */
export function memorySkips(): ModelSkips {
  const until = new Map<string, number>();
  return {
    skippedUntil: (model, nowMs) => {
      const t = until.get(model);
      return t !== undefined && t > nowMs ? t : null;
    },
    skip: (model, untilMs) => void until.set(model, untilMs),
  };
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * Persists skips in localStorage (per browser), so a reload does not call an exhausted model
 * again. Any storage failure falls back to memory for that call; nothing throws.
 */
export function storageSkips(
  storage: StorageLike | null,
  key = 'airlock.deepModelSkips',
): ModelSkips {
  const memory = memorySkips();
  const read = (): Record<string, number> => {
    try {
      const raw = storage?.getItem(key);
      return raw ? (JSON.parse(raw) as Record<string, number>) : {};
    } catch {
      return {};
    }
  };
  // Expired entries are dropped whenever the list is read, so a stale skip never lingers.
  const prune = (all: Record<string, number>, nowMs: number) => {
    const live = Object.fromEntries(
      Object.entries(all).filter(([, t]) => typeof t === 'number' && t > nowMs),
    );
    if (Object.keys(live).length !== Object.keys(all).length) {
      try {
        storage?.setItem(key, JSON.stringify(live));
      } catch {
        // Ignored: expired entries are skipped by the check below anyway.
      }
    }
    return live;
  };
  return {
    skippedUntil: (model, nowMs) => {
      const t = prune(read(), nowMs)[model];
      return typeof t === 'number' && t > nowMs ? t : memory.skippedUntil(model, nowMs);
    },
    skip: (model, untilMs) => {
      memory.skip(model, untilMs);
      try {
        storage?.setItem(key, JSON.stringify({ ...read(), [model]: untilMs }));
      } catch {
        // Private windows can refuse storage; the in-memory skip still applies for this session.
      }
    },
  };
}

/** True when the 429 names a per-day quota (for example GenerateRequestsPerDayPerProjectPerModel). */
export function isPerDay(info: RateLimitInfo): boolean {
  return /PerDay/i.test(info.quota ?? '');
}

function pacificOffsetMs(utcMs: number): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(new Date(utcMs))
      .map((p) => [p.type, Number(p.value)]),
  );
  const n = (k: string) => parts[k] ?? 0;
  const wall = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'));
  return wall - utcMs;
}

/** The next midnight in Pacific time, when per-day quotas reset (Gemini API rate-limit docs). */
export function nextPacificMidnight(nowMs: number): number {
  const wall = new Date(nowMs + pacificOffsetMs(nowMs));
  const midnightWall = Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate() + 1);
  return midnightWall - pacificOffsetMs(midnightWall);
}

/**
 * When a per-day quota resets: the next Pacific midnight, or sooner if the server's retryDelay
 * ("68400s") says so. Never later than that midnight, so a skip cannot outlive the real reset.
 */
export function dailyResetAt(info: RateLimitInfo, nowMs: number): number {
  const midnight = nextPacificMidnight(nowMs);
  const s = /^(\d+(?:\.\d+)?)s$/.exec(info.retryAfter ?? '');
  return s ? Math.min(nowMs + Math.round(Number(s[1]) * 1000), midnight) : midnight;
}
