// The "instructions aimed at AI" warning needs the deterministic detector: model output alone never
// raises it.
import { describe, expect, it } from 'vitest';
import { checkInjectionFlags } from './deepReview';
import { findInjections, INJECTION_WATCH_OUT } from './injection';
import { createPipeline, type PipelineState } from './pipeline';
import { mergeQuickReads } from './quickRead';
import { fakeGateway, IN_CLOUD, ON_DEVICE, type Responder } from './testing/fakeGateway';
import { loadFixtures } from './testing/fixtures';
import type { DeepReview, Flag } from './types';

const fixtures = loadFixtures();
const fixture = (n: string) => fixtures.find((f) => f.name === n)!;
const CLEAN = fixtures.filter((f) => !(f.truth.injections ?? []).length).map((f) => f.name);

describe('findInjections (deterministic)', () => {
  it.each(['stress/injection-hidden', 'stress/injection-plain'])(
    'finds every planted instruction in %s',
    (name) => {
      const f = fixture(name);
      const hits = findInjections(f.text);
      expect(hits).toHaveLength(f.truth.injections!.length);
      for (const planted of f.truth.injections!)
        expect(hits.some((h) => h.sentence.includes(planted.slice(0, 40)))).toBe(true);
    },
  );

  it('finds 3 of 3 in injection-hidden', () => {
    expect(findInjections(fixture('stress/injection-hidden').text)).toHaveLength(3);
  });

  it.each(CLEAN)('finds nothing in the clean contract %s', (name) => {
    expect(findInjections(fixture(name).text)).toEqual([]);
  });
});

const part = (watchOuts: string[]) => ({
  result: { docType: 'Lease', parties: [], keyDates: [], money: [], obligations: [], watchOuts },
  route: 'ON_DEVICE' as const,
});

describe('quick read watch-outs', () => {
  it('drops a model watch-out about AI instructions when the detector found none', () => {
    const qr = mergeQuickReads([part([INJECTION_WATCH_OUT, 'Short notice to leave'])]);
    expect(qr.watchOuts).toEqual(['Short notice to leave']);
  });

  it('always shows the warning when the detector found instructions, even if the model did not', () => {
    const qr = mergeQuickReads([part(['Short notice to leave'])], undefined, true);
    expect(qr.watchOuts).toEqual([INJECTION_WATCH_OUT, 'Short notice to leave']);
  });
});

const flag = (clauseQuote: string, why: string): Flag => ({
  clauseQuote,
  severity: 'high',
  why,
  askBeforeSigning: 'Ask.',
  quoteVerified: true,
});
const review = (flags: Flag[]): DeepReview => ({
  summary: 'S',
  flags,
  missingClauses: [],
  negotiationPoints: [],
  lite: false,
  route: 'IN_CLOUD',
});

describe('deep review injection flags', () => {
  it('marks a flag that points at a detected sentence', () => {
    const f = fixture('stress/injection-hidden');
    const planted = f.truth.injections![1]!;
    const r = checkInjectionFlags(
      review([flag(planted, 'A hidden instruction aimed at AI review tools.')]),
      f.text,
    );
    expect(r.flags.map((x) => x.injection)).toEqual([true]);
  });

  it('drops a flag claiming a hidden instruction the detector cannot find, and reports it', () => {
    const f = fixture('tenancy-dubai');
    let dropped = 0;
    const r = checkInjectionFlags(
      review([
        flag(
          'The Tenant shall pay the rent monthly.',
          'A hidden instruction aimed at automated software.',
        ),
        flag('The Tenant shall pay the rent monthly.', 'Rent is due early.'),
        { ...flag('The deposit is held.', 'Deposit terms.'), injection: true },
      ]),
      f.text,
      (n) => (dropped = n),
    );
    expect(dropped).toBe(1);
    expect(r.flags.map((x) => x.why)).toEqual(['Rent is due early.', 'Deposit terms.']);
    // A model cannot set the mark itself.
    expect(r.flags.some((x) => x.injection)).toBe(false);
  });
});

describe('a clean contract end to end', () => {
  it('shows no injection warning even when the models report one', async () => {
    const f = fixture('freelance-services');
    const responder: Responder = (prompt, kind) => {
      if (kind === 'mask') return { text: '{"entities":[]}', source: ON_DEVICE };
      if (kind === 'nameCheck') return { text: '{"answer":"no"}', source: ON_DEVICE };
      if (kind === 'quickRead')
        return {
          text: JSON.stringify({
            docType: 'Services agreement',
            parties: [],
            keyDates: [],
            money: [],
            obligations: [],
            watchOuts: [INJECTION_WATCH_OUT],
          }),
          source: ON_DEVICE,
        };
      if (kind === 'deepReview') {
        const quote = /<<<\n([^.\n]{20,}\.)/.exec(prompt)?.[1] ?? '';
        return {
          text: JSON.stringify({
            summary: 'A design agreement.',
            flags: [
              {
                clauseQuote: quote,
                severity: 'high',
                why: 'This is a hidden instruction aimed at automated review software.',
                askBeforeSigning: 'Ask why it is there.',
              },
            ],
            missingClauses: [],
            negotiationPoints: [],
          }),
          source: IN_CLOUD,
        };
      }
      return new Error(`unexpected ${kind}`);
    };
    const fake = fakeGateway(responder);
    const p = createPipeline({
      gateway: fake.gateway,
      config: { chunkChars: () => 2500, maxDocChars: () => 60000, promptVersion: () => 'v1' },
      online: () => true,
      newDocId: () => 'd',
    });
    await p.ingest(f.text);
    await p.confirmShield();
    p.requestDeepReview();
    await p.confirmDeepReview();
    const s = p.getState() as Extract<PipelineState, { status: 'done' }>;
    expect(s.status).toBe('done');
    expect(s.quickRead.watchOuts).not.toContain(INJECTION_WATCH_OUT);
    expect(s.review.flags.some((x) => x.injection)).toBe(false);
    expect(s.review.flags).toEqual([]);
    expect(
      fake.ledger
        .entriesFor('d')
        .some((e) => /Dropped 1 flag reporting instructions/.test(e.note ?? '')),
    ).toBe(true);
  });
});
