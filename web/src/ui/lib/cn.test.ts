import { describe, expect, it } from 'vitest';
import { cn } from './cn';

describe('cn', () => {
  it('keeps a custom size and a colour together', () => {
    expect(cn('text-caption', 'text-on-accent')).toBe('text-caption text-on-accent');
  });
  it('lets the later size win', () => {
    expect(cn('text-caption', 'text-body')).toBe('text-body');
    expect(cn('rounded-control', 'rounded-card')).toBe('rounded-card');
  });
});
