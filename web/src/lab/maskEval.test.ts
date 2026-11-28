import { describe, expect, it } from 'vitest';
import { detect } from '../core/detectors';
import { buildEntityMap } from '../core/entityMap';
import { loadFixtures } from '../core/testing/fixtures';
import {
  classifyFalsePositive,
  detailReport,
  scoreMasking,
  sentenceAround,
  summaryTable,
  type EvalRow,
} from './maskEval';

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
      // Without the address detector, so the model's partial address is what gets scored.
      detect(text).filter((h) => h.type !== 'ADDRESS'),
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
    expect(s.missed).toEqual([
      {
        value: '12 Palm Road, Dubai',
        type: 'ADDRESS',
        partial: true,
        sentence: text,
        maskedSentence:
          '[PERSON_1] of 12 [ADDRESS_1], Dubai ([EMAIL_1]) signed on 3 May 2027 with [ORG_1].',
      },
    ]);
    expect(s.falsePositives).toEqual([
      {
        text: 'Acme Widgets',
        entityValue: 'Acme Widgets',
        type: 'ORG',
        source: 'model',
        verdict: 'review',
        reason: expect.stringMatching(/not in the truth file/),
      },
    ]);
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
      promptVersion: 'mask.v1',
      filtered: 0,
      score: scoreMasking(text, truth, map),
      hallucinated: 1,
      chunkMs: [3000, 5000],
      totalMs: 8200,
      shieldLevel: 'basic',
      chunkErrors: 0,
    };
    const table = summaryTable([row, { ...row, fixture: 'y' }]);
    expect(table.split('\n')).toHaveLength(5);
    expect(table).toContain('| x | mask.v1 | 33.3% (1/3) |');
    expect(table).toContain('| **All** | mask.v1 | 33.3% (2/6) |');
  });
});

describe('report helpers', () => {
  it('finds the sentence around a value', () => {
    const t = 'First sentence. The Agent is Cobalt Gate Lettings Ltd. acting for us. Last one.';
    const i = t.indexOf('Cobalt');
    expect(t.slice(...sentenceAround(t, i, i + 'Cobalt Gate Lettings Ltd.'.length))).toBe(
      'The Agent is Cobalt Gate Lettings Ltd. acting for us.',
    );
  });

  it('classifies false positives', () => {
    const truth = {
      entities: [
        { value: 'Layla Haddad', type: 'PERSON' as const },
        { value: 'Saffron Dunes LLC', type: 'ORG' as const },
      ],
      plantedIssues: [],
      missing: [],
    };
    expect(classifyFalsePositive('Landlord', 'Landlord', 'PERSON', truth)).toEqual({
      verdict: 'harmful',
      reason: 'role word',
    });
    expect(classifyFalsePositive('Dubai', 'Dubai', 'ADDRESS', truth)).toEqual({
      verdict: 'harmful',
      reason: 'place on its own',
    });
    expect(classifyFalsePositive('Ms. Haddad', 'Layla Haddad', 'PERSON', truth).verdict).toBe(
      'harmless',
    );
    expect(classifyFalsePositive('Saffron Dunes', 'Saffron Dunes', 'ORG', truth).verdict).toBe(
      'harmless',
    );
    expect(classifyFalsePositive('P2-118', 'P2-118', 'ID', truth).verdict).toBe('harmless');
    expect(classifyFalsePositive('Lighthouse Lane', 'Lighthouse Lane', 'ORG', truth).verdict).toBe(
      'review',
    );
  });

  it('writes a detail report with misses, grouped false positives, filtered and hallucinated spans', () => {
    const map = buildEntityMap(
      'd',
      text,
      [],
      [
        { text: 'Layla Haddad', type: 'PERSON' },
        { text: 'Acme Widgets', type: 'ORG' },
      ],
      'full',
    );
    const report = detailReport([
      {
        fixture: 'x',
        promptVersion: 'mask.v2',
        score: scoreMasking(text, truth, map),
        hallucinated: 1,
        filtered: 1,
        chunkMs: [1000],
        totalMs: 1000,
        shieldLevel: 'full',
        chunkErrors: 0,
        hallucinatedSpans: ['Omar'],
        filteredSpans: [{ text: 'Tenant', reason: 'role word' }],
        placeholderSpans: ['[ID_1], of 3 Bellfounder Close'],
        joined: [{ from: ['Office 305', '2 Falcon Way'], to: 'Office 305, 2 Falcon Way, Dubai' }],
      },
    ]);
    expect(report).toContain('## x (mask.v2)');
    expect(report).toContain('- **ADDRESS** "12 Palm Road, Dubai"');
    expect(report).toContain('  - Sentence: Layla Haddad of 12 Palm Road');
    expect(report).toContain('- ORG\n  - REVIEW: "Acme Widgets"');
    expect(report).toContain('- "Tenant": role word');
    expect(report).toContain('- "Omar"');
    expect(report).toContain('- "[ID_1], of 3 Bellfounder Close"');
    expect(report).toContain('- "Office 305" + "2 Falcon Way" → "Office 305, 2 Falcon Way, Dubai"');
  });
});
