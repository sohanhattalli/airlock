import { describe, expect, it } from 'vitest';
import { MissingConfigError, readFirebaseConfig, readRecaptchaKey } from './env';

const full = {
  VITE_FIREBASE_API_KEY: 'k',
  VITE_FIREBASE_AUTH_DOMAIN: 'd',
  VITE_FIREBASE_PROJECT_ID: 'p',
  VITE_FIREBASE_STORAGE_BUCKET: 'b',
  VITE_FIREBASE_MESSAGING_SENDER_ID: 's',
  VITE_FIREBASE_APP_ID: 'a',
};

describe('readFirebaseConfig', () => {
  it('maps env keys to Firebase options', () => {
    expect(readFirebaseConfig(full)).toEqual({
      apiKey: 'k',
      authDomain: 'd',
      projectId: 'p',
      storageBucket: 'b',
      messagingSenderId: 's',
      appId: 'a',
    });
  });

  it('includes measurementId only when set', () => {
    expect(readFirebaseConfig({ ...full, VITE_FIREBASE_MEASUREMENT_ID: 'G-1' }).measurementId).toBe(
      'G-1',
    );
  });

  it('names every missing or blank key', () => {
    try {
      readFirebaseConfig({ ...full, VITE_FIREBASE_API_KEY: ' ', VITE_FIREBASE_APP_ID: undefined });
      expect.fail('should throw');
    } catch (e) {
      expect(e).toBeInstanceOf(MissingConfigError);
      expect((e as MissingConfigError).missing).toEqual([
        'VITE_FIREBASE_API_KEY',
        'VITE_FIREBASE_APP_ID',
      ]);
      expect((e as Error).message).toContain('VITE_FIREBASE_API_KEY, VITE_FIREBASE_APP_ID');
    }
  });
});

describe('readRecaptchaKey', () => {
  it('throws a readable error when empty and required', () => {
    expect(() => readRecaptchaKey({}, true)).toThrow(/VITE_RECAPTCHA_ENTERPRISE_SITE_KEY/);
  });
  it('returns null when empty and optional, and the key when set', () => {
    expect(readRecaptchaKey({}, false)).toBeNull();
    expect(readRecaptchaKey({ VITE_RECAPTCHA_ENTERPRISE_SITE_KEY: 'abc' }, true)).toBe('abc');
  });
});
