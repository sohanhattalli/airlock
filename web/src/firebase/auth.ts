import './appCheck';
import {
  browserLocalPersistence,
  indexedDBLocalPersistence,
  initializeAuth,
  signInAnonymously,
  signOut,
} from 'firebase/auth';
import { app } from './app';

/**
 * The Auth instance. Anonymous sign-in only (docs/SPEC.md section 8), so no popup or redirect
 * resolver is installed: the SDK never loads its auth iframe or Google's API loader, and the
 * Content-Security-Policy needs neither.
 */
export const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence],
});

let signingIn: Promise<string> | null = null;

/** Resolves with the signed-in uid, signing in anonymously first if needed (one sign-in at a time). */
export function currentUid(): Promise<string> {
  signingIn ??= (async () => {
    await auth.authStateReady();
    if (auth.currentUser) return auth.currentUser.uid;
    return (await signInAnonymously(auth)).user.uid;
  })().finally(() => {
    signingIn = null;
  });
  return signingIn;
}

/** Signs the anonymous user out and a new anonymous user in; resolves with the new uid. */
export async function resetAnonymousUser(): Promise<string> {
  await signOut(auth);
  return currentUid();
}

/** The uid at start-up (for the /lab environment panel); rejects if sign-in fails. */
export const uidReady: Promise<string> = currentUid();

// Report sign-in failures in the console as well as to anyone awaiting uidReady.
uidReady.catch((error: unknown) => console.error('Anonymous sign-in failed', error));
