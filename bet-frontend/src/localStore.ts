export interface LocalRecord<T = unknown> {
  id: string;
  kind: 'matches' | 'slip-set' | 'slip-draft' | 'match-template' | 'match-results' | 'calculator' | 'teams' | 'sports';
  createdAt: string;
  updatedAt: string;
  payload: T;
  syncedAt?: string;
  localOnly?: boolean;
}

const LEGACY_DB_NAME = 'bet-tools-local-v1';
let DB_NAME = `${LEGACY_DB_NAME}-anonymous`;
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

export async function setStorageScope(accountId: string): Promise<void> {
  const encoded = encodeURIComponent(accountId);
  const nextName = `${LEGACY_DB_NAME}-${encoded}`;
  if (DB_NAME === nextName) return;
  DB_NAME = nextName;
  const scopedDatabase = await db();
  scopedDatabase.close();
  const migrationKey = 'bet-tools-local-migration-owner';
  if (localStorage.getItem(migrationKey)) return;
  const legacy = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(LEGACY_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE, { keyPath: 'id' });
      store.createIndex('updatedAt', 'updatedAt');
      store.createIndex('syncedAt', 'syncedAt');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not migrate local data'));
  });
  const rows = await new Promise<LocalRecord[]>((resolve, reject) => {
    const request = legacy.transaction(STORE, 'readonly').objectStore(STORE).getAll();
    request.onsuccess = () => resolve(request.result as LocalRecord[]);
    request.onerror = () => reject(request.error ?? new Error('Could not read previous local data'));
  });
  legacy.close();
  if (rows.length) {
    const destination = await db();
    await new Promise<void>((resolve, reject) => {
      const tx = destination.transaction(STORE, 'readwrite');
      rows.forEach((row) => tx.objectStore(STORE).put(row));
      tx.oncomplete = () => { destination.close(); resolve(); };
      tx.onerror = () => { destination.close(); reject(tx.error ?? new Error('Could not migrate local data')); };
    });
  }
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(LEGACY_DB_NAME);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error('Could not finish local data migration'));
    request.onblocked = () => reject(new Error('Close other Bet Tools tabs to finish moving this device’s existing local data.'));
  });
  localStorage.setItem(migrationKey, accountId);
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

export async function deleteRecord(id: string): Promise<void> {
  await transaction('readwrite', (store) => store.delete(id));
}

export async function markSynced(
    ids: string[],
    syncedAt: string,
    sent: readonly LocalRecord[]
): Promise<void> {
    const versions = new Map(sent.map(r => [r.id, r]));
    const database = await db();

    await new Promise<void>((resolve, reject) => {
        const tx = database.transaction(STORE, 'readwrite');
        const store = tx.objectStore(STORE);

        for (const id of ids) {
            const previous = versions.get(id);
            if (!previous) continue;

            const request = store.get(id);

            request.onsuccess = () => {
                const current = request.result as LocalRecord | undefined;

                if (
                    current &&
                    current.updatedAt === previous.updatedAt &&
                    JSON.stringify(current.payload) ===
                    JSON.stringify(previous.payload)
                ) {
                    store.put({ ...current, syncedAt });
                }
            };
        }

        tx.oncomplete = () => {
            database.close();
            resolve();
        };

        tx.onerror = () => {
            database.close();
            reject(tx.error ?? new Error('Could not mark sync complete'));
        };

        tx.onabort = () => {
            database.close();
            reject(tx.error ?? new Error('Sync transaction aborted'));
        };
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
