import './appCheck';
import { getAuth, onAuthStateChanged, signInAnonymously } from 'firebase/auth';
import { app } from './app';

/** The Auth instance. */
export const auth = getAuth(app);

/** Resolves with the signed-in uid, signing in anonymously first if needed; rejects if sign-in fails. */
export const uidReady: Promise<string> = new Promise((resolve, reject) => {
  const unsubscribe = onAuthStateChanged(
    auth,
    (user) => {
      if (user) {
        unsubscribe();
        resolve(user.uid);
        return;
      }
      signInAnonymously(auth).catch((error: unknown) => {
        unsubscribe();
        reject(error);
      });
    },
    (error) => {
      unsubscribe();
      reject(error);
    },
  );
});

// Report sign-in failures in the console as well as to anyone awaiting uidReady.
uidReady.catch((error: unknown) => console.error('Anonymous sign-in failed', error));
