// The services the product screens need, loaded once: Firebase (the real gateway) or, in
// development builds only and when an end-to-end test asks for it, a scripted model.
import type { Gateway } from '../../core/gateway';
import type { Ledger } from '../../core/ledger';
import type { LocalStore } from '../../core/localStore';
import type { ReviewArchive } from './archive';

export interface AppServices {
  gateway: Gateway;
  ledger: Ledger;
  config: {
    chunkChars(): number;
    maxDocChars(): number;
    promptVersion(): string;
    maxChatTurns(): number;
    cloudEnabled(): boolean;
  };
  online(): boolean;
  /** Raw text, entity maps and ledgers on this device (IndexedDB, memory when blocked). */
  local: LocalStore;
  /** Finished reviews, masked, in Firestore under the anonymous user. */
  reviews: ReviewArchive;
  /** Set when a scripted model stands in for Gemini (development end-to-end tests only). */
  scripted: string | null;
}

/** localStorage key an end-to-end test sets to use the scripted model (development only). */
export const E2E_FLAG = 'airlock-e2e';

let loading: Promise<AppServices> | null = null;

const scriptedRequested = () => {
  try {
    return localStorage.getItem(E2E_FLAG) === '1';
  } catch {
    return false;
  }
};

/** Loads the services once and shares the promise; a failure can be retried by calling again. */
export function loadAppServices(): Promise<AppServices> {
  if (loading) return loading;
  const online = () => (typeof navigator === 'undefined' ? true : navigator.onLine);
  loading = (
    import.meta.env.DEV && scriptedRequested()
      ? import('../../lab/e2e/scripted').then((m) => m.scriptedServices(online))
      : import('../../firebase/boot').then(({ services }): AppServices => ({
          gateway: services.gateway,
          ledger: services.ledger,
          config: {
            chunkChars: services.config.getChunkChars,
            maxDocChars: services.config.getMaxDocChars,
            promptVersion: services.config.getPromptVersion,
            maxChatTurns: services.config.getMaxChatTurns,
            cloudEnabled: services.config.isCloudEnabled,
          },
          online,
          local: services.local,
          reviews: services.reviews,
          scripted: null,
        }))
  ).catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

/** Test only: makes loadAppServices resolve with these services (null forgets them). */
export function provideAppServicesForTests(services: AppServices | null): void {
  loading = services ? Promise.resolve(services) : null;
}
