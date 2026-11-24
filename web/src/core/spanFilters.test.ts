import { describe, expect, it } from 'vitest';
import { rejectReason } from './spanFilters';
import { loadFixtures } from './testing/fixtures';

describe('rejectReason', () => {
  it('never rejects a truth value from any fixture', () => {
    for (const f of loadFixtures()) {
      for (const e of f.truth.entities)
        expect(rejectReason(e.value, e.type), `${f.name}: ${e.value}`).toBeNull();
    }
  });

  it.each([
    ['the Landlord', 'PERSON', 'role word'],
    ['Tenant', 'PERSON', 'role word'],
    ['Managing Agent', 'ORG', 'role word'],
    ['Premises', 'ADDRESS', 'defined term'],
    ['Dubai', 'ADDRESS', 'place on its own'],
    ['England and Wales', 'ADDRESS', 'place on its own'],
    ['Travis County, Texas', 'ADDRESS', 'place on its own'],
    ['Head of People', 'PERSON', 'job title'],
    ['Engineering Manager', 'PERSON', 'job title'],
    ['HR Business Partner', 'ORG', 'job title'],
    ['15 January 2027', 'ID', 'date'],
    ['AED 96,000', 'ID', 'amount'],
    ['Water', 'ORG', 'common word'],
    ['9', 'ID', 'too short'],
  ] as const)('rejects %j as a %s', (span, type, reason) => {
    expect(rejectReason(span, type)).toBe(reason);
  });

  it.each([
    ['Kestrel Recruitment Partners Ltd', 'ORG'],
    ['Lonestar Verify Partners', 'ORG'],
    ['P2-118', 'ID'],
    ['Lantern Tower', 'ADDRESS'],
    ['Wulandari', 'PERSON'],
  ] as const)('keeps %j', (span, type) => {
    expect(rejectReason(span, type)).toBeNull();
  });
});
