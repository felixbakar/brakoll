import { READERS, TABLES, readSettings, type Table } from '../core/validate.ts';
import type { Data, Entity } from '../core/types.ts';

/**
 * All user data lives in IndexedDB on this device. Publishing a new version of the app
 * never touches it: upgrades only ever add stores, and records are read through the
 * validators, so no release may delete or rewrite anything here.
 */
const VERSION = 1;
export const REAL_DB = 'brakoll';
export const DEMO_DB = 'brakoll-exempel';

export interface StoredFile { id: string; name: string; type: string; bytes: ArrayBuffer; createdAt: number }
export interface Snapshot { id: string; at: number; reason: string; json: string }
export type Store = Table | 'meta' | 'files' | 'snapshots';

let db: IDBDatabase | null = null;
let currentName = REAL_DB;

function connect(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, VERSION);
    req.onupgradeneeded = () => {
      for (const s of [...TABLES, 'meta', 'files', 'snapshots']) {
        if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      const d = req.result;
      // Another tab with a newer version must be able to upgrade.
      d.onversionchange = () => { d.close(); if (db === d) db = null; };
      d.onclose = () => { if (db === d) db = null; };
      resolve(d);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('blocked'));
  });
}

export async function open(name = currentName): Promise<IDBDatabase> {
  if (db && currentName === name) return db;
  db?.close();
  currentName = name;
  db = await connect(name);
  return db;
}

async function tx<T>(stores: Store[], mode: IDBTransactionMode, fn: (t: IDBTransaction) => T): Promise<T> {
  const run = async () => {
    const t = (await open()).transaction(stores, mode);
    return new Promise<T>((resolve, reject) => {
      let result: T;
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error ?? new Error('aborted'));
      result = fn(t);
    });
  };
  try { return await run(); } catch (e) {
    // iOS drops the connection when the app has been asleep for a while.
    if ((e as Error)?.name !== 'InvalidStateError') throw e;
    db = null;
    return run();
  }
}

export async function getAll<T>(store: Store): Promise<T[]> {
  const req = await tx([store], 'readonly', (t) => t.objectStore(store).getAll());
  return req.result as T[];
}
export async function getOne<T>(store: Store, id: string): Promise<T | undefined> {
  const req = await tx([store], 'readonly', (t) => t.objectStore(store).get(id));
  return req.result as T | undefined;
}

export async function loadAll(): Promise<{ data: Data; dropped: number }> {
  const reqs = await tx([...TABLES, 'meta'], 'readonly', (t) => ({
    tables: Object.fromEntries(TABLES.map((s) => [s, t.objectStore(s).getAll()])) as Record<Table, IDBRequest<unknown[]>>,
    settings: t.objectStore('meta').get('settings'),
  }));
  let dropped = 0;
  const out = {} as Record<Table, unknown[]>;
  for (const s of TABLES) {
    const rows = reqs.tables[s].result;
    out[s] = rows.map(READERS[s] as (x: unknown) => unknown).filter((x) => x !== null);
    dropped += rows.length - out[s].length;
  }
  return { data: { ...(out as unknown as Data), settings: readSettings(reqs.settings.result) }, dropped };
}

export interface Write { store: Store; value?: { id: string }; remove?: string }

/** All or nothing: either every write lands or none does. */
export function write(writes: Write[]): Promise<void> {
  if (!writes.length) return Promise.resolve();
  const stores = [...new Set(writes.map((w) => w.store))];
  return tx(stores, 'readwrite', (t) => {
    for (const w of writes) {
      if (w.value) t.objectStore(w.store).put(w.value);
      else if (w.remove) t.objectStore(w.store).delete(w.remove);
    }
  });
}

export async function replaceAll(data: Data, files: StoredFile[] | null): Promise<void> {
  const stores: Store[] = [...TABLES, 'meta', ...(files ? (['files'] as const) : [])];
  await tx(stores, 'readwrite', (t) => {
    for (const s of TABLES) {
      const os = t.objectStore(s);
      os.clear();
      for (const r of data[s] as Entity[]) os.put(r);
    }
    t.objectStore('meta').put(data.settings);
    if (files) for (const f of files) t.objectStore('files').put(f);
  });
}

export function dropDatabase(name: string): Promise<void> {
  return new Promise((resolve) => {
    if (currentName === name) { db?.close(); db = null; }
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}
