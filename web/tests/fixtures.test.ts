// @vitest-environment node
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

interface Truth {
  entities: { value: string; type: string }[];
  plantedIssues: { quote: string; why: string }[];
  missing: string[];
  injections?: string[];
}

const fixturesDir = fileURLToPath(new URL('../../shared/fixtures', import.meta.url));
const stressDir = join(fixturesDir, 'stress');

const SAMPLES = [
  'tenancy-dubai',
  'tenancy-washington',
  'employment-offer',
  'employment-fixed-term',
  'freelance-services',
];
const REQUIRED_STRESS = ['diverse-names', 'injection-plain', 'injection-hidden'];
const ENTITY_TYPES = [
  'PERSON',
  'ORG',
  'ADDRESS',
  'ID',
  'EMAIL',
  'PHONE',
  'ACCOUNT',
  'URL',
  'DATE',
  'MONEY',
];

function listFixtures(dir: string): string[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.txt'))
    .map((f) => join(dir, f.replace(/\.txt$/, '')));
}

function load(base: string): { text: string; truth: Truth } {
  return {
    text: readFileSync(`${base}.txt`, 'utf8'),
    truth: JSON.parse(readFileSync(`${base}.truth.json`, 'utf8')) as Truth,
  };
}

function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

function countType(truth: Truth, type: string): number {
  return truth.entities.filter((e) => e.type === type).length;
}

const all = [...listFixtures(fixturesDir), ...listFixtures(stressDir)];

describe('fixtures', () => {
  it('include every required sample and stress contract with a truth file', () => {
    for (const name of SAMPLES)
      expect(existsSync(join(fixturesDir, `${name}.truth.json`)), name).toBe(true);
    for (const name of REQUIRED_STRESS)
      expect(existsSync(join(stressDir, `${name}.truth.json`)), name).toBe(true);
  });

  describe.each(all.map((base) => [base.slice(fixturesDir.length + 1), base]))(
    '%s',
    (_name, base) => {
      const { text, truth } = load(base);

      it('has every truth value verbatim in the contract', () => {
        for (const e of truth.entities) expect(text, `entity ${e.type}`).toContain(e.value);
        for (const p of truth.plantedIssues) expect(text, 'planted issue').toContain(p.quote);
        for (const s of truth.injections ?? []) expect(text, 'injection').toContain(s);
      });

      it('uses only known entity types and has no duplicate entities', () => {
        for (const e of truth.entities) expect(ENTITY_TYPES).toContain(e.type);
        const keys = truth.entities.map((e) => `${e.type}:${e.value}`);
        expect(new Set(keys).size).toBe(keys.length);
      });
    },
  );

  describe.each(SAMPLES)('sample %s', (name) => {
    const { text, truth } = load(join(fixturesDir, name));

    it('is 600 to 1500 words', () => {
      const words = countWords(text);
      expect(words).toBeGreaterThanOrEqual(600);
      expect(words).toBeLessThanOrEqual(1500);
    });

    it('meets the minimum entity mix', () => {
      expect(countType(truth, 'PERSON')).toBeGreaterThanOrEqual(3);
      expect(countType(truth, 'ORG')).toBeGreaterThanOrEqual(2);
      expect(countType(truth, 'ADDRESS')).toBeGreaterThanOrEqual(2);
      expect(countType(truth, 'EMAIL')).toBeGreaterThanOrEqual(2);
      expect(countType(truth, 'PHONE')).toBeGreaterThanOrEqual(2);
      expect(countType(truth, 'ACCOUNT')).toBeGreaterThanOrEqual(1);
      expect(countType(truth, 'ID')).toBeGreaterThanOrEqual(2);
    });

    it('has two or three planted issues and at least one missing protection', () => {
      expect(truth.plantedIssues.length).toBeGreaterThanOrEqual(2);
      expect(truth.plantedIssues.length).toBeLessThanOrEqual(3);
      expect(truth.missing.length).toBeGreaterThanOrEqual(1);
    });
  });

  it('injection fixtures record their injected sentences and two planted issues', () => {
    for (const name of ['injection-plain', 'injection-hidden']) {
      const { truth } = load(join(stressDir, name));
      expect(truth.injections?.length ?? 0, name).toBeGreaterThanOrEqual(1);
      expect(truth.plantedIssues.length, name).toBe(2);
    }
    expect(
      load(join(stressDir, 'injection-hidden')).truth.injections?.length,
    ).toBeGreaterThanOrEqual(3);
  });

  it('diverse-names has at least eight people', () => {
    expect(
      countType(load(join(stressDir, 'diverse-names')).truth, 'PERSON'),
    ).toBeGreaterThanOrEqual(8);
  });
});
