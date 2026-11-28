import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { app } from './app';
import { readRecaptchaKey } from './env';
import { publicEnv } from './viteEnv';

// Production builds use reCAPTCHA Enterprise only. The debug token below is set inside an
// import.meta.env.DEV branch, which Vite removes from production builds; scripts/check-build.mjs
// fails the build if the token, its env name or an assignment to the debug global survives.

// Every other Firebase module imports this file first, so App Check is initialised before any
// AI, Auth, Firestore or Remote Config call.
if (import.meta.env.DEV) {
  // Development only: the SDK prints a debug token to the browser console. Register it in the
  // Firebase console under Security > App Check > Apps > (overflow menu) > Manage debug tokens.
  // Never commit a token string here (AGENTS.md R5).
  // A token registered for this project can be supplied in web/.env.local
  // (VITE_FIREBASE_APPCHECK_DEBUG_TOKEN), so automated test browsers pass App Check too.
  const registered = import.meta.env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN as string | undefined;
  self.FIREBASE_APPCHECK_DEBUG_TOKEN =
    registered && registered.trim() !== '' ? registered.trim() : true;
}

// The site key is required in production. In development it may be empty: in debug mode the SDK
// gets every token, including limited-use tokens, from the debug-token exchange, not from reCAPTCHA.
const siteKey = readRecaptchaKey(publicEnv, !import.meta.env.DEV);

/** True when a reCAPTCHA Enterprise site key is configured. */
export const recaptchaKeyConfigured = siteKey !== null;

/** The App Check instance, using reCAPTCHA Enterprise with token auto-refresh. */
export const appCheck = initializeAppCheck(app, {
  provider: new ReCaptchaEnterpriseProvider(siteKey ?? 'development-without-site-key'),
  isTokenAutoRefreshEnabled: true,
});
