import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLocalStore } from './localStore';
import type { EntityMap, LedgerEntry } from './types';

const map: EntityMap = {
  docId: 'd1',
  shieldLevel: 'full',
  entities: [
    {
      id: 'PERSON_1',
      type: 'PERSON',
      placeholder: '[PERSON_1]',
      value: 'Ada Example',
      variants: [],
      source: 'model',
      enabled: true,
    },
  ],
};
const entry = (docId: string, id: string): LedgerEntry => ({
  id,
  docId,
  kind: 'call',
  step: 'mask',
  modeRequested: 'ONLY_ON_DEVICE',
  routeUsed: 'ON_DEVICE',
  charsIn: 1,
  charsOut: 1,
  payload: 'p',
  ms: 1,
  at: '2026-11-28T00:00:00.000Z',
  promptVersion: 'mask.v2',
  settings: { cloudModel: null, maxOutputTokens: null, schema: 'mask' },
  attempt: 1,
  ok: true,
});
const fresh = () => createLocalStore({ dbName: `local-${crypto.randomUUID()}` });

afterEach(() => vi.unstubAllGlobals());

describe('local store', () => {
  it('saves, loads, lists and deletes by docId, surviving a new store on the same database', async () => {
    const dbName = `local-${crypto.randomUUID()}`;
    const a = createLocalStore({ dbName });
    await a.documents.save({
      docId: 'd1',
      title: 'T',
      rawText: 'Ada Example rents.',
      createdAt: 1,
    });
    await a.documents.save({ docId: 'd2', title: 'U', rawText: 'Other.', createdAt: 2 });
    await a.entityMaps.save({ docId: 'd1', map });
    expect(a.status()).toBe('ready');

    const b = createLocalStore({ dbName });
    expect((await b.documents.load('d1'))?.rawText).toBe('Ada Example rents.');
    expect((await b.entityMaps.load('d1'))?.map).toEqual(map);
    expect((await b.documents.list()).map((d) => d.docId).sort()).toEqual(['d1', 'd2']);
    await b.deleteAllFor('d1');
    expect(await b.documents.load('d1')).toBeNull();
    expect(await b.entityMaps.load('d1')).toBeNull();
    expect((await createLocalStore({ dbName }).documents.list()).map((d) => d.docId)).toEqual([
      'd2',
    ]);
  });

  it('keeps each ledger as { docId, entries } and replaces an entry with the same id', async () => {
    const s = fresh();
    const ledger = s.ledgerStore();
    await ledger.put(entry('d1', 'a'));
    await ledger.put(entry('d1', 'b'));
    await ledger.put({ ...entry('d1', 'a'), note: 'again' });
    await ledger.put(entry('d2', 'c'));
    const rec = await s.ledgers.load('d1');
    expect(rec?.entries.map((e) => [e.id, e.note])).toEqual([
      ['a', 'again'],
      ['b', undefined],
    ]);
    await ledger.clear('d1');
    expect(await ledger.list('d1')).toEqual([]);
    expect((await ledger.list('d2')).map((e) => e.id)).toEqual(['c']);
  });

  it('wipeAll removes everything, in memory and in IndexedDB', async () => {
    const dbName = `local-${crypto.randomUUID()}`;
    const s = createLocalStore({ dbName });
    await s.documents.save({ docId: 'd1', title: 'T', rawText: 'x', createdAt: 1 });
    await s.entityMaps.save({ docId: 'd1', map });
    await s.ledgerStore().put(entry('d1', 'a'));
    await s.wipeAll();
    for (const t of [s.documents, s.entityMaps, s.ledgers]) expect(await t.list()).toEqual([]);
    const again = createLocalStore({ dbName });
    for (const t of [again.documents, again.entityMaps, again.ledgers])
      expect(await t.list()).toEqual([]);
  });

  it('falls back to memory with one clear notice when IndexedDB is missing', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const onUnavailable = vi.fn();
    const s = createLocalStore({ dbName: 'nope', onUnavailable });
    const changed = vi.fn();
    s.subscribe(changed);
    await s.documents.save({ docId: 'd1', title: 'T', rawText: 'Ada Example', createdAt: 1 });
    await s.entityMaps.save({ docId: 'd1', map });
    expect(s.status()).toBe('unavailable');
    expect(onUnavailable).toHaveBeenCalledTimes(1);
    // The notice gets the error's name only, never stored content.
    expect(JSON.stringify(onUnavailable.mock.calls)).not.toContain('Ada');
    expect(changed).toHaveBeenCalledTimes(1);
    expect((await s.documents.load('d1'))?.rawText).toBe('Ada Example');
    expect(await s.documents.list()).toHaveLength(1);
    await s.wipeAll();
    expect(await s.documents.load('d1')).toBeNull();
  });

  it('falls back to memory when opening the database throws', async () => {
    const open = vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    const onUnavailable = vi.fn();
    const s = createLocalStore({ dbName: `local-${crypto.randomUUID()}`, onUnavailable });
    expect(await s.probe()).toBe('unavailable');
    expect(onUnavailable).toHaveBeenCalledWith('SecurityError');
    await s.ledgerStore().put(entry('d1', 'a'));
    expect((await s.ledgerStore().list('d1')).map((e) => e.id)).toEqual(['a']);
    open.mockRestore();
  });
});
