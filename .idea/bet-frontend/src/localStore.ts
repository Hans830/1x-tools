export interface LocalRecord<T = unknown> {
  id: string;
  kind: 'matches' | 'slip-set' | 'calculator';
  createdAt: string;
  updatedAt: string;
  payload: T;
  syncedAt?: string;
}

const DB_NAME = 'bet-tools-local-v1';
const STORE = 'records';
const MAX_RECORDS = Number(import.meta.env.VITE_LOCAL_RECORD_LIMIT ?? 5000);

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => {
      const database = open.result;
      const store = database.createObjectStore(STORE, { keyPath: 'id' });
      store.createIndex('updatedAt', 'updatedAt');
      store.createIndex('syncedAt', 'syncedAt');
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error ?? new Error('Could not open local data store'));
  });
}

async function transaction<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await db();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(STORE, mode);
    const request = action(tx.objectStore(STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Local data operation failed'));
    tx.oncomplete = () => database.close();
    tx.onerror = () => reject(tx.error ?? new Error('Local data transaction failed'));
  });
}

export const allRecords = async (): Promise<LocalRecord[]> =>
  (await transaction('readonly', (store) => store.getAll())) as LocalRecord[];

export async function putRecord<T>(record: LocalRecord<T>): Promise<void> {
  await transaction('readwrite', (store) => store.put(record));
  await pruneRecords();
}

export async function markSynced(ids: string[], syncedAt: string): Promise<void> {
  const records = await allRecords();
  const set = new Set(ids);
  const database = await db();
  await new Promise<void>((resolve, reject) => {
    const tx = database.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    records.filter((r) => set.has(r.id)).forEach((r) => store.put({ ...r, syncedAt }));
    tx.oncomplete = () => { database.close(); resolve(); };
    tx.onerror = () => { database.close(); reject(tx.error ?? new Error('Could not mark sync complete')); };
  });
}

export async function pruneRecords(): Promise<number> {
  const records = await allRecords();
  if (records.length <= MAX_RECORDS) return 0;
  const removable = records.filter((r) => r.syncedAt)
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  const remove = removable.slice(0, Math.min(removable.length, records.length - MAX_RECORDS));
  if (remove.length === 0) return 0;
  const database = await db();
  await new Promise<void>((resolve, reject) => {
    const tx = database.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    remove.forEach((r) => store.delete(r.id));
    tx.oncomplete = () => { database.close(); resolve(); };
    tx.onerror = () => { database.close(); reject(tx.error ?? new Error('Could not prune local data')); };
  });
  return remove.length;
}

export async function clearSynced(): Promise<number> {
  const records = await allRecords();
  const synced = records.filter((r) => r.syncedAt);
  const database = await db();
  await new Promise<void>((resolve, reject) => {
    const tx = database.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    synced.forEach((r) => store.delete(r.id));
    tx.oncomplete = () => { database.close(); resolve(); };
    tx.onerror = () => { database.close(); reject(tx.error ?? new Error('Could not clear local history')); };
  });
  return synced.length;
}
