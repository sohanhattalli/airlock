// The outbound ledger (AGENTS.md R4e): in memory per document, persisted to a store. Pure apart
// from the injected store.
import type { LedgerEntry } from './types';

export type NewLedgerEntry = Omit<LedgerEntry, 'id' | 'at'>;

/** Where entries are persisted. The browser uses IndexedDB (ledgerStore.ts). */
export interface LedgerStore {
  put(entry: LedgerEntry): Promise<void>;
  list(docId: string): Promise<LedgerEntry[]>;
  clear(docId: string): Promise<void>;
}

export interface Ledger {
  /** Stores a frozen copy with a new sortable id and timestamp, and starts persisting it. */
  append(entry: NewLedgerEntry): LedgerEntry;
  /** Entries for the document in the order they were written. */
  entriesFor(docId: string): readonly LedgerEntry[];
  /** Reads persisted entries for the document into memory and returns all of them. */
  load(docId: string): Promise<readonly LedgerEntry[]>;
  /** Removes the document's entries from memory and the store. */
  clear(docId: string): Promise<void>;
  /** Resolves when every write started so far has finished. */
  flush(): Promise<void>;
}

function freeze(entry: LedgerEntry): LedgerEntry {
  return Object.freeze({ ...entry, settings: Object.freeze({ ...entry.settings }) });
}

// The error's name only: an error object from a store could carry the entry it failed to write.
const errorName = (e: unknown) => (e instanceof Error && e.name ? e.name : 'Unknown error');

/**
 * Creates a ledger. Persistence errors go to onPersistError (by default console.error with the
 * error's name only, never the entry or its payload); they never throw from append.
 */
export function createLedger(
  store?: LedgerStore,
  onPersistError: (error: unknown) => void = (e) =>
    console.error(`Ledger write failed (${errorName(e)}).`),
): Ledger {
  const byDoc = new Map<string, LedgerEntry[]>();
  let pending: Promise<void> = Promise.resolve();
  let seq = 0;
  // Sortable ids: time, then a sequence number for entries written in the same millisecond.
  const nextId = (ms: number) =>
    `${ms.toString().padStart(15, '0')}-${(seq++).toString().padStart(9, '0')}-${crypto.randomUUID().slice(0, 8)}`;

  const listFor = (docId: string) => {
    let list = byDoc.get(docId);
    if (!list) byDoc.set(docId, (list = []));
    return list;
  };

  return {
    append(input) {
      const ms = Date.now();
      const entry = freeze({ ...input, id: nextId(ms), at: new Date(ms).toISOString() });
      listFor(entry.docId).push(entry);
      if (store) pending = pending.then(() => store.put(entry)).catch(onPersistError);
      return entry;
    },
    entriesFor(docId) {
      return Object.freeze([...(byDoc.get(docId) ?? [])]);
    },
    async load(docId) {
      if (store) {
        const stored = await store.list(docId);
        const list = listFor(docId);
        const known = new Set(list.map((e) => e.id));
        for (const e of stored) if (!known.has(e.id)) list.push(freeze(e));
        list.sort((a, b) => a.id.localeCompare(b.id));
      }
      return this.entriesFor(docId);
    },
    async clear(docId) {
      byDoc.delete(docId);
      await pending;
      if (store) await store.clear(docId);
    },
    flush() {
      return pending;
    },
  };
}
