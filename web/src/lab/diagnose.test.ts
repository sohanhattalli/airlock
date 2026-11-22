import { describe, expect, it } from 'vitest';
import { describeError } from './diagnose';

describe('describeError', () => {
  it('keeps name, code, message and extra properties', () => {
    const err = Object.assign(new Error('HTTP 403: App Check token invalid'), {
      name: 'FirebaseError',
      code: 'AI/fetch-error',
      customErrorData: { status: 403 },
    });
    const r = describeError(err, true);
    expect(r.name).toBe('FirebaseError');
    expect(r.code).toBe('AI/fetch-error');
    expect(r.message).toContain('App Check');
    expect(r.details).toContain('"status": 403');
    expect(r.likely).toContain('appCheck');
  });

  it('flags offline when the browser is offline', () => {
    expect(describeError(new Error('boom'), false).likely).toEqual(['offline']);
  });

  it('flags the on-device model', () => {
    expect(describeError(new Error('On-device model is unavailable'), true).likely).toContain(
      'onDevice',
    );
  });

  it('handles non-Error values', () => {
    const r = describeError('plain string', true);
    expect(r.name).toBe('string');
    expect(r.message).toBe('plain string');
  });
});
