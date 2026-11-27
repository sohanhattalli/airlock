import { useEffect, useState, useSyncExternalStore } from 'react';
import type { PipelineState } from '../../core/pipeline';
import { loadAppServices, type AppServices } from './services';
import { getSession, type Session } from './store';

const IDLE: PipelineState = { status: 'idle' };

/** The open session and its live pipeline state; session is undefined if this tab never had it. */
export function useSession(id: string | undefined): {
  session: Session | undefined;
  state: PipelineState;
} {
  const session = getSession(id);
  const state = useSyncExternalStore(
    (cb) => session?.pipeline.subscribe(cb) ?? (() => undefined),
    () => session?.pipeline.getState() ?? IDLE,
    () => IDLE,
  );
  return { session, state };
}

export type ServicesState =
  | { status: 'loading' }
  | { status: 'ready'; services: AppServices }
  | { status: 'error'; error: unknown; retry: () => void };

/** Loads the app services on mount (Firebase, or the scripted model in e2e runs). */
export function useAppServices(): ServicesState {
  const [state, setState] = useState<ServicesState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    loadAppServices().then(
      (services) => live && setState({ status: 'ready', services }),
      (error: unknown) =>
        live &&
        setState({
          status: 'error',
          error,
          retry: () => {
            setState({ status: 'loading' });
            setAttempt((n) => n + 1);
          },
        }),
    );
    return () => {
      live = false;
    };
  }, [attempt]);
  return state;
}
