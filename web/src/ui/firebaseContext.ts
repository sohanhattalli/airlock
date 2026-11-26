import { createContext, useContext, useEffect } from 'react';
import type { FirebaseServices } from '../firebase/boot';

export type FirebaseState =
  | { status: 'loading' }
  | { status: 'ready'; services: FirebaseServices }
  | { status: 'error'; error: unknown };

export const FirebaseContext = createContext<{ state: FirebaseState; start: () => void }>({
  state: { status: 'loading' },
  start: () => undefined,
});

/**
 * Returns the Firebase start-up state and starts Firebase if it has not started; never throws.
 * Only components that need Firebase call this, so pages that do not (the landing page) never
 * load the SDK, App Check or reCAPTCHA.
 */
export function useFirebase(): FirebaseState {
  const { state, start } = useContext(FirebaseContext);
  useEffect(() => start(), [start]);
  return state;
}
