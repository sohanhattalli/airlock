// docs/EVAL.md's tables and the landing page numbers are generated from docs/proof.json, so they
// cannot drift: this fails if EVAL.md is stale or the landing page shows a number EVAL.md lacks.
import { describe, expect, it } from 'vitest';
import evalMd from '../../../docs/EVAL.md?raw';
import proofFile from '../../../docs/proof.json';
import { headlines, type ProofLike } from '../content/headlines';
import { measured, measuredFrom } from '../content/measured';
import { BEGIN, END, updatedEvalDoc } from './evalDoc';

const proof = proofFile as unknown as ProofLike;

describe('docs/EVAL.md', () => {
  it('matches a fresh render of docs/proof.json (run npm run eval:doc if not)', async () => {
    expect(evalMd).toContain(BEGIN);
    expect(evalMd).toContain(END);
    expect(await updatedEvalDoc(evalMd, proof)).toBe(evalMd);
  });

  it('contains every number the landing page shows', () => {
    const block = evalMd.slice(evalMd.indexOf(BEGIN), evalMd.indexOf(END));
    for (const p of measured.proof) {
      expect(block).toContain(`${p.value.toFixed(p.decimals)}${p.suffix}`);
      expect(block).toContain(p.detail);
    }
    for (const r of measured.results) {
      expect(block).toContain(r.value);
      expect(block).toContain(r.detail);
    }
  });

  it('never carries the old hand-typed lab figures', () => {
    expect(evalMd).not.toMatch(/Measured on Nov 24|24 to 26 Nov|Lab results, 24/);
  });
});

describe('landing page numbers', () => {
  it('show nothing for a run that is absent, never an older number', () => {
    const empty = measuredFrom({ sections: {} });
    expect(empty.proof).toEqual([]);
    expect(empty.results).toEqual([]);
    expect(empty.label).toBe('');
  });

  it('use the Full shield run for the proof strip once it exists, pooled over both sets', () => {
    const group = (recalled: number, harmful = 0) => ({
      fixtures: 2,
      runs: 3,
      overall: { total: 100, recalled },
      perCategory: [
        { type: 'ADDRESS', total: 10, recalled: 10 },
        { type: 'ID', total: 10, recalled: 9 },
      ],
      falsePositives: { harmful },
    });
    const meta = { ranAt: '2026-11-29T10:00:00.000Z', gitCommit: 'abc', fixtureCount: 4 };
    const h = headlines({
      sections: {
        fullShieldMasking: {
          meta,
          results: {
            sample: group(98),
            clean: group(99),
            environment: { machine: 'Test Mac' },
            timing: { medianChunkMs: 18_400 },
          },
        },
        basicShieldMaskingClean: {
          meta,
          results: { overall: { total: 10, recalled: 9 } },
        },
      },
    });
    expect(h.proof.map((p) => [p.id, p.value])).toEqual([
      ['recall', 98.5],
      ['address-id', 95],
    ]);
    expect(h.results.map((r) => [r.id, r.value])).toEqual([
      ['recall', '98.5%'],
      ['mask-time', '18 s'],
    ]);
    expect(h.machine).toBe('Test Mac');
    expect(h.dates).toEqual(['2026-11-29']);
  });
});
