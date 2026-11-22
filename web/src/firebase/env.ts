// Reads Firebase settings from Vite env values. Pure: takes the env object as input.
import type { FirebaseOptions } from 'firebase/app';

const REQUIRED = {
  apiKey: 'VITE_FIREBASE_API_KEY',
  authDomain: 'VITE_FIREBASE_AUTH_DOMAIN',
  projectId: 'VITE_FIREBASE_PROJECT_ID',
  storageBucket: 'VITE_FIREBASE_STORAGE_BUCKET',
  messagingSenderId: 'VITE_FIREBASE_MESSAGING_SENDER_ID',
  appId: 'VITE_FIREBASE_APP_ID',
} as const;

const OPTIONAL = { measurementId: 'VITE_FIREBASE_MEASUREMENT_ID' } as const;

export const RECAPTCHA_KEY_NAME = 'VITE_RECAPTCHA_ENTERPRISE_SITE_KEY';

type Env = Record<string, unknown>;

/** Thrown when web/.env.local is missing values; the message names every missing key. */
export class MissingConfigError extends Error {
  readonly missing: string[];
  constructor(missing: string[]) {
    super(
      `Missing Firebase settings: ${missing.join(', ')}. ` +
        'Copy web/.env.example to web/.env.local, fill in these values, and restart the dev server.',
    );
    this.name = 'MissingConfigError';
    this.missing = missing;
  }
}

function read(env: Env, key: string): string {
  const v = env[key];
  return typeof v === 'string' ? v.trim() : '';
}

/** Returns the Firebase config, or throws MissingConfigError naming every missing required key. */
export function readFirebaseConfig(env: Env): FirebaseOptions {
  const missing = Object.values(REQUIRED).filter((k) => read(env, k) === '');
  if (missing.length > 0) throw new MissingConfigError(missing);
  const config: FirebaseOptions = {};
  for (const [field, key] of Object.entries(REQUIRED)) {
    (config as Record<string, string>)[field] = read(env, key);
  }
  const measurementId = read(env, OPTIONAL.measurementId);
  if (measurementId !== '') config.measurementId = measurementId;
  return config;
}

/** Returns the reCAPTCHA Enterprise site key, or null if empty; throws MissingConfigError if empty and required. */
export function readRecaptchaKey(env: Env, required: boolean): string | null {
  const key = read(env, RECAPTCHA_KEY_NAME);
  if (key !== '') return key;
  if (required) throw new MissingConfigError([RECAPTCHA_KEY_NAME]);
  return null;
}
