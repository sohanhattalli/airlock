import { useEffect, useState, useSyncExternalStore } from 'react';
import type { PipelineState } from '../../core/pipeline';
import { loadAppServices, type AppServices } from './services';
import { getSession, openSaved, type Session } from './store';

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

/**
 * Loads the app services on mount (Firebase, or the scripted model in e2e runs). With enabled
 * false nothing is loaded and the state stays "loading".
 */
export function useAppServices(enabled = true): ServicesState {
  const [state, setState] = useState<ServicesState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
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
  }, [attempt, enabled]);
  return state;
}

export type OpenSavedState =
  | { status: 'idle' }
  | { status: 'opening' }
  | { status: 'missing' }
  | { status: 'error'; error: unknown; retry: () => void };

/**
 * When `wanted`, reopens the saved review with this id (no model is called). While it loads the
 * state is "opening"; "missing" means the user has no such review. On success the session is
 * registered, so useSession(id) returns it on the next render.
 */
export function useOpenSaved(id: string | undefined, wanted: boolean): OpenSavedState {
  const app = useAppServices(wanted);
  const [state, setState] = useState<OpenSavedState>({ status: 'idle' });
  const [attempt, setAttempt] = useState(0);
  const services = app.status === 'ready' ? app.services : null;
  useEffect(() => {
    if (!wanted || !id || !services) return;
    let live = true;
    openSaved(services, id).then(
      (s) => live && setState(s ? { status: 'idle' } : { status: 'missing' }),
      (error: unknown) =>
        live &&
        setState({
          status: 'error',
          error,
          retry: () => {
            setState({ status: 'idle' });
            setAttempt((n) => n + 1);
          },
        }),
    );
    return () => {
      live = false;
    };
  }, [id, wanted, services, attempt]);
  if (!wanted) return { status: 'idle' };
  if (app.status === 'error') return { status: 'error', error: app.error, retry: app.retry };
  if (app.status === 'loading' || state.status === 'idle') return { status: 'opening' };
  return state;
}
