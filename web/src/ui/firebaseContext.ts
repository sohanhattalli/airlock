import { createContext, useContext } from 'react';
import type { FirebaseServices } from '../firebase/boot';

export type FirebaseState =
  | { status: 'loading' }
  | { status: 'ready'; services: FirebaseServices }
  | { status: 'error'; error: unknown };

export const FirebaseContext = createContext<FirebaseState>({ status: 'loading' });

/** Returns the current Firebase start-up state; never throws. */
export function useFirebase(): FirebaseState {
  return useContext(FirebaseContext);
}
