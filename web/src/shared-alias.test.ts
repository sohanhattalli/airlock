import { describe, expect, it } from 'vitest';
import dubai from '@shared/fixtures/tenancy-dubai.txt?raw';

describe('@shared alias', () => {
  it('resolves files under /shared from web code', () => {
    expect(dubai).toContain('RESIDENTIAL TENANCY AGREEMENT');
  });
});
