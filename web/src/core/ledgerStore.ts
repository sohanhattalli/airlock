// IndexedDB persistence for the ledger, through the idb package (docs/SPEC.md section 5).
// Stays on this device: nothing here talks to the network.
import { openDB, type DBSchema } from 'idb';
import type { LedgerStore } from './ledger';
import type { LedgerEntry } from './types';

interface LedgerDB extends DBSchema {
  ledger: { key: string; value: LedgerEntry; indexes: { docId: string } };
}

/** An IndexedDB-backed ledger store; opens the database lazily on first use. */
export function idbLedgerStore(dbName = 'airlock-ledger'): LedgerStore {
  const db = () =>
    openDB<LedgerDB>(dbName, 1, {
      upgrade(d) {
        d.createObjectStore('ledger', { keyPath: 'id' }).createIndex('docId', 'docId');
      },
    });
  let opened: ReturnType<typeof db> | null = null;
  const get = () => (opened ??= db());

  return {
    async put(entry) {
      await (await get()).put('ledger', entry);
    },
    async list(docId) {
      return (await get()).getAllFromIndex('ledger', 'docId', docId);
    },
    async clear(docId) {
      const d = await get();
      const tx = d.transaction('ledger', 'readwrite');
      for (const key of await tx.store.index('docId').getAllKeys(docId)) await tx.store.delete(key);
      await tx.done;
    },
  };
}
