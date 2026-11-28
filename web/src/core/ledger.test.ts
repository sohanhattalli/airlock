import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { createLedger, type NewLedgerEntry } from './ledger';
import { createLocalStore } from './localStore';

function entry(docId: string, note: string): NewLedgerEntry {
  return {
    docId,
    kind: 'event',
    step: 'mask',
    modeRequested: 'ONLY_ON_DEVICE',
    routeUsed: null,
    charsIn: 0,
    charsOut: 0,
    payload: '',
    ms: 0,
    promptVersion: 'mask.v1',
    settings: { cloudModel: null, maxOutputTokens: null, schema: 'maskEntities.v1' },
    attempt: 0,
    ok: true,
    note,
  };
}

describe('ledger', () => {
  it('keeps entries per document in order and frozen', () => {
    const ledger = createLedger();
    ledger.append(entry('a', '1'));
    ledger.append(entry('b', 'x'));
    ledger.append(entry('a', '2'));
    const list = ledger.entriesFor('a');
    expect(list.map((e) => e.note)).toEqual(['1', '2']);
    expect(Object.isFrozen(list[0])).toBe(true);
    expect(Object.isFrozen(list[0]!.settings)).toBe(true);
    expect(() => {
      (list[0] as { note?: string }).note = 'changed';
    }).toThrow();
    expect(() => (list as unknown as unknown[]).push(1)).toThrow();
  });

  it('persists to IndexedDB, reloads and clears', async () => {
    const dbName = `test-${crypto.randomUUID()}`;
    const first = createLedger(createLocalStore({ dbName }).ledgerStore());
    // Many entries in the same millisecond must reload in the order written.
    for (const n of ['one', 'two', 'three', 'four', 'five', 'six']) first.append(entry('doc', n));
    first.append(entry('other', 'keep'));
    await first.flush();

    // A fresh store on the same database: nothing comes from the first one's memory copy.
    const store = createLocalStore({ dbName }).ledgerStore();
    const second = createLedger(store);
    expect((await second.load('doc')).map((e) => e.note)).toEqual([
      'one',
      'two',
      'three',
      'four',
      'five',
      'six',
    ]);
    await second.clear('doc');
    expect(await store.list('doc')).toEqual([]);
    expect((await store.list('other')).map((e) => e.note)).toEqual(['keep']);
  });

  it('reports persistence errors without throwing from append', async () => {
    const onError = vi.fn();
    const ledger = createLedger(
      {
        put: () => Promise.reject(new Error('disk full')),
        list: async () => [],
        clear: async () => {},
      },
      onError,
    );
    expect(() => ledger.append(entry('a', '1'))).not.toThrow();
    await ledger.flush();
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'disk full' }));
  });

  it('by default logs only the error name, never the entry or its payload', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const secret = 'Khalid Rashid Al Mansoori';
    const ledger = createLedger({
      put: (e) =>
        Promise.reject(
          Object.assign(new Error(`could not store ${e.payload}`), { name: 'DataCloneError' }),
        ),
      list: async () => [],
      clear: async () => {},
    });
    ledger.append({ ...entry('a', '1'), payload: secret });
    await ledger.flush();
    expect(spy).toHaveBeenCalledWith('Ledger write failed (DataCloneError).');
    expect(JSON.stringify(spy.mock.calls)).not.toContain(secret);
    spy.mockRestore();
  });
});
