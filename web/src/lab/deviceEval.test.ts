import { describe, expect, it } from 'vitest';
import { fakeGateway, ON_DEVICE, type Responder } from '../core/testing/fakeGateway';
import { loadFixtures, type Fixture } from '../core/testing/fixtures';
import {
  fullShieldOnce,
  summariseFullShield,
  timedPipeline,
  type FullShieldRun,
} from './deviceEval';

const fixtures = loadFixtures();
const fixture = (name: string) => fixtures.find((f) => f.name === name)!;
const block = (prompt: string, label: string) =>
  new RegExp(`${label}:\\n<<<\\n([\\s\\S]*?)\\n>>>`).exec(prompt)?.[1] ?? '';

/** On-device stand-in: finds every truth value except `miss`; the name check says yes to persons. */
function device(f: Fixture, miss: string[]): Responder {
  const persons = new Set(f.truth.entities.filter((e) => e.type === 'PERSON').map((e) => e.value));
  return (prompt, kind) => {
    if (kind === 'mask') {
      const chunk = /<<<\n([\s\S]*?)\n>>>/.exec(prompt)?.[1] ?? '';
      const entities = f.truth.entities
        .filter(
          (e) =>
            ['PERSON', 'ORG', 'ADDRESS', 'ID'].includes(e.type) &&
            !miss.includes(e.value) &&
            chunk.includes(e.value),
        )
        .map((e) => ({ text: e.value, type: e.type }));
      return { text: JSON.stringify({ entities }), source: ON_DEVICE };
    }
    if (kind === 'nameCheck')
      return {
        text: JSON.stringify({
          answer: persons.has(block(prompt, 'Candidate')) ? 'yes' : 'no',
        }),
        source: ON_DEVICE,
      };
    if (kind === 'quickRead')
      return {
        text: JSON.stringify({
          docType: 'Agreement',
          parties: [],
          keyDates: [],
          money: [],
          obligations: [],
          watchOuts: [],
        }),
        source: ON_DEVICE,
      };
    if (kind === 'liteReview') return { text: '{"flags":[]}', source: ON_DEVICE };
    return new Error(`unexpected ${kind}`);
  };
}

let clock = 0;
const now = () => (clock += 10);

describe('Full shield harness', () => {
  it('credits a name only the safety net caught, and organisations only the detector caught', async () => {
    const f = fixture('stress/injection-plain');
    const fake = fakeGateway(device(f, ['Helen Achterberg']));
    const row = await fullShieldOnce(f, 'sample', 1, fake.gateway, fake.ledger, 2500, now);
    expect(row.shieldLevel).toBe('full');
    expect(row.netAdded).toContain('Helen Achterberg');
    expect(row.netConfirmed).toContainEqual({ text: 'Helen Achterberg', truePerson: true });
    expect(row.nameChecks).toBeGreaterThan(0);
    expect(row.recalled).toBe(row.total);
    // Detector organisations are masked before the model sees the chunk, so they count as added.
    const detectorOrgs = f.truth.entities.filter((e) => e.type === 'ORG').map((e) => e.value);
    for (const v of row.orgDetectorAdded) expect(detectorOrgs).toContain(v);
  });

  it('reports spread and values that are recalled in some runs only', () => {
    const base: Omit<FullShieldRun, 'run' | 'recalled' | 'missed'> = {
      fixture: 'a',
      set: 'sample',
      shieldLevel: 'full',
      total: 10,
      perType: [],
      falsePositives: [],
      netConfirmed: [],
      netPossible: [],
      netAdded: [],
      orgDetectorAdded: [],
      chunkMs: [100],
      chunkErrors: 0,
      nameChecks: 0,
      totalMs: 100,
    };
    const miss = { type: 'PERSON' as const, value: 'Sunita Mehra', partial: false };
    const g = summariseFullShield(
      [
        { ...base, run: 1, recalled: 10, missed: [] },
        { ...base, run: 2, recalled: 9, missed: [miss] },
        { ...base, run: 3, recalled: 10, missed: [] },
      ],
      3,
    );
    expect(g.overall).toMatchObject({ total: 30, recalled: 29, perRunPct: [100, 90, 100] });
    expect(g.stability.perFixture).toEqual([
      { fixture: 'a', recallPct: [100, 90, 100], spreadPts: 10 },
    ]);
    expect(g.stability.flakyValues).toEqual([
      { fixture: 'a', type: 'PERSON', value: 'Sunita Mehra', recalledIn: 2 },
    ]);
    expect(g.basicFallbacks).toBe(0);
  });
});

describe('pipeline timing harness', () => {
  const config = { chunkChars: () => 2500, maxDocChars: () => 60000, promptVersion: () => 'v1' };

  it('offline: quick read on the device, the lite review runs, nothing reaches the cloud', async () => {
    const f = fixture('tenancy-dubai');
    const fake = fakeGateway(device(f, []));
    const r = await timedPipeline({
      fixture: f,
      scenario: 'offline',
      gateway: fake.gateway,
      ledger: fake.ledger,
      config,
      online: () => false,
      reviewDelayMs: 0,
      review: true,
      now,
      sleep: async () => {},
    });
    expect(r.error).toBeUndefined();
    expect(r.quickReadRoutes.length).toBeGreaterThan(0);
    expect(r.quickReadRoutes.every((x) => x === 'ON_DEVICE')).toBe(true);
    expect(r.review).toMatchObject({ lite: true, route: 'ON_DEVICE' });
    expect(r.review?.liteReason).toBeTruthy();
    expect(r.cloudCalls).toBe(0);
    expect(r.steps.map((s) => s.step)).toEqual(
      expect.arrayContaining(['mask', 'quickRead', 'liteReview']),
    );
  });

  it('records the wait after continue and how much of the quick read was ready', async () => {
    const f = fixture('employment-offer');
    const fake = fakeGateway(device(f, []), { cloudEnabled: () => false });
    const r = await timedPipeline({
      fixture: f,
      scenario: 'continue at once',
      gateway: fake.gateway,
      ledger: fake.ledger,
      config,
      online: () => true,
      reviewDelayMs: 0,
      review: false,
      now,
      sleep: async () => {},
    });
    expect(r.error).toBeUndefined();
    expect(r.waitAfterContinueMs).toBeGreaterThan(0);
    expect(r.quickDoneAtConfirm.total).toBeGreaterThan(0);
    expect(r.review).toBeNull();
    expect(r.cloudCalls).toBe(0);
  });
});
