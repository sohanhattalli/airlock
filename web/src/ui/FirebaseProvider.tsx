import { useEffect, useState, type ReactNode } from 'react';
import { FirebaseContext, type FirebaseState } from './firebaseContext';

/** Starts Firebase once on first load and shares the result; a start-up failure becomes state, not a crash. */
export function FirebaseProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<FirebaseState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    import('../firebase/boot').then(
      (m) => !cancelled && setState({ status: 'ready', services: m.services }),
      (error: unknown) => {
        console.error('Firebase failed to start', error);
        if (!cancelled) setState({ status: 'error', error });
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  return <FirebaseContext.Provider value={state}>{children}</FirebaseContext.Provider>;
}
