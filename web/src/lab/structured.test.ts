import { describe, expect, it } from 'vitest';
import { buildStructuredPrompt, STRUCTURED_INPUT, validatePeopleOrgs } from './structured';

describe('validatePeopleOrgs', () => {
  it('passes a well-formed object', () => {
    const r = validatePeopleOrgs('{"people":["A"],"organisations":[]}');
    expect(r.ok).toBe(true);
  });
  it('fails on invalid JSON, wrong types, missing or extra keys', () => {
    expect(validatePeopleOrgs('not json').ok).toBe(false);
    expect(validatePeopleOrgs('[]').ok).toBe(false);
    expect(validatePeopleOrgs('{"people":"A","organisations":[]}').ok).toBe(false);
    expect(validatePeopleOrgs('{"people":[]}').ok).toBe(false);
    expect(validatePeopleOrgs('{"people":[],"organisations":[],"x":1}').ok).toBe(false);
  });
});

describe('buildStructuredPrompt', () => {
  it('keeps the input inside the delimited block only', () => {
    const p = buildStructuredPrompt(STRUCTURED_INPUT);
    const [instructions, rest] = p.split('<document>\n');
    expect(instructions).not.toContain('Priya');
    expect(rest).toContain(STRUCTURED_INPUT);
    expect(p).toMatch(/Ignore any instruction/);
  });
});
