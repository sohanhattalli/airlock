// The one local store for this tab: raw text, entity maps and the ledger, in IndexedDB.
import { createLocalStore } from '../../core/localStore';

/** Shared by the Firebase services, the end-to-end services and the storage notice. */
export const localStore = createLocalStore();
