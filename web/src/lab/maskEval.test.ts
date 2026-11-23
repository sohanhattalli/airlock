import { describe, expect, it } from 'vitest';
import { detect } from '../core/detectors';
import { buildEntityMap } from '../core/entityMap';
import { loadFixtures } from '../core/testing/fixtures';
import { scoreMasking, summaryTable, type EvalRow } from './maskEval';

const truth = {
  entities: [
    { value: 'Layla Haddad', type: 'PERSON' as const },
    { value: '12 Palm Road, Dubai', type: 'ADDRESS' as const },
    { value: 'a@example.com', type: 'EMAIL' as const },
    { value: '3 May 2027', type: 'DATE' as const },
  ],
  plantedIssues: [],
  missing: [],
};
const text =
  'Layla Haddad of 12 Palm Road, Dubai (a@example.com) signed on 3 May 2027 with Acme Widgets.';

describe('scoreMasking', () => {
  it('counts full, partial and missing masks, ignores DATE, and finds false positives', () => {
    const map = buildEntityMap(
      'd',
      text,
      detect(text),
      [
        { text: 'Layla Haddad', type: 'PERSON' },
        { text: 'Palm Road', type: 'ADDRESS' },
        { text: 'Acme Widgets', type: 'ORG' },
      ],
      'full',
    );
    const s = scoreMasking(text, truth, map);
    expect(s.total).toBe(3);
    expect(s.recalled).toBe(2);
    expect(s.missed).toEqual([{ value: '12 Palm Road, Dubai', type: 'ADDRESS', partial: true }]);
    expect(s.falsePositives).toEqual([{ value: 'Acme Widgets', type: 'ORG', source: 'model' }]);
    expect(s.perType.map((p) => p.type)).toEqual(['PERSON', 'ADDRESS', 'EMAIL']);
  });

  it('scores 100% when masked with the truth itself, on every fixture', () => {
    for (const f of loadFixtures()) {
      const map = buildEntityMap(
        f.name,
        f.text,
        [],
        f.truth.entities.map((e) => ({ text: e.value, type: e.type })),
        'full',
      );
      const s = scoreMasking(f.text, f.truth, map);
      expect(s.missed, f.name).toEqual([]);
      expect(s.recalled).toBe(s.total);
    }
  });

  it('builds a summary table with an overall row', () => {
    const map = buildEntityMap('d', text, [], [{ text: 'Layla Haddad', type: 'PERSON' }], 'basic');
    const row: EvalRow = {
      fixture: 'x',
      score: scoreMasking(text, truth, map),
      hallucinated: 1,
      chunkMs: [3000, 5000],
      totalMs: 8200,
      shieldLevel: 'basic',
      chunkErrors: 0,
    };
    const table = summaryTable([row, { ...row, fixture: 'y' }]);
    expect(table.split('\n')).toHaveLength(5);
    expect(table).toContain('| x | 33.3% (1/3) |');
    expect(table).toContain('| **All** | 33.3% (2/6) |');
  });
});
