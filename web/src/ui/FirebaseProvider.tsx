import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { FirebaseContext, type FirebaseState } from './firebaseContext';

/**
 * Starts Firebase once, the first time a component asks for it (useFirebase), and shares the
 * result; a start-up failure becomes state, not a crash.
 */
export function FirebaseProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<FirebaseState>({ status: 'loading' });
  const started = useRef(false);

  const start = useCallback(() => {
    if (started.current) return;
    started.current = true;
    import('../firebase/boot').then(
      (m) => setState({ status: 'ready', services: m.services }),
      (error: unknown) => {
        console.error('Firebase failed to start', error);
        setState({ status: 'error', error });
      },
    );
  }, []);

  const value = useMemo(() => ({ state, start }), [state, start]);
  return <FirebaseContext.Provider value={value}>{children}</FirebaseContext.Provider>;
}
