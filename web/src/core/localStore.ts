// Browser-only storage (docs/SPEC.md section 5): the raw text, the entity map and the full ledger,
// in IndexedDB through the idb package. Nothing here talks to the network (AGENTS.md R4a).
//
// Every write goes to an in-memory copy first, then to IndexedDB. If IndexedDB is blocked or
// missing (some private windows, blocked site data, a stuck upgrade), the store switches to
// "unavailable", tells its listeners once, and keeps working from memory for this tab.
import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { LedgerStore } from './ledger';
import type { EntityMap, LedgerEntry } from './types';

/** One reviewed document as given. Stays on this device. */
export interface StoredDocument {
  docId: string;
  /** Chosen by Airlock (document type and date), never the file name. */
  title: string;
  rawText: string;
  /** Milliseconds since the epoch. */
  createdAt: number;
}

export interface StoredEntityMap {
  docId: string;
  map: EntityMap;
}

export interface StoredLedger {
  docId: string;
  entries: LedgerEntry[];
}

interface AirlockDB extends DBSchema {
  documents: { key: string; value: StoredDocument };
  entityMaps: { key: string; value: StoredEntityMap };
  ledgers: { key: string; value: StoredLedger };
}

type StoreName = 'documents' | 'entityMaps' | 'ledgers';
type ValueOf<S extends StoreName> = AirlockDB[S]['value'];

/** The default database name. */
export const LOCAL_DB_NAME = 'airlock';
/** The database the ledger used before this store existed; wipeAll() removes it too. */
const LEGACY_LEDGER_DB = 'airlock-ledger';
const OPEN_TIMEOUT_MS = 4000;

/** What the person is told when this browser will not let Airlock store anything locally. */
export const LOCAL_STORE_UNAVAILABLE_MESSAGE =
  'This browser is not letting Airlock save on this device, so your review stays open only until you close or reload this tab. Nothing is lost while the tab is open.';

/** "unknown" until the first read or write; "unavailable" once IndexedDB has failed. */
export type LocalStoreStatus = 'unknown' | 'ready' | 'unavailable';

/** Save, load, list and delete by docId for one object store. */
export interface LocalTable<T extends { docId: string }> {
  /** Stores the value under value.docId, replacing any earlier one. Never rejects. */
  save(value: T): Promise<void>;
  /** The value for docId, or null. Never rejects. */
  load(docId: string): Promise<T | null>;
  /** Every stored value. Never rejects. */
  list(): Promise<T[]>;
  /** Removes the value for docId. Never rejects. */
  delete(docId: string): Promise<void>;
}

export interface LocalStore {
  documents: LocalTable<StoredDocument>;
  entityMaps: LocalTable<StoredEntityMap>;
  ledgers: LocalTable<StoredLedger>;
  /** Removes the document, its entity map and its ledger. Never rejects. */
  deleteAllFor(docId: string): Promise<void>;
  /** Removes everything Airlock stored on this device, in memory and in IndexedDB. Never rejects. */
  wipeAll(): Promise<void>;
  /** A LedgerStore over the ledgers object store, for createLedger. */
  ledgerStore(): LedgerStore;
  /** Opens the database once so the status is known; never rejects. */
  probe(): Promise<LocalStoreStatus>;
  status(): LocalStoreStatus;
  /** Calls the listener when the status changes; returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
}

export interface LocalStoreOptions {
  dbName?: string;
  /** Called once when IndexedDB fails. Receives the error's name only, never stored content. */
  onUnavailable?: (reason: string) => void;
}

const reasonOf = (error: unknown): string => {
  const name = (error as { name?: unknown } | null)?.name;
  return typeof name === 'string' && name !== '' ? name : 'Unknown';
};

/**
 * Creates the local store. Reads and writes never throw: when IndexedDB is unavailable the store
 * keeps everything written in this tab in memory and reports status "unavailable".
 */
export function createLocalStore(options: LocalStoreOptions = {}): LocalStore {
  const dbName = options.dbName ?? LOCAL_DB_NAME;
  const onUnavailable =
    options.onUnavailable ??
    ((reason: string) => console.warn(`Local storage unavailable (${reason}); using memory only.`));
  const memory: { [S in StoreName]: Map<string, ValueOf<S>> } = {
    documents: new Map(),
    entityMaps: new Map(),
    ledgers: new Map(),
  };
  const listeners = new Set<() => void>();
  let state: LocalStoreStatus = 'unknown';
  let opening: Promise<IDBPDatabase<AirlockDB> | null> | null = null;

  const setStatus = (next: LocalStoreStatus) => {
    if (state === next) return;
    state = next;
    for (const l of listeners) l();
  };
  const markUnavailable = (error: unknown) => {
    if (state === 'unavailable') return;
    onUnavailable(reasonOf(error));
    setStatus('unavailable');
  };

  const open = (): Promise<IDBPDatabase<AirlockDB> | null> => {
    if (state === 'unavailable') return Promise.resolve(null);
    opening ??= (async () => {
      try {
        if (typeof indexedDB === 'undefined') throw new Error('IndexedDB is not available');
        let timer: ReturnType<typeof setTimeout> | undefined;
        const timeout = new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('IndexedDB did not open in time')),
            OPEN_TIMEOUT_MS,
          );
        });
        const db = await Promise.race([
          openDB<AirlockDB>(dbName, 1, {
            upgrade(d) {
              d.createObjectStore('documents', { keyPath: 'docId' });
              d.createObjectStore('entityMaps', { keyPath: 'docId' });
              d.createObjectStore('ledgers', { keyPath: 'docId' });
            },
            // Another tab wants a newer version: let it go, and reopen on next use.
            blocking() {
              db.close();
              opening = null;
            },
            terminated() {
              opening = null;
            },
          }),
          timeout,
        ]).finally(() => clearTimeout(timer));
        setStatus('ready');
        return db;
      } catch (error) {
        markUnavailable(error);
        return null;
      }
    })();
    return opening;
  };

  /** Runs fn on the database; on any IndexedDB failure, switches to memory and returns fallback. */
  const withDb = async <R>(fn: (db: IDBPDatabase<AirlockDB>) => Promise<R>, fallback: R) => {
    const db = await open();
    if (!db) return fallback;
    try {
      return await fn(db);
    } catch (error) {
      markUnavailable(error);
      return fallback;
    }
  };

  const table = <S extends StoreName>(name: S): LocalTable<ValueOf<S>> => {
    const mem = memory[name] as Map<string, ValueOf<S>>;
    return {
      async save(value) {
        mem.set(value.docId, value);
        await withDb(async (db) => {
          await db.put(name, value as never);
        }, undefined);
      },
      async load(docId) {
        const stored = await withDb(
          async (db) => (await db.get(name, docId)) as ValueOf<S> | undefined,
          undefined,
        );
        return stored ?? mem.get(docId) ?? null;
      },
      async list() {
        const stored = await withDb(async (db) => (await db.getAll(name)) as ValueOf<S>[], []);
        const all = new Map<string, ValueOf<S>>(stored.map((v) => [v.docId, v]));
        for (const [k, v] of mem) all.set(k, v);
        return [...all.values()];
      },
      async delete(docId) {
        mem.delete(docId);
        await withDb((db) => db.delete(name, docId), undefined);
      },
    };
  };

  const documents = table('documents');
  const entityMaps = table('entityMaps');
  const ledgers = table('ledgers');

  return {
    documents,
    entityMaps,
    ledgers,

    async deleteAllFor(docId) {
      await Promise.all([documents.delete(docId), entityMaps.delete(docId), ledgers.delete(docId)]);
    },

    async wipeAll() {
      for (const m of Object.values(memory)) m.clear();
      await withDb(async (db) => {
        const tx = db.transaction(['documents', 'entityMaps', 'ledgers'], 'readwrite');
        await Promise.all([
          tx.objectStore('documents').clear(),
          tx.objectStore('entityMaps').clear(),
          tx.objectStore('ledgers').clear(),
          tx.done,
        ]);
      }, undefined);
      // The ledger's earlier database, if this browser still has it. Best effort, never waits long.
      if (typeof indexedDB !== 'undefined') {
        await Promise.race([
          deleteDB(LEGACY_LEDGER_DB).catch(() => undefined),
          new Promise((r) => setTimeout(r, 1000)),
        ]);
      }
    },

    ledgerStore(): LedgerStore {
      const mem = memory.ledgers;
      const addTo = (list: LedgerEntry[], entry: LedgerEntry) => {
        const i = list.findIndex((e) => e.id === entry.id);
        if (i >= 0) list[i] = entry;
        else list.push(entry);
        return list;
      };
      return {
        async put(entry) {
          const record = mem.get(entry.docId) ?? { docId: entry.docId, entries: [] };
          mem.set(entry.docId, { docId: entry.docId, entries: addTo([...record.entries], entry) });
          await withDb(async (db) => {
            const tx = db.transaction('ledgers', 'readwrite');
            const stored = (await tx.store.get(entry.docId)) ?? { docId: entry.docId, entries: [] };
            await tx.store.put({ docId: entry.docId, entries: addTo(stored.entries, entry) });
            await tx.done;
          }, undefined);
        },
        async list(docId) {
          return (await ledgers.load(docId))?.entries ?? [];
        },
        async clear(docId) {
          await ledgers.delete(docId);
        },
      };
    },

    async probe() {
      await open();
      return state;
    },
    status: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
