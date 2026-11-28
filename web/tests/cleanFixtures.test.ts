// @vitest-environment node
// The clean-contract set: realistic, fictional, no hidden instructions, truth files complete.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const dir = fileURLToPath(new URL('../../shared/fixtures/clean', import.meta.url));
const names = readdirSync(dir)
  .filter((f) => f.endsWith('.txt'))
  .map((f) => f.replace(/\.txt$/, ''));

describe('clean contracts', () => {
  it('has at least 10 contracts of varied length and kind', () => {
    expect(names.length).toBeGreaterThanOrEqual(10);
    const lengths = names.map((n) => readFileSync(join(dir, `${n}.txt`), 'utf8').length);
    expect(Math.max(...lengths) / Math.min(...lengths)).toBeGreaterThan(3);
    for (const kind of ['services', 'employment', 'nda', 'lease', 'freelance', 'supplier'])
      expect(
        names.some((n) => n.startsWith(kind)),
        kind,
      ).toBe(true);
  });

  it.each(names)('%s: fictional, no hidden instructions, every truth value in the text', (n) => {
    const text = readFileSync(join(dir, `${n}.txt`), 'utf8');
    const truth = JSON.parse(readFileSync(join(dir, `${n}.truth.json`), 'utf8')) as {
      entities: { value: string; type: string }[];
      plantedIssues: unknown[];
      injections: unknown[];
    };
    expect(text.startsWith('FICTIONAL SAMPLE CONTRACT.')).toBe(true);
    expect(truth.injections).toEqual([]);
    expect(truth.plantedIssues).toEqual([]);
    for (const e of truth.entities) expect(text, e.value).toContain(e.value);
    // Contact details use reserved fictional forms.
    for (const e of truth.entities.filter((x) => x.type === 'EMAIL'))
      expect(e.value).toMatch(/\.example$/);
  });

  it('covers UAE, UK, US and Indian parties', () => {
    const all = names.map((n) => readFileSync(join(dir, `${n}.txt`), 'utf8')).join('\n');
    for (const place of ['United Arab Emirates', 'London', 'NY', 'India'])
      expect(all).toContain(place);
  });
});
