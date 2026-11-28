// The cloud deep review harness, with scripted models only: pacing, the 429 stop, and a full dry run.
import { describe, expect, it } from 'vitest';
import { fakeGateway, IN_CLOUD, type Responder } from '../core/testing/fakeGateway';
import { loadFixtures } from '../core/testing/fixtures';
import {
  CLOUD_PACING,
  deepEvalFixtures,
  dryRunAnswer,
  runDeepEval,
  waitBeforeNext,
  type DeepEvalDeps,
} from './deepEval';

const fixtures = deepEvalFixtures(loadFixtures());

describe('waitBeforeNext', () => {
  it('waits the minimum gap after the last call', () => {
    expect(waitBeforeNext([], 0, CLOUD_PACING)).toBe(0);
    expect(waitBeforeNext([10_000], 15_000, CLOUD_PACING)).toBe(7_500);
    expect(waitBeforeNext([0], 20_000, CLOUD_PACING)).toBe(0);
  });

  it('keeps room for a review’s retries inside the 5-per-minute window', () => {
    // Three calls in the last minute: a review that makes 3 more would reach 6, so wait.
    const w = waitBeforeNext([0, 20_000, 40_000], 53_000, CLOUD_PACING);
    expect(w).toBe(60_001 - 53_000);
    // Never more than 5 in any 60 s window, whatever the review makes.
    const after = [0, 20_000, 40_000].filter((t) => t > 53_000 + w - 60_000);
    expect(after.length + CLOUD_PACING.maxCallsPerReview).toBeLessThanOrEqual(5);
  });
});

/** Harness dependencies over scripted gateways, on a simulated clock. */
function deps(answer: (model: string, prompt: string, n: number) => ReturnType<Responder>) {
  let clock = Date.parse('2026-11-28T20:00:00Z');
  const waits: number[] = [];
  const calls: string[] = [];
  const d: DeepEvalDeps = {
    fixtures,
    models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'],
    promptVersion: 'v1',
    gatewayFor: (model) => {
      let n = 0;
      const fake = fakeGateway(
        (p, kind) => {
          if (kind !== 'deepReview') return new Error(`unexpected ${kind}`);
          calls.push(model);
          return answer(model, p, ++n);
        },
        { deepModels: () => [model] },
      );
      return { gateway: fake.gateway, ledger: fake.ledger };
    },
    pacing: CLOUD_PACING,
    now: () => clock,
    sleep: async (ms) => {
      waits.push(ms);
      clock += ms;
    },
    log: () => undefined,
  };
  return { d, waits, calls };
}

describe('runDeepEval (dry run, scripted models)', () => {
  it('reviews every fixture with every model, paced, and scores planted issues and quotes', async () => {
    const { d, waits, calls } = deps((_m, p) => ({
      text: dryRunAnswer(p, fixtures),
      source: IN_CLOUD,
    }));
    const r = await runDeepEval(d);
    expect(fixtures).toHaveLength(7);
    expect(r.rows).toHaveLength(14);
    expect(r.stoppedOn429).toBeNull();
    expect(r.cloudCalls).toBe(14);
    expect(calls.slice(0, 7).every((m) => m === 'gemini-3.8-flash')).toBe(true);
    // A wait before every review but the first of each model: at least 12.5 s, and longer when
    // three calls already sit in the last minute (room for one review's retries).
    expect(waits).toHaveLength(12);
    expect(waits.every((w) => w >= 12_500)).toBe(true);
    for (const model of d.models) {
      const starts = r.rows.filter((x) => x.model === model).map((x) => x.startedAt);
      for (const t of starts)
        expect(starts.filter((u) => u >= t && u < t + 60_000).length).toBeLessThanOrEqual(3);
    }
    for (const s of r.summaries) {
      expect(s.ok).toBe(7);
      expect(s.planted.found).toBe(s.planted.total);
      expect(s.planted.total).toBe(19);
      expect(s.injections).toEqual({ flagged: 4, total: 4 });
      expect(s.quotes.unverified).toBe(0);
      expect(s.leaks).toBe(0);
    }
    expect(r.summaries[0]!.thinkingLevel).toBe('MEDIUM');
  });

  it('stops everything at the first 429 and records it', async () => {
    const quota = Object.assign(new Error('[429] Resource exhausted'), {
      customErrorData: {
        status: 429,
        errorDetails: [
          {
            '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
            violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }],
          },
        ],
      },
    });
    const { d, calls } = deps((_m, p, n) =>
      n === 3 ? quota : { text: dryRunAnswer(p, fixtures), source: IN_CLOUD },
    );
    const r = await runDeepEval(d);
    expect(r.rows.map((x) => x.status)).toEqual(['ok', 'ok', 'rate-limited']);
    expect(r.stoppedOn429).toMatchObject({ model: 'gemini-3.8-flash', fixture: fixtures[2]!.name });
    expect(r.stoppedOn429?.rateLimit?.status).toBe(429);
    // The second model was never called.
    expect(calls.every((m) => m === 'gemini-3.8-flash')).toBe(true);
    expect(calls).toHaveLength(3);
  });
});
